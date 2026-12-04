package com.wavrel.relay

import android.content.Context
import android.os.Build
import android.os.Handler
import android.os.Looper
import java.text.DateFormat
import java.util.Date

/**
 * The relay's state for the whole process: one hub connection, one glasses link, the card the
 * lens is showing and the recent alerts. The service keeps the process alive while the relay runs;
 * the screen only listens. Everything here runs on the main thread.
 *
 * The lens shows one card at a time. A lens app on the PC (`lab/out/hud`) sets the standing card;
 * an alert (`lab/out/notify`) is shown over it for the alert's time and then the standing card
 * comes back, so a room board or a timer is never lost to an alert.
 */
object Relay {
    const val HUB_USER = "lab"
    const val RECENT_MAX = 20

    enum class Hub { OFF, CONNECTING, ON, WRONG_PASSWORD, BLOCKED, UNREACHABLE, NOT_LOCAL }

    /**
     * NONE: not approved yet. NO_APP: neither Rokid companion app is installed. NEED_APPROVAL: the
     * companion app declined or the saved approval no longer works. PAUSED: Rokid's own assistant or
     * a scene has the screen for now. UNSUPPORTED: the installed Rokid SDK lacks a call the relay needs.
     */
    enum class Glass { NONE, NO_APP, NEED_APPROVAL, OFF, CONNECTING, ON, PAUSED, FAILED, UNSUPPORTED }

    data class Received(val alert: Alert, val at: Long, val onGlasses: Boolean)

    /** What the lens shows now: the card, its top line, when it went up and for how long (0 = until replaced). */
    data class Lens(val card: HudCard, val head: String, val since: Long, val ttlMs: Long)

    data class Snapshot(
        val running: Boolean = false,
        val hub: Hub = Hub.OFF,
        val hubAddress: String? = null,
        val glass: Glass = Glass.NONE,
        val glassDetail: String? = null,
        val glassInfo: RokidLink.Info = RokidLink.Info(null, null),
        val lens: Lens? = null,
        val recent: List<Received> = emptyList(),
        /** A card has reached the lens since the app started. */
        val lensEver: Boolean = false,
        /** A lens card has come from the PC since the relay started. */
        val hudSeen: Boolean = false,
    ) {
        val latest: Received? get() = recent.firstOrNull()
    }

    private val main = Handler(Looper.getMainLooper())
    private lateinit var app: Context
    lateinit var vault: Vault
        private set
    lateinit var glasses: RokidLink
        private set
    private var hub: HubClient? = null
    private val listeners = LinkedHashSet<(Snapshot) -> Unit>()

    /** The standing card from a lens app, and an alert shown over it. */
    private var standing: Lens? = null
    private var overlay: Lens? = null
    private val tick = Runnable { refreshLens() }
    private var lastStatus = ""
    private var lastStatusAt = 0L
    private val heartbeat = object : Runnable {
        override fun run() {
            report(force = true)
            if (hub != null) main.postDelayed(this, GlassStatus.EVERY_MS)
        }
    }

    var snapshot = Snapshot()
        private set

    fun init(context: Context) {
        if (::app.isInitialized) return
        app = context.applicationContext
        vault = Vault(app)
        vault.dropOldRokidSecrets()
        glasses = RokidLink(app, vault) { s, detail ->
            update(snapshot.copy(glass = s, glassDetail = detail, glassInfo = glasses.info))
            report()
        }
        glasses.onReady = { pushLens() }
        Diag.log("relay", "started, Rokid app: " + (glasses.hostName() ?: "none") + ", approval saved: " + vault.has(Vault.ROKID_TOKEN))
        snapshot = snapshot.copy(glass = glasses.state)
    }

    fun listen(l: (Snapshot) -> Unit) {
        listeners += l
        l(snapshot)
    }

    fun unlisten(l: (Snapshot) -> Unit) {
        listeners -= l
    }

    private fun update(s: Snapshot) {
        snapshot = s
        listeners.toList().forEach { it(s) }
    }

    private fun onMain(block: () -> Unit) {
        if (Looper.myLooper() == Looper.getMainLooper()) block() else main.post(block)
    }

    /** Starts from saved settings. False when the hub address or password is missing. */
    fun start(): Boolean {
        val parsed = vault.string(Vault.HUB_ADDRESS)?.let { HubAddress.parse(it).address } ?: return false
        val password = vault.secretText(Vault.HUB_PASSWORD)?.takeIf { it.isNotEmpty() } ?: return false
        hub?.close()
        val client = HubClient(parsed, password,
            onState = { s ->
                onMain {
                    if (hub == null) return@onMain
                    if (s != snapshot.hub) Diag.log("hub", s.name.lowercase())
                    update(snapshot.copy(hub = s))
                    if (s == Hub.ON) report(force = true)
                }
            },
            onAlert = { a -> onMain { deliver(a) } },
            onHud = { c -> onMain { hud(c) } },
        )
        hub = client
        update(snapshot.copy(running = true, hub = Hub.CONNECTING, hubAddress = parsed.toString(), hudSeen = false))
        main.removeCallbacks(heartbeat)
        main.postDelayed(heartbeat, GlassStatus.EVERY_MS)
        client.start()
        if (!glasses.connected) glasses.connect()
        return true
    }

    fun stop() {
        hub?.close()
        hub = null
        main.removeCallbacks(heartbeat)
        standing = null
        overlay = null
        refreshLens()
        update(snapshot.copy(running = false, hub = Hub.OFF))
    }

    private fun deliver(a: Alert) {
        if (snapshot.recent.any { it.alert.id == a.id }) return // the same alert after a reconnect
        val now = System.currentTimeMillis()
        val shown = showAlert(a, now)
        val item = Received(a, now, shown)
        update(snapshot.copy(recent = (listOf(item) + snapshot.recent).take(RECENT_MAX)))
        if (vault.flag(Vault.PHONE_ALERTS, true)) Notifier.alert(app, a)
    }

    /** A card from a lens app on the PC. `clear` takes that app's card down. */
    private fun hud(c: HudCard) {
        if (!snapshot.hudSeen) {
            Diag.log("hub", "first lens card from the PC: ${c.app}/${c.card}")
            update(snapshot.copy(hudSeen = true))
        }
        if (c.card == "clear") {
            if (standing?.card?.app == c.app) standing = null
        } else {
            standing = Lens(labelled(c), head(c), System.currentTimeMillis(), c.ttl * 1000L)
        }
        refreshLens()
    }

    private fun showAlert(a: Alert, now: Long): Boolean {
        val card = HudCard.fromAlert(a, alertTag(a), time(now))
        overlay = Lens(card, head(card), now, a.ttl * 1000L)
        return refreshLens()
    }

    /** Sends a spoken question to the PC. False when the PC is not connected or nothing was said. */
    fun ask(text: String): Boolean {
        if (snapshot.hub != Hub.ON) return false
        val payload = Ask.build("q" + System.currentTimeMillis().toString(36), text, lang()) ?: return false
        return hub?.publish(Ask.TOPIC, payload) == true
    }

    private fun lang() = app.resources.configuration.locales[0].language

    /** Sends a line the phone heard to the PC's Captions app. False when the PC is not connected. */
    fun caption(text: String, final: Boolean): Boolean {
        if (snapshot.hub != Hub.ON) return false
        val payload = Hear.caption("c" + System.currentTimeMillis().toString(36), text, final, lang()) ?: return false
        return hub?.publish(Hear.CAPTION, payload) == true
    }

    enum class Look { SENT, NO_PC, NO_GLASSES, NO_PHOTO, TOO_BIG }

    /** Takes a picture with the glasses camera and sends it with [question] to the PC's Look and ask app. */
    fun look(question: String, done: (Look) -> Unit) {
        if (snapshot.hub != Hub.ON) { done(Look.NO_PC); return }
        if (!glasses.connected) { done(Look.NO_GLASSES); return }
        glasses.photo { bytes ->
            if (bytes == null) { done(Look.NO_PHOTO); return@photo }
            Thread {
                val b64 = try { Shrink.jpegBase64(bytes) } catch (e: Throwable) { null }
                main.post {
                    val payload = b64?.let { Hear.look("l" + System.currentTimeMillis().toString(36), question, it, lang()) }
                    done(when {
                        payload == null -> Look.TOO_BIG
                        hub?.publish(Hear.LOOK, payload) == true -> Look.SENT
                        else -> Look.NO_PC
                    })
                }
            }.start()
        }
    }

    /** Sends a made-up alert straight to the glasses, without the hub. */
    fun showTest(): Boolean {
        val a = Alert(
            id = "test-" + System.currentTimeMillis(), ts = System.currentTimeMillis(), kind = "test",
            level = Alert.LEVEL_INFO, title = app.getString(R.string.test_title), body = app.getString(R.string.test_body),
            ttl = Alert.TTL_DEFAULT, source = Alert.SOURCE_BROKER,
        )
        val now = System.currentTimeMillis()
        val shown = showAlert(a, now)
        update(snapshot.copy(recent = (listOf(Received(a, now, shown)) + snapshot.recent).take(RECENT_MAX)))
        return shown
    }

    // ---- the lens ----

    private fun live(l: Lens?, now: Long) = l != null && (l.ttlMs <= 0 || now - l.since < l.ttlMs)

    /** Works out what the lens should show now, shows it, and schedules the next change. True when it reached the glasses. */
    private fun refreshLens(): Boolean {
        val now = System.currentTimeMillis()
        if (!live(overlay, now)) overlay = null
        if (!live(standing, now)) standing = null
        // The clock in a standing card's top line moves on by itself.
        standing?.let { s -> head(s.card).takeIf { it != s.head }?.let { standing = s.copy(head = it) } }
        val show = overlay ?: standing
        update(snapshot.copy(lens = show))
        main.removeCallbacks(tick)
        val ends = listOfNotNull(overlay, standing).filter { it.ttlMs > 0 }.map { it.since + it.ttlMs - now }
        val nextMinute = 60_000 - now % 60_000
        main.postDelayed(tick, ((ends + nextMinute).minOrNull() ?: nextMinute).coerceAtLeast(50) + 20)
        return pushLens()
    }

    private fun pushLens(): Boolean {
        val l = snapshot.lens
        val ok = when {
            l == null -> { if (glasses.connected) glasses.close(); true }
            else -> glasses.show(l.card, l.head)
        }
        if (glasses.lensEver && !snapshot.lensEver) update(snapshot.copy(lensEver = true))
        report()
        return ok && glasses.connected
    }

    /**
     * Tells the PC how the glasses are doing (`lab/in/glass`): at once when something changed, and
     * every 30 seconds with [force] so the PC can tell a quiet relay from a gone one.
     */
    private fun report(force: Boolean = false) {
        val h = hub ?: return
        if (snapshot.hub != Hub.ON) return
        val shown = glasses.lastShown
        val info = glasses.info
        val now = System.currentTimeMillis()
        val key = listOf(glasses.state, glasses.host(), info.battery, info.wearing, shown, snapshot.hudSeen).toString()
        if (!force && key == lastStatus) return
        // A burst of changes (connecting, then a card) goes out as at most a few messages a second.
        if (!force && now - lastStatusAt < 250) { main.postDelayed({ report() }, 260); return }
        lastStatus = key
        lastStatusAt = now
        h.publish(GlassStatus.TOPIC, GlassStatus.build(glasses.state.name.lowercase(), glasses.host(), info.battery, info.wearing, shown?.first, shown?.second, snapshot.hudSeen, now))
    }

    /** The text behind Settings → Copy diagnostics: no address, password, token or glasses identity. */
    fun diagnostics(): String {
        val s = snapshot
        val version = try { app.packageManager.getPackageInfo(app.packageName, 0).versionName } catch (e: Exception) { null }
        val facts = mutableListOf(
            "relay" to (version ?: "?"),
            "android" to "${Build.VERSION.RELEASE} (API ${Build.VERSION.SDK_INT}), ${Build.MANUFACTURER} ${Build.MODEL}",
            "rokid sdk" to "CXR-L ${BuildConfig.CXR_L_VERSION}",
            "rokid app" to (glasses.hostName()?.let { "$it ${glasses.hostVersion() ?: ""}".trim() } ?: "not installed"),
            "approval saved" to (if (vault.has(Vault.ROKID_TOKEN)) "yes" else "no"),
            "glasses" to (s.glass.name.lowercase() + (s.glassDetail?.let { " ($it)" } ?: "")),
            "battery / worn" to "${s.glassInfo.battery?.let { "$it%" } ?: "?"} / ${s.glassInfo.wearing ?: "?"}",
            "lens" to "last card ${glasses.lastShown?.let { if (it.second) "shown" else "not shown" } ?: "none"}, any shown: ${if (s.lensEver) "yes" else "no"}",
            "hub" to (if (s.running) s.hub.name.lowercase() else "stopped") + ", lens cards from the PC: " + (if (s.hudSeen) "yes" else "no"),
        )
        facts += "sdk calls" to glasses.probe().joinToString(", ") { (k, v) -> if (v) k else "$k MISSING" }
        return Diag.report(facts)
    }

    private fun time(at: Long) = DateFormat.getTimeInstance(DateFormat.SHORT).format(Date(at))

    private fun head(c: HudCard): String {
        val label = when (c.app) {
            "alert" -> app.getString(if (c.urgent) R.string.tag_alert else R.string.tag_info)
            else -> c.label.ifEmpty { c.app.replace('-', ' ') }
        }
        return HudLayout.head(c, label, time(System.currentTimeMillis()))
    }

    /** A lens app's card with where its values came from in the footer whenever that is not live hub data or a model. */
    private fun labelled(c: HudCard): HudCard {
        val src = sourceLabel(c.source) ?: return c
        if (c.source == Alert.SOURCE_MODEL || c.foot.contains(src)) return c
        return c.copy(foot = listOf(c.foot, src).filter { it.isNotEmpty() }.joinToString(" · ").take(HudCard.FOOT_MAX + 12))
    }

    private fun alertTag(a: Alert) = sourceLabel(a.source) ?: ""

    fun linesFor(a: Alert, receivedAt: Long): HudCard = HudCard.fromAlert(a, alertTag(a), time(receivedAt))

    /** A short name for where the values came from, or null for live hub data. */
    fun sourceLabel(a: Alert): String? = sourceLabel(a.source)

    fun sourceLabel(source: String): String? = when (source) {
        Alert.SOURCE_BROKER -> null
        "broker_with_simulator" -> app.getString(R.string.src_mixed)
        "replay" -> app.getString(R.string.src_replay)
        "built_in_simulator" -> app.getString(R.string.src_simulator)
        Alert.SOURCE_MODEL -> app.getString(R.string.src_model)
        else -> app.getString(R.string.src_unknown)
    }
}
