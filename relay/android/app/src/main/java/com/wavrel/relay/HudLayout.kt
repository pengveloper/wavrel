package com.wavrel.relay

import com.google.gson.GsonBuilder

/**
 * JSON for Rokid's custom view (the same tree CXR-L and CXR-M take: LinearLayout and TextView with
 * `props`), for one [HudCard] on a 480 × 380 monochrome green waveguide display. Black is clear on
 * the lens, so the background is black and the layout is drawn with light alone: a header with the
 * app and the time, a thin rule, the card, another rule and a footer. Lines differ by size and
 * brightness only.
 *
 * Only properties that appear in Rokid's own examples are used (sizes, padding, margins, colours,
 * gravity, bold), so the screen does not depend on anything the glasses may not draw.
 */
object HudLayout {
    const val BRIGHT = "#FF00FF00"
    const val DIM = "#FF00B000"
    const val FAINT = "#FF005A00"
    const val BLACK = "#FF000000"
    const val BAR_CELLS = 20

    const val ID_HEAD = "hd_head"
    const val ID_TITLE = "hd_title"
    const val ID_BODY = "hd_body"
    const val ID_VALUE = "hd_value"
    const val ID_BAR = "hd_bar"
    const val ID_FOOT = "hd_foot"
    fun rowLabel(i: Int) = "hd_r${i}_l"
    fun rowValue(i: Int) = "hd_r${i}_v"

    private val gson = GsonBuilder().disableHtmlEscaping().create()

    /** The line on top: a marker, the app and the time, such as `◆ ROOM · 14:02`, or `▲ ALERT` for an urgent alert. */
    fun head(c: HudCard, appLabel: String, time: String): String =
        (if (c.urgent) "▲ " else "◆ ") + listOf(appLabel.uppercase(), time).filter { it.isNotEmpty() }.joinToString(" · ")

    /** A text bar such as ■■■■■□□□□□ for [bar] between 0 and 1. */
    fun bar(bar: Float): String {
        val on = Math.round(bar.coerceIn(0f, 1f) * BAR_CELLS)
        return "■".repeat(on) + "□".repeat(BAR_CELLS - on)
    }

    /** Every text on the screen by id, in drawing order: what [open] lays out and [update] changes. */
    fun texts(c: HudCard, head: String): LinkedHashMap<String, String> {
        val m = linkedMapOf(ID_HEAD to head, ID_TITLE to c.title)
        when (c.card) {
            "status" -> c.rows.forEachIndexed { i, (l, v) -> m[rowLabel(i)] = l; m[rowValue(i)] = v }
            "big" -> { m[ID_VALUE] = c.value; c.bar?.let { m[ID_BAR] = bar(it) } }
            else -> m[ID_BODY] = c.body
        }
        m[ID_FOOT] = c.foot
        return m
    }

    fun open(c: HudCard, head: String): String {
        val t = texts(c, head)
        val children = mutableListOf<Any>(
            text(ID_HEAD, t.getValue(ID_HEAD), "13sp", if (c.urgent) BRIGHT else DIM, bold = c.urgent),
            rule(top = "6dp", bottom = "10dp"),
            text(ID_TITLE, c.title, if (c.card == "alert") "24sp" else "20sp", BRIGHT, bold = true, bottom = "8dp"),
        )
        when (c.card) {
            "status" -> c.rows.indices.forEach { i ->
                children += mapOf(
                    "type" to "LinearLayout",
                    "props" to mapOf("layout_width" to "match_parent", "layout_height" to "wrap_content", "orientation" to "horizontal", "marginBottom" to "4dp"),
                    "children" to listOf(
                        text(rowLabel(i), t.getValue(rowLabel(i)), "16sp", DIM, width = "120dp"),
                        text(rowValue(i), t.getValue(rowValue(i)), "17sp", BRIGHT, bold = true),
                    ),
                )
            }
            "big" -> {
                children += text(ID_VALUE, c.value, "60sp", BRIGHT, bold = true, gravity = "center", bottom = "6dp")
                if (c.bar != null) children += text(ID_BAR, t.getValue(ID_BAR), "14sp", DIM, gravity = "center", bottom = "4dp")
            }
            else -> children += text(ID_BODY, c.body, if (c.card == "alert") "17sp" else "18sp", BRIGHT, bottom = "4dp")
        }
        children += rule(top = "8dp", bottom = "6dp")
        children += text(ID_FOOT, c.foot, "12sp", DIM)
        return gson.toJson(
            mapOf(
                "type" to "LinearLayout",
                "props" to mapOf(
                    "id" to "hd_root",
                    "layout_width" to "match_parent",
                    "layout_height" to "match_parent",
                    "orientation" to "vertical",
                    "gravity" to "center_vertical",
                    "paddingStart" to "24dp",
                    "paddingEnd" to "24dp",
                    "paddingTop" to "18dp",
                    "paddingBottom" to "18dp",
                    "backgroundColor" to BLACK,
                ),
                "children" to children,
            ),
        )
    }

    /**
     * Update payload (`{action, id, props}` per text that changed) from [before] to [after], or null
     * when the two cards do not have the same shape and the screen has to be opened again.
     */
    fun update(before: HudCard, beforeHead: String, after: HudCard, afterHead: String): String? {
        if (before.shape != after.shape) return null
        val old = texts(before, beforeHead)
        val changed = texts(after, afterHead).filter { (id, v) -> old[id] != v }
        return gson.toJson(changed.map { (id, v) -> mapOf("action" to "update", "id" to id, "props" to mapOf("text" to v)) })
    }

    private fun rule(top: String, bottom: String) = mapOf(
        "type" to "LinearLayout",
        "props" to mapOf("layout_width" to "match_parent", "layout_height" to "1dp", "marginTop" to top, "marginBottom" to bottom, "backgroundColor" to FAINT),
    )

    private fun text(
        id: String, value: String, size: String, color: String, bold: Boolean = false,
        width: String = "match_parent", gravity: String = "start", bottom: String = "0dp",
    ): Map<String, Any> {
        val props = linkedMapOf<String, Any>(
            "id" to id,
            "layout_width" to width,
            "layout_height" to "wrap_content",
            "text" to value,
            "textSize" to size,
            "textColor" to color,
            "gravity" to gravity,
            "marginBottom" to bottom,
        )
        if (bold) props["textStyle"] = "bold"
        return mapOf("type" to "TextView", "props" to props)
    }
}
