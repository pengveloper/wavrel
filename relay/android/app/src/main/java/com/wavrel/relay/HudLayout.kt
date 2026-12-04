package com.wavrel.relay

import com.google.gson.GsonBuilder

/**
 * The lens screen for one [HudCard] on Rokid's 480 × 380 monochrome green waveguide display, as the
 * JSON tree CXR-L 1.1 takes for a custom view (LinearLayout and TextView with `props`). Black is
 * clear on the lens, so the background is black and everything is drawn with light alone.
 *
 * CXR-L 1.1 fixes the tree when the session is created (`viewData`) and afterwards only changes
 * properties of nodes that exist (`customViewUpdate`). So every card uses the same five lines, and a
 * new card is only new text: a header with the app and the time, a rule, the title, the main block
 * and, under a second rule, the footer. Status rows become "label · value" lines in the main block; a
 * big value is the main block at a large size, with its bar at the start of the footer. Changing
 * the size is the one update besides text; if the glasses ignore it, the value still shows, smaller.
 *
 * Only the layout keys Rokid's CXR-L 1.1 documentation lists are used (sizes, padding, margin bottom,
 * colours, gravity, bold), so the screen does not depend on anything the glasses may not draw.
 */
object HudLayout {
    const val BRIGHT = "#FF00FF00"
    const val DIM = "#FF00B000"
    const val FAINT = "#FF005A00"
    const val BLACK = "#FF000000"
    const val BAR_CELLS = 20

    const val ID_ROOT = "hd_root"
    const val ID_HEAD = "hd_head"
    const val ID_TITLE = "hd_title"
    const val ID_MAIN = "hd_main"
    const val ID_FOOT = "hd_foot"
    val IDS = listOf(ID_HEAD, ID_TITLE, ID_MAIN, ID_FOOT)

    /** Text sizes in sp; Rokid suggests at least 16 on the lens, so only the header and footer go below it. */
    const val HEAD_SP = 15
    const val TITLE_SP = 22
    const val MAIN_SP = 18
    const val BIG_SP = 52
    const val FOOT_SP = 14

    private val gson = GsonBuilder().disableHtmlEscaping().create()

    /** Everything that differs from one card to the next: the four texts, the main block's size and whether it is urgent. */
    data class Screen(val head: String, val title: String, val main: String, val foot: String, val mainSp: Int, val urgent: Boolean) {
        fun text(id: String) = when (id) {
            ID_HEAD -> head
            ID_TITLE -> title
            ID_MAIN -> main
            else -> foot
        }
    }

    /** The line on top: a marker, the app and the time, such as `◆ ROOM · 14:02`, or `▲ ALERT` for an urgent alert. */
    fun head(c: HudCard, appLabel: String, time: String): String =
        (if (c.urgent) "▲ " else "◆ ") + listOf(appLabel.uppercase(), time).filter { it.isNotEmpty() }.joinToString(" · ")

    /** A text bar such as ■■■■■□□□□□ for [bar] between 0 and 1. */
    fun bar(bar: Float): String {
        val on = Math.round(bar.coerceIn(0f, 1f) * BAR_CELLS)
        return "■".repeat(on) + "□".repeat(BAR_CELLS - on)
    }

    /** One status row as a line of the main block. */
    fun row(label: String, value: String) = if (label.isEmpty()) value else "$label · $value"

    /**
     * What [card] puts on the lens under [head]. Empty texts become a space, so no line collapses or
     * jumps when the next card fills it again.
     */
    fun screen(card: HudCard, head: String): Screen {
        val main = when (card.card) {
            "status" -> card.rows.joinToString("\n") { (l, v) -> row(l, v) }
            "big" -> card.value
            else -> card.body
        }
        val foot = listOfNotNull(card.bar?.takeIf { card.card == "big" }?.let { bar(it) }, card.foot.takeIf { it.isNotEmpty() }).joinToString(" · ")
        return Screen(
            head = head.ifEmpty { " " },
            title = card.title.ifEmpty { " " },
            main = main.ifEmpty { " " },
            foot = foot.ifEmpty { " " },
            mainSp = if (card.card == "big") BIG_SP else MAIN_SP,
            urgent = card.urgent,
        )
    }

    /** The whole tree for a new session (`viewData`), showing [s]. */
    fun template(s: Screen): String = gson.toJson(
        mapOf(
            "type" to "LinearLayout",
            "props" to mapOf(
                "id" to ID_ROOT,
                "layout_width" to "match_parent",
                "layout_height" to "match_parent",
                "orientation" to "vertical",
                "gravity" to "center_vertical",
                "padding" to "22dp",
                "backgroundColor" to BLACK,
            ),
            "children" to listOf(
                text(ID_HEAD, s.head, HEAD_SP, headColor(s), bold = s.urgent, bottom = "6dp"),
                rule("hd_rule1", bottom = "10dp"),
                text(ID_TITLE, s.title, TITLE_SP, BRIGHT, bold = true, bottom = "8dp"),
                text(ID_MAIN, s.main, s.mainSp, BRIGHT, bottom = "10dp"),
                rule("hd_rule2", bottom = "6dp"),
                text(ID_FOOT, s.foot, FOOT_SP, DIM),
            ),
        ),
    )

    /**
     * The update (`[{action, id, props}]`) that turns [before] into [after]: only the texts that changed,
     * the main block's size when it changed, and the header's colour when the card became urgent or
     * stopped being so. `[]` when nothing changed; every line when there is nothing before.
     */
    fun update(before: Screen?, after: Screen): String {
        val out = mutableListOf<Map<String, Any>>()
        for (id in IDS) {
            val props = linkedMapOf<String, Any>()
            if (before == null || before.text(id) != after.text(id)) props["text"] = after.text(id)
            if (id == ID_MAIN && (before == null || before.mainSp != after.mainSp)) props["textSize"] = sp(after.mainSp)
            if (id == ID_HEAD && (before == null || before.urgent != after.urgent)) {
                props["textColor"] = headColor(after)
                props["textStyle"] = if (after.urgent) "bold" else "normal"
            }
            if (props.isNotEmpty()) out += mapOf("action" to "update", "id" to id, "props" to props)
        }
        return gson.toJson(out)
    }

    private fun headColor(s: Screen) = if (s.urgent) BRIGHT else DIM

    private fun sp(n: Int) = "${n}sp"

    private fun rule(id: String, bottom: String) = mapOf(
        "type" to "LinearLayout",
        "props" to mapOf("id" to id, "layout_width" to "match_parent", "layout_height" to "1dp", "marginBottom" to bottom, "backgroundColor" to FAINT),
    )

    private fun text(id: String, value: String, size: Int, color: String, bold: Boolean = false, bottom: String = "0dp"): Map<String, Any> =
        mapOf(
            "type" to "TextView",
            "props" to linkedMapOf<String, Any>(
                "id" to id,
                "layout_width" to "match_parent",
                "layout_height" to "wrap_content",
                "text" to value,
                "textSize" to sp(size),
                "textColor" to color,
                "textStyle" to if (bold) "bold" else "normal",
                "marginBottom" to bottom,
            ),
        )
}
