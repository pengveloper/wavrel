package com.wavrel.relay

import android.app.Activity
import android.content.Context
import android.content.Intent
import android.content.pm.PackageManager
import android.os.Handler
import android.os.Looper

/**
 * The link to Rokid glasses through Rokid's public CXR-L SDK and the Rokid companion app on the
 * phone: Hi Rokid (`com.rokid.sprite.global.aiapp`) outside mainland China, Rokid AI
 * (`com.rokid.sprite.aiapp`) inside it. The companion app owns the Bluetooth link to the glasses.
 * It asks the person once whether Wavrel Relay may use them and hands back a token; the relay then
 * binds to the companion app's service with that token and shows its screens as custom views.
 *
 * No Rokid developer licence file is needed on this path, unlike CXR-M, whose per-device licence
 * Rokid issues only to business accounts. The SDK is reached by name ([Sdk]) because its signatures
 * have changed between releases. Every method here runs on the main thread; SDK callbacks are
 * moved onto it.
 */
class RokidLink(private val app: Context, private val vault: Vault, private val onState: (Relay.Glass, String?) -> Unit) {
    private val main = Handler(Looper.getMainLooper())
    private var link: Any? = null
    private var linkClass: Class<*>? = null
    private var viewOpen = false
    private var shown: HudCard? = null
    private var shownHead = ""

    /** The last card [show] tried to put on the lens, whether it got there, and whether any card ever did. */
    var lastShown: Pair<String, Boolean>? = null
        private set
    var lensEver = false
        private set

    /** Called when the glasses are ready to show something again (connected, or back from Rokid's own assistant). */
    var onReady: (() -> Unit)? = null

    data class Info(val battery: Int?, val wearing: Boolean?)
    var info = Info(null, null)
        private set

    var state = if (vault.has(Vault.ROKID_TOKEN)) Relay.Glass.OFF else Relay.Glass.NONE
        private set
    var detail: String? = null
        private set

    val connected: Boolean get() = state == Relay.Glass.ON

    private fun set(s: Relay.Glass, d: String? = null) {
        if (s != state || d != detail) Diag.log("glass", s.name.lowercase() + (d?.let { " ($it)" } ?: ""))
        state = s
        detail = d
        onState(s, d)
    }

    /** The companion app on this phone, or null when neither is installed. */
    fun host(): String? = HOSTS.firstOrNull { pkg ->
        try { app.packageManager.getPackageInfo(pkg, 0); true } catch (e: PackageManager.NameNotFoundException) { false }
    }

    fun hostName(): String? = when (host()) {
        HOST_GLOBAL -> "Hi Rokid"
        HOST_MAINLAND -> "Rokid AI"
        else -> null
    }

    /**
     * Asks the companion app whether the relay may use the glasses. The answer comes back in the
     * activity's `onActivityResult` with [REQUEST_APPROVAL]; pass it to [onApproval]. False when that
     * could not be asked, with the reason as the state.
     */
    fun approve(activity: Activity): Boolean {
        if (host() == null) { set(Relay.Glass.NO_APP); return false }
        val sdk = linkSdk() ?: return false
        Diag.log("approve", "asking ${hostName()}")
        val owners = listOfNotNull(Sdk.cls(*AUTH_HELPERS), sdk)
        for (owner in owners) {
            val m = owner.methods.filter { it.name == "requestAuthorization" && it.parameterTypes.size in 2..3 && Activity::class.java.isAssignableFrom(it.parameterTypes[0]) }
                .minByOrNull { it.parameterTypes.size } ?: continue
            val args = mutableListOf<Any?>(activity, REQUEST_APPROVAL)
            if (m.parameterTypes.size == 3) args += Sdk.permissions(m.parameterTypes[2]) ?: continue
            if (!Sdk.accepts(m.parameterTypes, args)) continue
            val target = if (owner == sdk) newLink(sdk) ?: continue else Sdk.receiver(owner, m)
            Diag.log("approve", "${owner.simpleName}.requestAuthorization(${m.parameterTypes.size} args)")
            return try {
                val r = m.invoke(target, *args.toTypedArray())
                // Some builds answer at once when everything was granted before.
                if (r is Pair<*, *> && r.first is Int) onApproval(r.first as Int, r.second as? Intent)
                else set(Relay.Glass.CONNECTING, app.getString(R.string.glass_asking, hostName() ?: "Rokid"))
                true
            } catch (e: Exception) {
                Diag.log("approve", "threw " + (e.cause ?: e).javaClass.simpleName)
                set(Relay.Glass.FAILED, (e.cause ?: e).javaClass.simpleName)
                false
            }
        }
        Diag.log("approve", "no usable requestAuthorization")
        set(Relay.Glass.UNSUPPORTED, "requestAuthorization")
        return false
    }

    /** The companion app's answer to [approve]. */
    fun onApproval(resultCode: Int, data: Intent?) {
        val owner = Sdk.cls(*AUTH_HELPERS) ?: linkSdk() ?: return
        val m = owner.methods.firstOrNull { it.name == "parseAuthorizationResult" && it.parameterTypes.size == 2 }
        val token = try {
            if (m == null || data == null) null else Sdk.token(m.invoke(Sdk.receiver(owner, m), resultCode, data))
        } catch (e: Exception) { Diag.log("approve", "parse threw " + (e.cause ?: e).javaClass.simpleName); null }
        Diag.log("approve", "answer code=$resultCode data=${data != null} parser=${m != null} token=${if (token == null) "none" else "received"}")
        if (token == null) {
            set(Relay.Glass.NEED_APPROVAL, app.getString(R.string.glass_declined))
            return
        }
        vault.putSecretText(Vault.ROKID_TOKEN, token)
        connect()
    }

    /** Connects with the saved approval. False when there is none yet. */
    fun connect(): Boolean {
        val token = vault.secretText(Vault.ROKID_TOKEN) ?: run { set(if (host() == null) Relay.Glass.NO_APP else Relay.Glass.NONE); return false }
        if (host() == null) { set(Relay.Glass.NO_APP); return false }
        val sdk = linkSdk() ?: return false
        disconnect(keepState = true)
        val l = newLink(sdk) ?: return false
        link = l
        linkClass = sdk
        listen(sdk, l)
        session(sdk, l)
        set(Relay.Glass.CONNECTING)
        val m = Sdk.method(sdk, listOf("connect"), listOf(token)) ?: run { set(Relay.Glass.UNSUPPORTED, "connect"); return false }
        val r = try { m.invoke(l, token) } catch (e: Exception) { set(Relay.Glass.FAILED, (e.cause ?: e).javaClass.simpleName); return false }
        val ok = Sdk.ok(r)
        Diag.log("connect", "answered " + Sdk.describe(r))
        if (!ok) set(Relay.Glass.NEED_APPROVAL, app.getString(R.string.glass_token_refused))
        return ok
    }

    fun disconnect(keepState: Boolean = false) {
        val l = link
        val c = linkClass
        if (l != null && c != null) {
            if (viewOpen) call(c, l, CLOSE)
            call(c, l, listOf("disconnect"))
        }
        link = null
        viewOpen = false
        shown = null
        if (!keepState) set(if (vault.has(Vault.ROKID_TOKEN)) Relay.Glass.OFF else Relay.Glass.NONE)
    }

    /** Forgets the approval; the next connection asks the companion app again. */
    fun forget() {
        disconnect()
        vault.putSecret(Vault.ROKID_TOKEN, null)
        set(Relay.Glass.NONE)
    }

    /**
     * Shows [card] with [head] as its top line. Updates the open screen in place when the card has
     * the same shape as the one showing, and opens a new screen otherwise.
     */
    fun show(card: HudCard, head: String): Boolean {
        val l = link
        val c = linkClass
        if (l == null || c == null || !connected) { lastShown = card.id to false; return false }
        val before = shown
        val update = if (viewOpen && before != null) HudLayout.update(before, shownHead, card, head) else null
        val ok = when {
            update == "[]" -> true
            update != null -> call(c, l, UPDATE, update) || call(c, l, OPEN, HudLayout.open(card, head))
            else -> call(c, l, OPEN, HudLayout.open(card, head))
        }
        if (ok) { viewOpen = true; shown = card; shownHead = head; lensEver = true }
        if (lastShown?.first != card.id || lastShown?.second != ok) {
            Diag.log("lens", (if (update == null) "open " else "update ") + card.app + "/" + card.card + if (ok) " ok" else " refused")
        }
        lastShown = card.id to ok
        return ok
    }

    fun close() {
        val l = link ?: return
        val c = linkClass ?: return
        if (viewOpen) call(c, l, CLOSE)
        viewOpen = false
        shown = null
    }

    /**
     * One picture from the glasses camera (CXR-L `takePhoto`), as JPEG bytes through [onDone], or null
     * when the SDK has no such call, the glasses report an error, or nothing comes within 12 seconds.
     */
    fun photo(onDone: (ByteArray?) -> Unit) {
        val l = link
        val c = linkClass
        if (l == null || c == null || !connected) { onDone(null); return }
        var done = false
        val timeout = Runnable { if (!done) { done = true; Diag.log("photo", "no picture in 12 s"); onDone(null) } }
        fun finish(b: ByteArray?) {
            if (done) return
            done = true
            main.removeCallbacks(timeout)
            onDone(b?.takeIf { it.size > 100 })
        }
        val setter = c.methods.firstOrNull { it.name == "setCXRImageCbk" && it.parameterTypes.size == 1 && it.parameterTypes[0].isInterface }
            ?: run { Diag.log("photo", "no setCXRImageCbk"); onDone(null); return }
        try {
            setter.invoke(l, Sdk.proxy(setter.parameterTypes[0]) { name, a ->
                main.post {
                    when (name) {
                        "onImageReceived" -> { Diag.log("photo", "received ${(a.getOrNull(0) as? ByteArray)?.size ?: 0} bytes"); finish(a.getOrNull(0) as? ByteArray) }
                        "onImageError" -> { Diag.log("photo", "error " + a.joinToString { Sdk.describe(it) }); finish(null) }
                    }
                }
            })
        } catch (e: Exception) { onDone(null); return }
        if (!call(c, l, listOf("takePhoto"), PHOTO_W, PHOTO_H, PHOTO_Q)) { Diag.log("photo", "takePhoto refused"); finish(null); return }
        main.postDelayed(timeout, 12_000)
    }

    /**
     * Whether the installed SDK has each call the relay uses, by the names the relay knows for it.
     * For the diagnostics text only; nothing is called.
     */
    fun probe(): List<Pair<String, Boolean>> {
        val c = Sdk.cls(LINK_CLASS)
        val names = c?.methods?.map { it.name }?.toSet().orEmpty()
        val auth = Sdk.cls(*AUTH_HELPERS)
        val authNames = auth?.methods?.map { it.name }?.toSet().orEmpty() + names
        return listOf(
            "CXRLink" to (c != null),
            "AuthorizationHelper" to (auth != null),
            "requestAuthorization" to ("requestAuthorization" in authNames),
            "parseAuthorizationResult" to ("parseAuthorizationResult" in authNames),
            "connect" to ("connect" in names),
            "CXRSession" to (Sdk.cls(*SESSIONS) != null && Sdk.cls(*SESSION_TYPES) != null),
            "configCXRSession" to ("configCXRSession" in names),
            "callbacks" to SETTERS.any { it in names },
            "openCustomView" to OPEN.any { it in names },
            "updateCustomView" to UPDATE.any { it in names },
            "closeCustomView" to CLOSE.any { it in names },
            "takePhoto" to ("takePhoto" in names && "setCXRImageCbk" in names),
        )
    }

    /** The companion app's version, for the diagnostics text. */
    fun hostVersion(): String? = host()?.let { pkg ->
        try {
            val i = app.packageManager.getPackageInfo(pkg, 0)
            "${i.versionName} (${i.longVersionCode})"
        } catch (e: Exception) { null }
    }

    // ---- SDK plumbing ----

    private fun linkSdk(): Class<*>? = Sdk.cls(LINK_CLASS) ?: run { Diag.log("sdk", "CXRLink missing"); set(Relay.Glass.UNSUPPORTED, "CXRLink"); null }

    private fun newLink(sdk: Class<*>): Any? {
        val host = host()
        return try {
            sdk.constructors.firstOrNull { it.parameterTypes.size == 2 && it.parameterTypes[1] == String::class.java && host != null }
                ?.newInstance(app, host)
                ?: sdk.getConstructor(Context::class.java).newInstance(app)
        } catch (e: Exception) {
            Diag.log("sdk", "CXRLink constructor threw " + (e.cause ?: e).javaClass.simpleName)
            set(Relay.Glass.FAILED, (e.cause ?: e).javaClass.simpleName)
            null
        }
    }

    private fun call(c: Class<*>, target: Any, names: List<String>, vararg args: Any?): Boolean {
        val m = Sdk.method(c, names, args.toList()) ?: return false
        return try { Sdk.ok(m.invoke(target, *args)) } catch (e: Exception) { false }
    }

    /** Hands the SDK a stand-in for each callback interface it offers. */
    private fun listen(c: Class<*>, l: Any) {
        for (setter in SETTERS) {
            val m = c.methods.firstOrNull { it.name == setter && it.parameterTypes.size == 1 && it.parameterTypes[0].isInterface } ?: continue
            try {
                m.invoke(l, Sdk.proxy(m.parameterTypes[0]) { name, a -> main.post { event(name, a) } })
                Diag.log("sdk", "listening via $setter")
            } catch (e: Exception) { Diag.log("sdk", "$setter threw " + (e.cause ?: e).javaClass.simpleName) }
        }
    }

    /** Declares a custom-view session (CXR-L 1.0.3 and later; earlier builds have no sessions). */
    private fun session(c: Class<*>, l: Any) {
        val type = Sdk.cls(*SESSION_TYPES)?.let { Sdk.enumConst(it, "CUSTOMVIEW") } ?: run { Diag.log("session", "no CUSTOMVIEW session type"); return }
        val made = Sdk.cls(*SESSIONS)?.let { Sdk.session(it.constructors, type) } ?: run { Diag.log("session", "no usable CXRSession constructor"); return }
        val session = try { made.first.newInstance(*made.second) } catch (e: Exception) { Diag.log("session", "CXRSession threw " + (e.cause ?: e).javaClass.simpleName); return }
        val m = c.methods.filter { it.name == "configCXRSession" && it.parameterTypes.isNotEmpty() && it.parameterTypes[0].isInstance(session) }
            .minByOrNull { it.parameterTypes.size } ?: run { Diag.log("session", "no configCXRSession"); return }
        val args = mutableListOf<Any?>(session)
        if (m.parameterTypes.size == 2) {
            if (!m.parameterTypes[1].isInterface) return
            args += Sdk.proxy(m.parameterTypes[1]) { name, a -> main.post { event(name, a) } }
        }
        try {
            Diag.log("session", "configCXRSession answered " + Sdk.describe(m.invoke(l, *args.toTypedArray())))
        } catch (e: Exception) { Diag.log("session", "configCXRSession threw " + (e.cause ?: e).javaClass.simpleName) }
    }

    private fun event(name: String, a: Array<Any?>) {
        // Battery and wearing come often; the rest is rare and worth keeping.
        if (name != "onGlassDeviceInfo" && name != "onGlassWearingStatus") Diag.log("event", name + a.joinToString(", ", "(", ")") { Sdk.describe(it) })
        when (name) {
            "onCXRLConnected" -> if (a.getOrNull(0) == true) ready() else if (link != null) {
                viewOpen = false
                set(Relay.Glass.OFF)
            }
            "onSessionAvailable", "onSessionStart" -> ready()
            "onSessionPause" -> { viewOpen = false; if (state == Relay.Glass.ON) set(Relay.Glass.PAUSED) }
            "onSessionUnavailable" -> { viewOpen = false; if (link != null) set(Relay.Glass.OFF) }
            "onCustomViewOpened" -> viewOpen = true
            "onCustomViewClosed" -> { viewOpen = false; shown = null }
            "onCustomViewError" -> set(state, app.getString(R.string.glass_open_failed, (a.getOrNull(0) as? Int) ?: -1))
            "onGlassWearingStatus" -> { info = info.copy(wearing = a.getOrNull(0) as? Boolean); onState(state, detail) }
            "onGlassDeviceInfo" -> a.getOrNull(0)?.let { readInfo(it) }
        }
    }

    private fun ready() {
        val was = state
        set(Relay.Glass.ON)
        if (was != Relay.Glass.ON) onReady?.invoke()
    }

    private fun readInfo(o: Any) {
        fun get(vararg names: String): Any? = names.firstNotNullOfOrNull { n ->
            try { o.javaClass.getMethod("get" + n.replaceFirstChar { it.uppercase() }).invoke(o) } catch (e: Throwable) {
                try { o.javaClass.getDeclaredField(n).apply { isAccessible = true }.get(o) } catch (e2: Throwable) { null }
            }
        }
        info = Info((get("batteryLevel") as? Number)?.toInt()?.takeIf { it in 0..100 }, get("wearingStatus") as? Boolean ?: info.wearing)
        onState(state, detail)
    }

    companion object {
        const val REQUEST_APPROVAL = 7311
        const val PHOTO_W = 1280
        const val PHOTO_H = 960
        const val PHOTO_Q = 80
        const val HOST_GLOBAL = "com.rokid.sprite.global.aiapp"
        const val HOST_MAINLAND = "com.rokid.sprite.aiapp"
        val HOSTS = listOf(HOST_GLOBAL, HOST_MAINLAND)
        const val LINK_CLASS = "com.rokid.cxr.link.CXRLink"
        val AUTH_HELPERS = arrayOf(
            "com.rokid.sprite.aiapp.externalapp.auth.AuthorizationHelper",
            "com.rokid.cxr.link.auth.AuthorizationHelper",
            "com.rokid.cxr.link.utils.AuthorizationHelper",
        )
        val SESSION_TYPES = arrayOf("com.rokid.cxr.link.utils.CxrDefs\$CXRSessionType", "com.rokid.cxr.link.CxrDefs\$CXRSessionType")
        val SESSIONS = arrayOf("com.rokid.cxr.link.utils.CxrDefs\$CXRSession", "com.rokid.cxr.link.CxrDefs\$CXRSession")
        val SETTERS = listOf("setCXRLinkCallBack", "setCXRLinkCbk", "setCXRCustomViewCbk")
        val OPEN = listOf("openCustomView", "customViewOpen")
        val UPDATE = listOf("updateCustomView", "customViewUpdate")
        val CLOSE = listOf("closeCustomView", "customViewClose")
    }
}
