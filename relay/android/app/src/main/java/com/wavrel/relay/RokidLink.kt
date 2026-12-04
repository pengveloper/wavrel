package com.wavrel.relay

import android.app.Activity
import android.content.Context
import android.content.Intent
import android.content.pm.PackageManager
import android.os.Handler
import android.os.Looper
import com.rokid.cxr.session.AiInterceptMode
import com.rokid.cxr.session.AuthResult
import com.rokid.cxr.session.CloseReason
import com.rokid.cxr.session.CxrSession
import com.rokid.cxr.session.CxrSessionManager
import com.rokid.cxr.session.GlassPermission
import com.rokid.cxr.session.GlassesInfo
import com.rokid.cxr.session.IGlassesEventListener
import com.rokid.cxr.session.IImageCallback
import com.rokid.cxr.session.ISessionLifecycleCbk
import com.rokid.cxr.session.PausedReason
import com.rokid.cxr.session.RokidAppStatus
import com.rokid.cxr.session.SessionConfig
import com.rokid.cxr.session.SessionErrorCode
import com.rokid.cxr.session.SessionTimeouts
import com.rokid.cxr.session.SessionType
import com.rokid.cxr.session.TerminatingReason

/**
 * The link to Rokid glasses through Rokid's public CXR-L SDK (1.1) and the Rokid companion app on
 * the phone: Rokid AI (`com.rokid.sprite.aiapp`) in mainland China, Hi Rokid
 * (`com.rokid.sprite.global.aiapp`) elsewhere. The companion app owns the Bluetooth link to the
 * glasses, asks the person once whether Wavrel Relay may use them and hands back a token; the relay
 * then opens a custom-view session with that token and changes the texts on it.
 *
 * No Rokid developer account, key or licence file is needed. Rokid's documentation sets two
 * conditions: a compatible companion app (1.11.0 or later for this SDK) and glasses connected inside
 * that app, not only paired in the phone's Bluetooth settings. Hi Rokid numbers its versions its own
 * way, so an "too old" answer from the SDK is only a warning here: the relay still asks, and names the
 * version only if asking or connecting then fails.
 *
 * CXR-L 1.1.2 binds Rokid AI unless it was told during an approval in the same process that Hi Rokid
 * is the host; after the relay restarts it would bind the missing app. When Hi Rokid is the only
 * companion app, the relay sets that same switch before connecting ([preferGlobal]).
 *
 * A session counts as connected only once it reports `onSessionStarted`; the return of `connect`
 * says nothing (Rokid's guidance). A session can connect once: after it closes, a new one is made.
 * With nothing to show for a minute, the session is closed so the glasses go back to their own
 * screen, and the next card opens a new one. Every method here runs on the main thread; SDK
 * callbacks are moved onto it.
 */
class RokidLink(private val app: Context, private val vault: Vault, private val onState: (Relay.Glass, String?) -> Unit) {
    private val main = Handler(Looper.getMainLooper())
    private val manager: CxrSessionManager by lazy { CxrSessionManager.getInstance(app) }
    private var session: CxrSession? = null
    private var screen: HudLayout.Screen? = null
    private var userOff = false
    private var everStarted = false
    private var retries = 0
    private var awaitingApproval = false
    /** Set when the SDK called the companion app too old: what to tell the person if asking or connecting fails. */
    private var oldApp: String? = null
    private var pendingPhoto: ((ByteArray?) -> Unit)? = null
    private val idleClose = Runnable {
        if (session != null && state == Relay.Glass.ON) {
            Diag.log("lens", "nothing to show for a minute; closing the session")
            closeSession(Relay.Glass.OFF)
        }
    }
    private val photoTimeout = Runnable { if (pendingPhoto != null) { Diag.log("photo", "no picture in 12 s"); failPhoto() } }

    /** Called when the glasses are ready to show something again (started, or back from Rokid's own assistant). */
    var onReady: (() -> Unit)? = null

    data class Info(val battery: Int?, val wearing: Boolean?)
    var info = Info(null, null)
        private set

    /** The last card [show] tried to put on the lens and whether it got there, and whether any card ever did. */
    var lastShown: Pair<String, Boolean>? = null
        private set
    var lensEver = false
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

    /** The companion app's version, for the diagnostics text. */
    fun hostVersion(): String? = host()?.let { pkg ->
        try {
            val i = app.packageManager.getPackageInfo(pkg, 0)
            "${i.versionName} (${i.longVersionCode})"
        } catch (e: Exception) { null }
    }

    /** Whether the companion app is there and new enough; sets the state and returns false when it is not. */
    private fun appReady(): Boolean {
        if (host() == null) { set(Relay.Glass.NO_APP); return false }
        return try {
            when (val st = manager.checkRokidAppCompatibility(app)) {
                is RokidAppStatus.Compatible -> { oldApp = null; true }
                is RokidAppStatus.VersionTooLow -> {
                    Diag.log("app", "SDK says too old: ${st.installedVersion} < ${st.minimumVersion}; trying anyway")
                    oldApp = app.getString(R.string.glass_old_app_detail, hostName() ?: "Rokid", st.installedVersion, st.minimumVersion)
                    true
                }
                is RokidAppStatus.NotInstalled -> { set(Relay.Glass.NO_APP); false }
                else -> { Diag.log("app", "unknown status ${st.javaClass.simpleName}"); true }
            }
        } catch (t: Throwable) {
            // Ask anyway: the companion app's own screen says what is wrong better than a guess here.
            Diag.log("app", "compatibility check threw ${t.javaClass.simpleName}")
            true
        }
    }

    /**
     * Asks the companion app whether the relay may use the glasses: its own screen opens, and the
     * answer comes back through the callback or the activity's `onActivityResult` ([onApproval]).
     * False when that could not be asked, with the reason as the state.
     */
    fun approve(activity: Activity): Boolean {
        if (!appReady()) return false
        Diag.log("approve", "asking ${hostName()} for ${PERMISSIONS.joinToString { it.name }}")
        return try {
            awaitingApproval = true
            set(Relay.Glass.CONNECTING, app.getString(R.string.glass_asking, hostName() ?: "Rokid"))
            manager.requestAuthorization(activity, PERMISSIONS) { r -> main.post { onAuth(r, "callback") } }
            true
        } catch (t: Throwable) {
            awaitingApproval = false
            Diag.log("approve", "request threw ${t.javaClass.simpleName}")
            set(Relay.Glass.FAILED, t.javaClass.simpleName)
            false
        }
    }

    /** An activity result that may be the companion app's answer to [approve]; anything else is ignored. */
    fun onApproval(resultCode: Int, data: Intent?) {
        if (!awaitingApproval || data == null) return
        val r = try { manager.parseAuthorizationResult(resultCode, data) } catch (t: Throwable) {
            Diag.log("approve", "parse threw ${t.javaClass.simpleName}")
            return
        }
        onAuth(r, "activity result")
    }

    private fun onAuth(r: AuthResult, via: String) {
        if (!awaitingApproval) return // the same answer by the other route
        awaitingApproval = false
        val token = r.token
        Diag.log("approve", "answer via $via: ok=${r.isSuccess} code=${r.errorCode?.name ?: "-"} token=${if (token.isNullOrEmpty()) "none" else "received"}")
        if (!r.isSuccess || token.isNullOrEmpty()) {
            val old = oldApp
            when {
                r.errorCode == SessionErrorCode.OPERATION_CANCELLED -> set(Relay.Glass.NEED_APPROVAL, app.getString(R.string.glass_cancelled))
                old != null -> set(Relay.Glass.OLD_APP, old)
                else -> set(Relay.Glass.NEED_APPROVAL, app.getString(R.string.glass_declined))
            }
            return
        }
        vault.putSecretText(Vault.ROKID_TOKEN, token)
        connect()
    }

    /** Connects with the saved approval. False when there is none yet or the companion app is not ready. */
    fun connect(): Boolean {
        val token = vault.secretText(Vault.ROKID_TOKEN) ?: run { set(if (host() == null) Relay.Glass.NO_APP else Relay.Glass.NONE); return false }
        if (!appReady()) return false
        userOff = false
        main.removeCallbacks(idleClose)
        session?.let { old -> session = null; runCatching { old.close() } }
        screen = null
        preferGlobal()
        return try {
            val first = HudLayout.Screen("◆ WAVREL", app.getString(R.string.app_name), app.getString(R.string.glass_on), " ", HudLayout.MAIN_SP, false)
            val s = manager.create(
                SessionConfig(
                    sessionType = SessionType.CUSTOM_VIEW,
                    // Rokid's assistant may take the screen; the session pauses and the card comes back after.
                    aiInterceptMode = AiInterceptMode.ALLOW_WITH_PAUSE,
                    timeouts = SessionTimeouts(),
                    viewData = HudLayout.template(first),
                ),
            )
            s.addLifecycleCallback(lifecycle)
            s.addGlassesEventListener(events)
            s.addImageCallback(images)
            session = s
            screen = first
            set(Relay.Glass.CONNECTING)
            s.connect(token)
            Diag.log("connect", "session created and connect sent")
            true
        } catch (t: Throwable) {
            Diag.log("connect", "threw ${t.javaClass.simpleName}")
            session = null
            set(Relay.Glass.FAILED, t.javaClass.simpleName)
            false
        }
    }

    fun disconnect(keepState: Boolean = false) {
        userOff = !keepState
        closeSession(if (vault.has(Vault.ROKID_TOKEN)) Relay.Glass.OFF else Relay.Glass.NONE, notify = !keepState)
    }

    private fun closeSession(next: Relay.Glass, notify: Boolean = true) {
        main.removeCallbacks(idleClose)
        val s = session
        session = null
        screen = null
        if (s != null) runCatching { s.close() }.onFailure { Diag.log("connect", "close threw ${it.javaClass.simpleName}") }
        failPhoto()
        if (notify) set(next)
    }

    /** Forgets the approval; the next connection asks the companion app again. */
    fun forget() {
        disconnect()
        vault.putSecret(Vault.ROKID_TOKEN, null)
        set(Relay.Glass.NONE)
    }

    /**
     * Shows [card] with [head] as its top line by changing the texts on the open screen. When the
     * session was closed for being idle, this opens a new one; the card follows once it has started.
     */
    fun show(card: HudCard, head: String): Boolean {
        main.removeCallbacks(idleClose)
        val s = session
        if (s == null || state != Relay.Glass.ON) {
            lastShown = card.id to false
            if (s == null && !userOff && state == Relay.Glass.OFF && vault.has(Vault.ROKID_TOKEN)) {
                Diag.log("lens", "a card to show; opening a session")
                connect()
            }
            return false
        }
        val target = HudLayout.screen(card, head)
        val json = HudLayout.update(screen, target)
        val ok = json == "[]" || try {
            val r = s.customViewUpdate(json)
            if (!r.isSuccess) Diag.log("lens", "update refused: ${r.code.name}")
            r.isSuccess
        } catch (t: Throwable) {
            Diag.log("lens", "update threw ${t.javaClass.simpleName}")
            false
        }
        if (ok) { screen = target; lensEver = true }
        if (lastShown?.first != card.id || lastShown?.second != ok) Diag.log("lens", "${card.app}/${card.card} " + if (ok) "shown" else "not shown")
        lastShown = card.id to ok
        return ok
    }

    /** Nothing to show: the lens goes blank (black is clear), and after a minute the session closes. */
    fun close() {
        val s = session ?: return
        if (state == Relay.Glass.ON) {
            val blank = HudLayout.Screen(" ", " ", " ", " ", HudLayout.MAIN_SP, false)
            runCatching { if (s.customViewUpdate(HudLayout.update(screen, blank)).isSuccess) screen = blank }
        }
        main.removeCallbacks(idleClose)
        main.postDelayed(idleClose, IDLE_CLOSE_MS)
    }

    /**
     * One picture from the glasses camera, as image bytes (WebP on Rokid Glasses, per Rokid) through
     * [onDone], or null when the glasses report an error or nothing comes within 12 seconds.
     */
    fun photo(onDone: (ByteArray?) -> Unit) {
        val s = session
        if (s == null || !connected) { onDone(null); return }
        failPhoto()
        pendingPhoto = onDone
        val r = try { s.takePhoto(PHOTO_W, PHOTO_H, PHOTO_Q) } catch (t: Throwable) {
            Diag.log("photo", "takePhoto threw ${t.javaClass.simpleName}")
            failPhoto()
            return
        }
        if (!r.isSuccess) {
            Diag.log("photo", "takePhoto refused: ${r.code.name}")
            failPhoto()
            return
        }
        main.postDelayed(photoTimeout, 12_000)
    }

    private fun finishPhoto(b: ByteArray?) {
        main.removeCallbacks(photoTimeout)
        val cb = pendingPhoto ?: return
        pendingPhoto = null
        cb(b?.takeIf { it.size > 100 })
    }

    private fun failPhoto() = finishPhoto(null)

    /**
     * Points the SDK at Hi Rokid when it is the only companion app on the phone. CXR-L 1.1.2 keeps
     * "use Hi Rokid" in one static switch that only its own approval call sets, so after a restart it
     * would bind Rokid AI. This sets that switch the same way: only if exactly one static true/false
     * field is found where the SDK keeps it, and only from false to true. Anything else is logged and
     * left alone; the person can then approve again, which sets it too.
     */
    private fun preferGlobal() {
        if (host() != HOST_GLOBAL) return
        try {
            val helper = Class.forName(AUTH_HELPER)
            val flags = helper.declaredFields.filter { java.lang.reflect.Modifier.isStatic(it.modifiers) && it.type == java.lang.Boolean.TYPE }
            if (flags.size != 1) { Diag.log("connect", "Hi Rokid switch not found (${flags.size} candidates)"); return }
            val f = flags[0].apply { isAccessible = true }
            if (!f.getBoolean(null)) {
                f.setBoolean(null, true)
                Diag.log("connect", "pointed the SDK at Hi Rokid")
            }
        } catch (t: Throwable) {
            Diag.log("connect", "could not point the SDK at Hi Rokid: ${t.javaClass.simpleName}")
        }
    }

    /** Facts about the companion app and the link, for the diagnostics text. Asks the SDK only; nothing goes to the glasses. */
    fun probe(): List<Pair<String, String>> {
        val status = try {
            when (val st = manager.checkRokidAppCompatibility(app)) {
                is RokidAppStatus.Compatible -> "compatible ${st.version}"
                is RokidAppStatus.VersionTooLow -> "too old ${st.installedVersion} < ${st.minimumVersion}"
                is RokidAppStatus.NotInstalled -> "not installed (needs ${st.minimumVersion})"
                else -> st.javaClass.simpleName
            }
        } catch (t: Throwable) { "check threw ${t.javaClass.simpleName}" }
        val bt = try { manager.isGlassesBtConnected().toString() } catch (t: Throwable) { "unknown" }
        return listOf(
            "rokid app check" to status,
            "glasses bluetooth (as the SDK sees it)" to bt,
            "session" to (if (session == null) "none" else state.name.lowercase()),
        )
    }

    // ---- SDK callbacks, moved onto the main thread ----

    private val lifecycle = object : ISessionLifecycleCbk {
        override fun onConnectResult(success: Boolean, errorCode: SessionErrorCode?) {
            main.post {
                Diag.log("event", "onConnectResult($success, ${errorCode?.name ?: "-"})")
                if (!success) {
                    closeSession(Relay.Glass.OFF, notify = false)
                    val old = oldApp
                    when {
                        old != null -> set(Relay.Glass.OLD_APP, old)
                        errorCode == SessionErrorCode.NOT_AUTHENTICATED -> set(Relay.Glass.NEED_APPROVAL, app.getString(R.string.glass_token_refused))
                        else -> set(Relay.Glass.FAILED, errorCode?.name ?: "UNKNOWN")
                    }
                }
            }
        }

        override fun onSessionStarted() {
            main.post {
                Diag.log("event", "onSessionStarted")
                everStarted = true
                retries = 0
                ready()
            }
        }

        override fun onSessionPaused(reason: PausedReason) {
            main.post {
                Diag.log("event", "onSessionPaused(${reason.name})")
                if (session != null) set(Relay.Glass.PAUSED, reason.name)
            }
        }

        override fun onSessionResumed() {
            main.post {
                Diag.log("event", "onSessionResumed")
                if (session != null) ready()
            }
        }

        override fun onSessionTerminating(reason: TerminatingReason, gracePeriodMs: Long) {
            main.post { Diag.log("event", "onSessionTerminating(${reason.name}, $gracePeriodMs)") }
        }

        override fun onSessionClosed(reason: CloseReason) {
            main.post { closed(reason) }
        }
    }

    private fun closed(reason: CloseReason) {
        Diag.log("event", "onSessionClosed(${reason.name})")
        if (session == null) return // closed by the relay itself
        session = null
        screen = null
        failPhoto()
        val lost = reason == CloseReason.LINK_LOST || reason == CloseReason.CHAIN_TORN
        if (lost && everStarted && !userOff && retries < 3) {
            retries++
            set(Relay.Glass.CONNECTING, app.getString(R.string.glass_retrying, retries))
            main.postDelayed({ if (session == null && !userOff) connect() }, 3_000L * retries)
        } else {
            set(Relay.Glass.OFF, reason.name)
        }
    }

    private val events = object : IGlassesEventListener {
        override fun onDeviceInfoChanged(info: GlassesInfo) {
            val battery = info.batteryPercent
            main.post {
                this@RokidLink.info = this@RokidLink.info.copy(battery = battery.takeIf { it in 0..100 })
                onState(state, detail)
            }
        }

        override fun onWearingStatusChanged(wearing: Boolean) {
            main.post {
                info = info.copy(wearing = wearing)
                onState(state, detail)
            }
        }

        override fun onScreenOff() { Diag.log("event", "onScreenOff") }
        override fun onScreenOn() { Diag.log("event", "onScreenOn") }
        override fun onGlassesAppResumed() {}
        override fun onGlassesAppPaused() {}
        override fun onLauncherResumed() { Diag.log("event", "onLauncherResumed") }
        override fun onAiWake() { Diag.log("event", "onAiWake") }
        override fun onAiInterruptChanged(interrupted: Boolean) { Diag.log("event", "onAiInterruptChanged($interrupted)") }
    }

    private val images = object : IImageCallback {
        override fun onImageReceived(data: ByteArray) {
            main.post {
                Diag.log("photo", "received ${data.size} bytes")
                finishPhoto(data)
            }
        }

        override fun onImageError(errorCode: SessionErrorCode, v1ErrorCode: Int, v1ErrorMessage: String?) {
            main.post {
                Diag.log("photo", "error ${errorCode.name} ($v1ErrorCode)")
                failPhoto()
            }
        }
    }

    private fun ready() {
        val was = state
        set(Relay.Glass.ON)
        if (was != Relay.Glass.ON) onReady?.invoke()
    }

    companion object {
        const val PHOTO_W = 1280
        const val PHOTO_H = 960
        const val PHOTO_Q = 80
        const val IDLE_CLOSE_MS = 60_000L
        const val HOST_GLOBAL = "com.rokid.sprite.global.aiapp"
        const val HOST_MAINLAND = "com.rokid.sprite.aiapp"
        val HOSTS = listOf(HOST_MAINLAND, HOST_GLOBAL)
        /** Where CXR-L 1.1.2 keeps which companion app to bind. */
        const val AUTH_HELPER = "com.rokid.sprite.aiapp.externalapp.auth.AuthorizationHelper"
        /** MEDIA is the base Rokid suggests for every app; the camera is for Look and ask. */
        val PERMISSIONS = listOf(GlassPermission.MEDIA, GlassPermission.CAMERA)
    }
}
