package com.wavrel.relay

import com.google.gson.JsonObject
import com.google.gson.JsonParser

/**
 * One screen for the lens, from the hub's `lab/out/hud` topic, format version 1 (docs/NOTIFY.md).
 * The desktop app's lens apps (room board, focus timer, teleprompter, answers) send these; an alert
 * from `lab/out/notify` is turned into one too, so the glasses have a single way of drawing.
 *
 * Four kinds of card, all green on black for a monochrome waveguide display:
 * - `status`: up to five label and value rows (the room board)
 * - `text`: a few lines of text (teleprompter, captions, a model's answer)
 * - `big`: one large value with a progress bar (a timer)
 * - `alert`: an alert, shown over the current card for its time and then put back
 * A `clear` card closes the lens screen. Anything that does not look like v1 is dropped.
 */
data class HudCard(
    val id: String,
    val app: String,
    val card: String,
    /** The app's name for the top line, in the PC's language; the app id when empty. */
    val label: String = "",
    val title: String,
    val rows: List<Pair<String, String>> = emptyList(),
    val body: String = "",
    val value: String = "",
    /** 0 to 1, or null for no bar. */
    val bar: Float? = null,
    val foot: String = "",
    /** Seconds on screen; 0 keeps it until another card replaces it. */
    val ttl: Int = 0,
    val source: String = Alert.SOURCE_BROKER,
    val urgent: Boolean = false,
) {
    /** Cards with the same shape can be updated in place instead of opening a new screen. */
    val shape: String get() = "$card:${rows.size}:${bar != null}"

    companion object {
        const val TOPIC = "lab/out/hud"
        const val MAX_PAYLOAD = 4096
        const val TITLE_MAX = 24
        const val LABEL_MAX = 14
        const val VALUE_MAX = 22
        const val ROWS_MAX = 5
        const val BODY_MAX = 240
        const val BODY_LINES = 6
        const val BIG_MAX = 10
        const val FOOT_MAX = 40
        const val NAME_MAX = 12
        const val TTL_MAX = 3600
        val CARDS = setOf("status", "text", "big", "clear")
        private val APP = Regex("^[a-z0-9-]{1,24}$")

        fun parse(payload: String): HudCard? {
            if (payload.isEmpty() || payload.length > MAX_PAYLOAD) return null
            val root = try { JsonParser.parseString(payload) } catch (e: Exception) { return null }
            if (!root.isJsonObject) return null
            val j = root.asJsonObject
            if (num(j, "v") != 1.0) return null
            val id = Alert.clean(str(j, "id"), 40)
            val app = str(j, "app") ?: return null
            val card = str(j, "card") ?: return null
            if (id.isEmpty() || !APP.matches(app) || card !in CARDS) return null
            val title = Alert.clean(str(j, "title"), TITLE_MAX)
            if (card != "clear" && title.isEmpty()) return null
            val rows = (j.get("rows")?.takeIf { it.isJsonArray }?.asJsonArray ?: emptyList()).mapNotNull { r ->
                if (!r.isJsonArray || r.asJsonArray.size() != 2) return@mapNotNull null
                val (l, v) = r.asJsonArray.map { e -> if (e.isJsonPrimitive && e.asJsonPrimitive.isString) e.asString else null }
                val label = Alert.clean(l, LABEL_MAX)
                if (label.isEmpty()) null else label to Alert.clean(v, VALUE_MAX)
            }.take(ROWS_MAX)
            if (card == "status" && rows.isEmpty()) return null
            val value = Alert.clean(str(j, "value"), BIG_MAX)
            if (card == "big" && value.isEmpty()) return null
            val body = lines(str(j, "body"))
            if (card == "text" && body.isEmpty()) return null
            val source = str(j, "source")
            return HudCard(
                id = id, app = app, card = card, title = title, label = Alert.clean(str(j, "label"), NAME_MAX),
                rows = if (card == "status") rows else emptyList(),
                body = if (card == "text") body else "",
                value = if (card == "big") value else "",
                bar = num(j, "bar")?.toFloat()?.coerceIn(0f, 1f)?.takeIf { card == "big" },
                foot = Alert.clean(str(j, "foot"), FOOT_MAX),
                ttl = num(j, "ttl")?.toInt()?.coerceIn(0, TTL_MAX) ?: 0,
                source = if (source != null && source in Alert.SOURCES) source else Alert.SOURCE_UNKNOWN,
            )
        }

        /** An alert as a card: its own line on top (alert or info, and where the values came from), title, body and time. */
        fun fromAlert(a: Alert, tag: String, time: String) = HudCard(
            id = a.id, app = "alert", card = "alert", title = a.title, body = a.body,
            foot = listOf(tag, time).filter { it.isNotEmpty() }.joinToString(" · "),
            ttl = a.ttl, source = a.source, urgent = a.urgent,
        )

        /** Keeps line breaks (a teleprompter or captions need them) but at most [BODY_LINES] lines of cleaned text. */
        internal fun lines(s: String?): String {
            if (s == null) return ""
            return s.replace("\r\n", "\n").split('\n').map { Alert.clean(it, BODY_MAX) }
                .dropWhile { it.isEmpty() }.dropLastWhile { it.isEmpty() }.take(BODY_LINES)
                .joinToString("\n").let { if (it.length > BODY_MAX) it.substring(0, BODY_MAX).trimEnd() else it }
        }

        private fun str(j: JsonObject, key: String): String? {
            val e = j.get(key) ?: return null
            return if (e.isJsonPrimitive && e.asJsonPrimitive.isString) e.asString else null
        }

        private fun num(j: JsonObject, key: String): Double? {
            val e = j.get(key) ?: return null
            return if (e.isJsonPrimitive && e.asJsonPrimitive.isNumber) e.asDouble.takeIf { it.isFinite() } else null
        }
    }
}
