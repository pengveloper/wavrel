package com.wavrel.relay

import com.google.gson.Gson
import com.google.gson.JsonObject

/**
 * What the phone tells the PC about the glasses, on `lab/in/glass` (docs/NOTIFY.md): whether they
 * are connected, their battery and whether they are worn, and whether the last card reached the
 * lens. The PC's glasses screen shows it, so a lens app can be checked from the PC without looking
 * at the phone. Sent when something changes and every 30 seconds while the hub is connected. It
 * carries no name, serial or address of the glasses.
 */
object GlassStatus {
    const val TOPIC = "lab/in/glass"
    const val EVERY_MS = 30_000L
    private val ID = Regex("^[A-Za-z0-9_-]{1,40}$")

    /** The Rokid companion apps by package (the same as [RokidLink.HOSTS]), as the PC names them. */
    private val APPS = mapOf("com.rokid.sprite.global.aiapp" to "hi-rokid", "com.rokid.sprite.aiapp" to "rokid-ai")
    private val STATE = Regex("^[a-z_]{1,20}$")

    fun app(host: String?) = APPS[host]

    /**
     * [state] is a [Relay.Glass] name in lower case. [shown] is the id of the last card the relay
     * tried to put on the lens and [ok] whether it got there; [hud] says whether any lens card has
     * come from the PC since the relay started.
     */
    fun build(state: String, host: String?, battery: Int?, wearing: Boolean?, shown: String?, ok: Boolean?, hud: Boolean, at: Long): String =
        Gson().toJson(JsonObject().apply {
            addProperty("v", 1)
            addProperty("state", state.takeIf { STATE.matches(it) } ?: "unknown")
            app(host)?.let { addProperty("app", it) }
            battery?.takeIf { it in 0..100 }?.let { addProperty("battery", it) }
            wearing?.let { addProperty("wearing", it) }
            shown?.takeIf { ID.matches(it) }?.let { id ->
                addProperty("shown", id)
                addProperty("ok", ok == true)
            }
            addProperty("hud", hud)
            addProperty("at", at)
            addProperty("from", "relay")
        })
}
