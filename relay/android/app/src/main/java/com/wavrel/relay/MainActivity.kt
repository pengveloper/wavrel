package com.wavrel.relay

import android.Manifest
import android.app.Activity
import android.app.AlertDialog
import android.net.ConnectivityManager
import java.net.Inet4Address
import android.content.ClipData
import android.content.ClipboardManager
import android.content.Intent
import android.content.pm.PackageManager
import android.content.res.ColorStateList
import android.os.Build
import android.os.Bundle
import android.os.Handler
import android.os.Looper
import android.text.SpannableStringBuilder
import android.text.Spanned
import android.text.format.DateFormat
import android.text.style.StyleSpan
import android.text.style.TabStopSpan
import android.graphics.Typeface
import android.view.LayoutInflater
import android.view.View
import android.view.WindowInsets
import android.view.WindowManager
import android.widget.Button
import android.widget.EditText
import android.widget.LinearLayout
import android.widget.Switch
import android.widget.TextView
import android.widget.Toast
import android.speech.RecognizerIntent
import android.content.ActivityNotFoundException

class MainActivity : Activity() {
    private val main = Handler(Looper.getMainLooper())
    private lateinit var lens: LensView
    private lateinit var runState: TextView
    private lateinit var toggle: Button
    private lateinit var toggleHint: TextView
    private lateinit var ask: Button
    private lateinit var captionsBtn: Button
    private lateinit var lookBtn: Button
    private lateinit var lensHelp: TextView
    private lateinit var captions: Captions
    private lateinit var address: EditText
    private lateinit var password: EditText
    private lateinit var glassLine: TextView
    private lateinit var glassApprove: Button
    private lateinit var glassAction: Button
    private lateinit var glassSteps: TextView
    private lateinit var glassNext: TextView
    private lateinit var phoneAlerts: Switch
    private lateinit var recent: LinearLayout
    private lateinit var recentEmpty: TextView
    private var shownRecent: List<Relay.Received>? = null
    private var pending: (() -> Unit)? = null

    private val render: (Relay.Snapshot) -> Unit = { s -> draw(s) }

    override fun onCreate(savedInstanceState: Bundle?) {
        super.onCreate(savedInstanceState)
        Relay.init(this)
        Notifier.channels(this)
        // Draw behind the system bars on every Android version, as Android 15 does by default.
        if (Build.VERSION.SDK_INT in 30..34) {
            @Suppress("DEPRECATION")
            window.setDecorFitsSystemWindows(false)
        } else if (Build.VERSION.SDK_INT < 30) {
            @Suppress("DEPRECATION")
            window.decorView.systemUiVisibility = View.SYSTEM_UI_FLAG_LAYOUT_STABLE or
                View.SYSTEM_UI_FLAG_LAYOUT_FULLSCREEN or View.SYSTEM_UI_FLAG_LAYOUT_HIDE_NAVIGATION
        }
        setContentView(R.layout.activity_main)
        applyInsets(findViewById(R.id.content))

        lens = findViewById(R.id.lens)
        runState = findViewById(R.id.run_state)
        toggle = findViewById(R.id.toggle)
        ask = findViewById(R.id.ask)
        captionsBtn = findViewById(R.id.captions)
        lookBtn = findViewById(R.id.look)
        lensHelp = findViewById(R.id.lens_apps_help)
        captions = Captions(this, onLine = { text, final -> Relay.caption(text, final) }, onStop = { reason ->
            window.clearFlags(WindowManager.LayoutParams.FLAG_KEEP_SCREEN_ON)
            drawCaptions()
            reason?.let { Toast.makeText(this, it, Toast.LENGTH_SHORT).show() }
        })
        toggleHint = findViewById(R.id.toggle_hint)
        address = findViewById(R.id.address)
        password = findViewById(R.id.password)
        glassLine = findViewById(R.id.glass_line)
        glassApprove = findViewById(R.id.glass_approve)
        glassAction = findViewById(R.id.glass_action)
        glassSteps = findViewById(R.id.glass_steps)
        glassNext = findViewById(R.id.glass_next)
        phoneAlerts = findViewById(R.id.phone_alerts)
        recent = findViewById(R.id.recent)
        recentEmpty = findViewById(R.id.recent_empty)

        val v = Relay.vault
        address.setText(v.string(Vault.HUB_ADDRESS) ?: "")
        if (savedInstanceState == null) offerPairing(intent)
        refreshSecretHints()
        phoneAlerts.isChecked = v.flag(Vault.PHONE_ALERTS, true)
        phoneAlerts.setOnCheckedChangeListener { _, on -> v.putFlag(Vault.PHONE_ALERTS, on) }

        toggle.setOnClickListener {
            val s = Relay.snapshot
            val retry = s.hub == Relay.Hub.WRONG_PASSWORD || s.hub == Relay.Hub.NOT_LOCAL
            if (s.running && !retry) RelayService.stop(this) else startRelay()
        }
        // The Rokid companion app asks the person once; its answer comes back in onActivityResult.
        glassApprove.setOnClickListener {
            if (!Relay.glasses.approve(this) && Relay.glasses.state == Relay.Glass.NO_APP) toast(R.string.glass_no_app_help)
        }
        glassAction.setOnClickListener {
            if (Relay.glasses.connected || Relay.glasses.state == Relay.Glass.PAUSED) Relay.glasses.disconnect() else Relay.glasses.connect()
        }
        findViewById<Button>(R.id.glass_forget).setOnClickListener { Relay.glasses.forget() }
        findViewById<Button>(R.id.glass_diag).setOnClickListener {
            val clip = getSystemService(ClipboardManager::class.java)
            clip.setPrimaryClip(ClipData.newPlainText(getString(R.string.diag_copy), Relay.diagnostics()))
            // Android 13 and later show their own confirmation when something is copied.
            if (Build.VERSION.SDK_INT < 33) toast(R.string.diag_copied)
        }
        ask.setOnClickListener {
            if (Relay.snapshot.hub != Relay.Hub.ON) { toast(R.string.ask_not_connected); return@setOnClickListener }
            val speak = Intent(RecognizerIntent.ACTION_RECOGNIZE_SPEECH)
                .putExtra(RecognizerIntent.EXTRA_LANGUAGE_MODEL, RecognizerIntent.LANGUAGE_MODEL_FREE_FORM)
                .putExtra(RecognizerIntent.EXTRA_PROMPT, getString(R.string.ask_prompt))
                .putExtra(RecognizerIntent.EXTRA_MAX_RESULTS, 1)
            try {
                startActivityForResult(speak, REQ_ASK)
            } catch (e: ActivityNotFoundException) {
                toast(R.string.ask_no_speech)
            }
        }
        captionsBtn.setOnClickListener {
            if (captions.on) { captions.stop(); return@setOnClickListener }
            if (Relay.snapshot.hub != Relay.Hub.ON) { toast(R.string.captions_need_pc); return@setOnClickListener }
            if (!captions.available()) { toast(R.string.captions_unavailable); return@setOnClickListener }
            val go = {
                if (captions.start()) window.addFlags(WindowManager.LayoutParams.FLAG_KEEP_SCREEN_ON)
                drawCaptions()
            }
            if (checkSelfPermission(Manifest.permission.RECORD_AUDIO) == PackageManager.PERMISSION_GRANTED) go()
            else { pending = go; requestPermissions(arrayOf(Manifest.permission.RECORD_AUDIO), REQ_MIC) }
        }
        lookBtn.setOnClickListener {
            if (Relay.snapshot.hub != Relay.Hub.ON) { toast(R.string.ask_not_connected); return@setOnClickListener }
            if (!Relay.glasses.connected) { toast(R.string.look_no_glasses); return@setOnClickListener }
            val speak = Intent(RecognizerIntent.ACTION_RECOGNIZE_SPEECH)
                .putExtra(RecognizerIntent.EXTRA_LANGUAGE_MODEL, RecognizerIntent.LANGUAGE_MODEL_FREE_FORM)
                .putExtra(RecognizerIntent.EXTRA_PROMPT, getString(R.string.look_prompt))
                .putExtra(RecognizerIntent.EXTRA_MAX_RESULTS, 1)
            try { startActivityForResult(speak, REQ_LOOK) } catch (e: ActivityNotFoundException) { sendLook("") }
        }
        findViewById<Button>(R.id.test).setOnClickListener {
            if (!Relay.glasses.connected) toast(R.string.test_not_connected)
            else if (!Relay.showTest()) toast(R.string.test_failed)
        }
    }

    override fun onStart() {
        super.onStart()
        Relay.listen(render)
    }

    private fun drawCaptions() {
        captionsBtn.text = getString(if (captions.on) R.string.captions_off else R.string.captions_on)
        lensHelp.text = getString(if (captions.on) R.string.captions_running else R.string.lens_apps_help)
    }

    private fun sendLook(question: String) {
        toast(R.string.look_taking)
        Relay.look(question) { r ->
            toast(when (r) {
                Relay.Look.SENT -> R.string.look_sent
                Relay.Look.NO_PC -> R.string.ask_not_connected
                Relay.Look.NO_GLASSES -> R.string.look_no_glasses
                Relay.Look.NO_PHOTO -> R.string.look_no_photo
                Relay.Look.TOO_BIG -> R.string.look_too_big
            })
        }
    }

    override fun onStop() {
        // Android lets an app use the microphone only in the foreground; captions stop with the screen.
        if (captions.on) captions.stop()
        Relay.unlisten(render)
        main.removeCallbacksAndMessages(null)
        super.onStop()
    }

    /**
     * The status bar stays clear: the scroll view itself starts below it (so nothing scrolls under
     * the clock), while the content keeps the side and bottom insets and can still scroll above the
     * gesture bar.
     */
    private fun applyInsets(content: View) {
        val base = content.paddingTop
        val scroller = content.parent as View
        scroller.setOnApplyWindowInsetsListener { _, insets ->
            val (l, t, r, b) = if (Build.VERSION.SDK_INT >= 30) {
                val i = insets.getInsets(WindowInsets.Type.systemBars() or WindowInsets.Type.displayCutout() or WindowInsets.Type.ime())
                listOf(i.left, i.top, i.right, i.bottom)
            } else {
                @Suppress("DEPRECATION")
                listOf(insets.systemWindowInsetLeft, insets.systemWindowInsetTop, insets.systemWindowInsetRight, insets.systemWindowInsetBottom)
            }
            scroller.setPadding(0, t, 0, 0)
            content.setPadding(base + l, base, base + r, base + b)
            insets
        }
    }

    override fun onNewIntent(intent: Intent) {
        super.onNewIntent(intent)
        offerPairing(intent)
    }

    /**
     * A pairing link from the PC's QR code: asks before using it, then fills in the address and the
     * password and starts the relay. The link is dropped from the activity afterwards, so turning the
     * phone does not ask again.
     */
    private fun offerPairing(intent: Intent?) {
        val data = intent?.dataString ?: return
        setIntent(Intent(intent).setData(null))
        val offer = Pairing.parse(data)
        if (offer == null) { toast(R.string.pair_bad); return }
        val target = Pairing.pick(offer, phoneIpv4())
        AlertDialog.Builder(this)
            .setTitle(R.string.pair_title)
            .setMessage(getString(R.string.pair_message, target))
            .setPositiveButton(R.string.pair_connect) { _, _ ->
                address.setText(target)
                password.setText(offer.password)
                if (Relay.snapshot.running) {
                    RelayService.stop(this)
                    main.postDelayed({ startRelay() }, 400)
                } else {
                    startRelay()
                }
            }
            .setNegativeButton(R.string.pair_cancel, null)
            .show()
    }

    /** This phone's IPv4 addresses on the active network, to pick the PC address on the same Wi-Fi. */
    private fun phoneIpv4(): List<String> = try {
        val cm = getSystemService(ConnectivityManager::class.java)
        cm.getLinkProperties(cm.activeNetwork)?.linkAddresses.orEmpty()
            .mapNotNull { (it.address as? Inet4Address)?.hostAddress }
    } catch (e: Exception) { emptyList() }

    private fun refreshSecretHints() {
        val v = Relay.vault
        password.text = null
        password.hint = getString(if (v.has(Vault.HUB_PASSWORD)) R.string.hint_saved else R.string.hint_password)
    }

    // ---- relay on / off ----

    private fun startRelay() {
        val parsed = HubAddress.parse(address.text.toString())
        val problem = parsed.problem
        if (problem != null) {
            toggleHint.text = getString(
                when (problem) {
                    HubAddress.Problem.EMPTY -> R.string.addr_empty
                    HubAddress.Problem.BAD_HOST -> R.string.addr_bad_host
                    HubAddress.Problem.BAD_PORT -> R.string.addr_bad_port
                    HubAddress.Problem.LOOPBACK -> R.string.addr_loopback
                    HubAddress.Problem.NOT_PRIVATE -> R.string.addr_not_private
                },
            )
            toggleHint.setTextColor(getColor(R.color.bad))
            address.requestFocus()
            return
        }
        val pw = password.text.toString()
        if (pw.isEmpty() && !Relay.vault.has(Vault.HUB_PASSWORD)) {
            toggleHint.text = getString(R.string.pw_empty)
            toggleHint.setTextColor(getColor(R.color.bad))
            password.requestFocus()
            return
        }
        Relay.vault.putString(Vault.HUB_ADDRESS, parsed.address.toString())
        address.setText(parsed.address.toString())
        if (pw.isNotEmpty()) Relay.vault.putSecretText(Vault.HUB_PASSWORD, pw)
        refreshSecretHints()
        toggleHint.text = null
        val go = { RelayService.start(this) }
        if (Build.VERSION.SDK_INT >= 33 && checkSelfPermission(Manifest.permission.POST_NOTIFICATIONS) != PackageManager.PERMISSION_GRANTED) {
            pending = go
            requestPermissions(arrayOf(Manifest.permission.POST_NOTIFICATIONS), REQ_NOTIFY)
        } else {
            go()
        }
    }

    override fun onRequestPermissionsResult(requestCode: Int, permissions: Array<out String>, grantResults: IntArray) {
        super.onRequestPermissionsResult(requestCode, permissions, grantResults)
        val action = pending
        pending = null
        if (requestCode == REQ_NOTIFY) action?.invoke() // the relay runs either way; only phone alerts need this
        if (requestCode == REQ_MIC) {
            if (grantResults.isNotEmpty() && grantResults[0] == PackageManager.PERMISSION_GRANTED) action?.invoke()
            else toast(R.string.captions_no_mic)
        }
    }

    // ---- answers from other screens ----

    override fun onActivityResult(requestCode: Int, resultCode: Int, data: Intent?) {
        super.onActivityResult(requestCode, resultCode, data)
        when (requestCode) {
            REQ_LOOK -> if (resultCode == RESULT_OK) sendLook(data?.getStringArrayListExtra(RecognizerIntent.EXTRA_RESULTS)?.firstOrNull().orEmpty())
            REQ_ASK -> {
                if (resultCode != RESULT_OK) return
                val said = data?.getStringArrayListExtra(RecognizerIntent.EXTRA_RESULTS)?.firstOrNull().orEmpty()
                toast(if (said.isBlank()) R.string.ask_nothing else if (Relay.ask(said)) R.string.ask_sent else R.string.ask_not_connected)
            }
            // The Rokid app's approval screen answers with a request code the SDK picks.
            else -> Relay.glasses.onApproval(resultCode, data)
        }
    }

    // ---- drawing ----

    private fun draw(s: Relay.Snapshot) {
        runState.text = getString(if (s.running) R.string.state_running else R.string.state_stopped)
        runState.setTextColor(getColor(if (s.running) R.color.ok else R.color.muted))
        runState.backgroundTintList = ColorStateList.valueOf(getColor(if (s.running) R.color.ok_soft else R.color.raise))
        // After a wrong password the button retries with what is in the field instead of stopping.
        val retry = s.running && (s.hub == Relay.Hub.WRONG_PASSWORD || s.hub == Relay.Hub.NOT_LOCAL)
        val stops = s.running && !retry
        toggle.text = getString(if (retry) R.string.retry_relay else if (stops) R.string.stop_relay else R.string.start_relay)
        toggle.setBackgroundResource(if (stops) R.drawable.bg_secondary else R.drawable.bg_primary)
        toggle.setTextColor(getColor(if (stops) R.color.text else R.color.ink))

        node(R.id.hub_dot, R.id.hub_state, Labels.hubTone(s.hub), s.hubAddress?.takeIf { s.hub == Relay.Hub.ON } ?: Labels.hub(this, s))
        // The phone only counts as relaying once the PC is connected.
        val phoneTone = if (!s.running) Labels.Tone.IDLE else if (s.hub == Relay.Hub.ON) Labels.Tone.GOOD else Labels.Tone.BUSY
        node(R.id.phone_dot, R.id.phone_state, phoneTone,
            getString(if (!s.running) R.string.phone_idle else if (s.hub == Relay.Hub.ON) R.string.phone_relaying else R.string.phone_waiting))
        node(R.id.glass_dot, R.id.glass_state, Labels.glassTone(s.glass), Labels.glassShort(this, s.glass))
        link(R.id.link1a, R.id.link1b, s.hub == Relay.Hub.ON)
        link(R.id.link2a, R.id.link2b, s.glass == Relay.Glass.ON && s.running)
        // A spoken question needs the PC; the answer then comes back like any alert.
        ask.isEnabled = s.hub == Relay.Hub.ON
        ask.alpha = if (ask.isEnabled) 1f else 0.45f
        lookBtn.alpha = if (s.hub == Relay.Hub.ON && s.glass == Relay.Glass.ON) 1f else 0.45f
        captionsBtn.alpha = if (s.hub == Relay.Hub.ON || captions.on) 1f else 0.45f
        if (captions.on && s.hub != Relay.Hub.ON) captions.stop()

        val help = when (s.hub) {
            Relay.Hub.WRONG_PASSWORD -> R.string.hub_wrong_password_help
            Relay.Hub.BLOCKED -> R.string.hub_blocked_help
            Relay.Hub.NOT_LOCAL -> R.string.hub_not_local_help
            else -> 0
        }
        if (help != 0) {
            toggleHint.text = getString(help)
            toggleHint.setTextColor(getColor(R.color.bad))
        }

        val shown = s.lens
        if (shown != null) {
            lens.showCard(shown)
        } else {
            lens.showIdle(
                getString(if (s.running) R.string.lens_waiting else if (address.text.isNullOrBlank()) R.string.lens_unpaired else R.string.lens_off),
                getString(if (s.running) R.string.lens_waiting_body else if (address.text.isNullOrBlank()) R.string.lens_unpaired_body else R.string.lens_off_body),
            )
        }

        val app = Relay.glasses.hostName()
        val parts = mutableListOf(Labels.glassShort(this, s.glass))
        if (app != null) parts.add(0, app)
        s.glassInfo.battery?.let { parts += getString(R.string.glass_battery, it) }
        s.glassInfo.wearing?.let { parts += getString(if (it) R.string.glass_worn else R.string.glass_not_worn) }
        glassLine.text = when {
            app == null -> getString(R.string.glass_no_app_line)
            s.glass == Relay.Glass.NONE -> getString(R.string.glass_none_line, app)
            else -> parts.joinToString(" · ") + (s.glassDetail?.let { " — $it" } ?: "")
        }
        val approved = Relay.vault.has(Vault.ROKID_TOKEN)
        glassApprove.text = getString(if (approved) R.string.glass_approve_again else R.string.glass_approve, app ?: "Rokid")
        glassApprove.isEnabled = app != null
        glassAction.visibility = if (approved) View.VISIBLE else View.GONE
        glassAction.text = getString(if (s.glass == Relay.Glass.ON || s.glass == Relay.Glass.PAUSED) R.string.glass_disconnect else R.string.glass_reconnect)
        findViewById<View>(R.id.glass_forget).visibility = if (approved) View.VISIBLE else View.GONE
        // A saved approval the Rokid app no longer accepts counts as not allowed: the fix is to ask again.
        drawSteps(s, app, approved && s.glass != Relay.Glass.NEED_APPROVAL)

        if (s.recent !== shownRecent) {
            shownRecent = s.recent
            drawRecent(s.recent)
        }
    }

    /** The first-connection checklist: a tick for each step that works and what to do next. */
    private fun drawSteps(s: Relay.Snapshot, app: String?, approved: Boolean) {
        val f = GlassSteps.Facts(
            app = app != null && s.glass != Relay.Glass.OLD_APP,
            approved = approved,
            connected = s.glass == Relay.Glass.ON || s.glass == Relay.Glass.PAUSED,
            lens = s.lensEver,
            hub = s.running && s.hub == Relay.Hub.ON,
            card = s.hudSeen,
        )
        val next = GlassSteps.next(f)
        val text = SpannableStringBuilder()
        val spoken = mutableListOf(getString(R.string.steps_title))
        text.append(getString(R.string.steps_title), StyleSpan(Typeface.BOLD), Spanned.SPAN_EXCLUSIVE_EXCLUSIVE)
        for ((step, done) in GlassSteps.done(f)) {
            val name = when (step) {
                GlassSteps.Step.APP -> getString(R.string.step_app, app ?: "Hi Rokid")
                GlassSteps.Step.APPROVE -> getString(R.string.step_approve)
                GlassSteps.Step.CONNECT -> getString(R.string.step_connect)
                GlassSteps.Step.LENS -> getString(R.string.step_lens)
                GlassSteps.Step.HUB -> getString(R.string.step_hub)
                GlassSteps.Step.CARD -> getString(R.string.step_card)
            }
            val mark = if (done) "✓" else if (step == next) "→" else "○"
            text.append("\n").append("$mark\t$name")
            spoken += getString(if (done) R.string.step_done else if (step == next) R.string.step_next else R.string.step_later) + ": " + name
        }
        // A tab stop lines the step names up whatever width each mark has.
        text.setSpan(TabStopSpan.Standard((26 * resources.displayMetrics.density).toInt()), 0, text.length, Spanned.SPAN_INCLUSIVE_INCLUSIVE)
        glassSteps.text = text
        glassSteps.contentDescription = spoken.joinToString(". ")
        val host = app ?: "Hi Rokid"
        glassNext.text = when (next) {
            GlassSteps.Step.APP -> if (s.glass == Relay.Glass.OLD_APP) s.glassDetail ?: getString(R.string.glass_old_app) else getString(R.string.next_app)
            GlassSteps.Step.APPROVE -> getString(R.string.next_approve, glassApprove.text)
            GlassSteps.Step.CONNECT -> getString(R.string.next_connect, host)
            GlassSteps.Step.LENS -> getString(R.string.next_lens)
            GlassSteps.Step.HUB -> getString(R.string.next_hub)
            GlassSteps.Step.CARD -> getString(R.string.next_card)
            null -> getString(R.string.next_all)
        }
    }

    private fun node(dotId: Int, stateId: Int, tone: Labels.Tone, text: String) {
        findViewById<View>(dotId).backgroundTintList = ColorStateList.valueOf(Labels.color(this, tone))
        findViewById<TextView>(stateId).text = text
    }

    private fun link(a: Int, b: Int, on: Boolean) {
        val c = ColorStateList.valueOf(getColor(if (on) R.color.ok else R.color.line2))
        findViewById<View>(a).backgroundTintList = c
        findViewById<View>(b).backgroundTintList = c
    }

    private fun drawRecent(items: List<Relay.Received>) {
        recent.removeAllViews()
        recentEmpty.visibility = if (items.isEmpty()) View.VISIBLE else View.GONE
        val inflater = LayoutInflater.from(this)
        for (r in items) {
            val row = inflater.inflate(R.layout.item_alert, recent, false)
            row.findViewById<View>(R.id.mark).backgroundTintList =
                ColorStateList.valueOf(getColor(if (r.alert.urgent) R.color.gold else R.color.wave))
            row.findViewById<TextView>(R.id.title).text = r.alert.title
            row.findViewById<TextView>(R.id.body).apply {
                text = r.alert.body
                visibility = if (r.alert.body.isEmpty()) View.GONE else View.VISIBLE
            }
            val parts = mutableListOf(DateFormat.getTimeFormat(this).format(r.at))
            Relay.sourceLabel(r.alert)?.let { parts += it }
            parts += getString(if (r.onGlasses) R.string.shown_on_glasses else R.string.not_on_glasses)
            row.findViewById<TextView>(R.id.meta).apply {
                text = parts.joinToString("  ·  ")
                setTextColor(getColor(if (r.alert.simulated) R.color.sim else R.color.muted))
            }
            recent.addView(row)
        }
    }

    private fun toast(res: Int) = Toast.makeText(this, res, Toast.LENGTH_SHORT).show()

    companion object {
        private const val REQ_NOTIFY = 1
        private const val REQ_ASK = 4
        private const val REQ_LOOK = 5
        private const val REQ_MIC = 6
    }
}
