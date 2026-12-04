package com.wavrel.relay

import com.google.gson.JsonObject
import com.google.gson.JsonParser
import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertNull
import org.junit.Assert.assertTrue
import org.junit.Test

/** T-REL-007, T-REL-012: lens cards from the PC (docs/NOTIFY.md) and the screen sent to the glasses. */
class HudTest {
    private fun card(json: String) = HudCard.parse(json)

    @Test fun `T-REL-012 reads the documented cards and drops anything else`() {
        val room = card("""{"v":1,"id":"h1","app":"room","card":"status","label":"방상황판이라는아주긴이름이에요","title":"집 상황","rows":[["거실","움직임"],["현관","조용"],["LED","파랑 · 10초"]],"foot":"노드 3/3","source":"broker"}""")!!
        assertEquals("status", room.card)
        assertEquals(HudCard.NAME_MAX, room.label.length)
        assertEquals(listOf("거실" to "움직임", "현관" to "조용", "LED" to "파랑 · 10초"), room.rows)
        assertEquals(0, room.ttl)
        val timer = card("""{"v":1,"id":"h2","app":"focus","card":"big","title":"집중","value":"24:59","bar":1.7,"ttl":1500,"source":"broker"}""")!!
        assertEquals(1f, timer.bar)
        assertEquals(1500, timer.ttl)
        val prompter = card("""{"v":1,"id":"h3","app":"prompter","card":"text","title":"발표","body":"첫 줄\n\n둘째 줄\r\n셋째\n4\n5\n6\n7","source":"broker"}""")!!
        assertEquals("첫 줄\n\n둘째 줄\n셋째\n4\n5", prompter.body)
        assertEquals("clear", card("""{"v":1,"id":"h4","app":"room","card":"clear"}""")!!.card)
        // Unknown source is labelled, never shown as a measurement.
        assertEquals(Alert.SOURCE_UNKNOWN, card("""{"v":1,"id":"h5","app":"room","card":"status","title":"t","rows":[["a","b"]],"source":"made_up"}""")!!.source)

        listOf(
            """{"v":2,"id":"x","app":"room","card":"status","title":"t","rows":[["a","b"]]}""",
            """{"v":1,"id":"x","app":"Room!","card":"status","title":"t","rows":[["a","b"]]}""",
            """{"v":1,"id":"x","app":"room","card":"video","title":"t"}""",
            """{"v":1,"id":"x","app":"room","card":"status","title":"t","rows":[]}""",
            """{"v":1,"id":"x","app":"focus","card":"big","title":"t"}""",
            """{"v":1,"id":"x","app":"p","card":"text","title":"t","body":"   "}""",
            """{"v":1,"id":"","app":"p","card":"text","title":"t","body":"b"}""",
            """[1,2]""", "not json", "",
        ).forEach { assertNull(it, card(it)) }
        assertNull(card("""{"v":1,"id":"x","app":"p","card":"text","title":"t","body":"${"a".repeat(5000)}"}"""))
        // Limits: five rows, 24-character title, 22-character value.
        val many = card("""{"v":1,"id":"x","app":"room","card":"status","title":"${"가".repeat(40)}","rows":[${(1..9).joinToString(",") { "[\"r$it\",\"${"v".repeat(40)}\"]" }}]}""")!!
        assertEquals(HudCard.ROWS_MAX, many.rows.size)
        assertEquals(HudCard.TITLE_MAX, many.title.length)
        assertEquals(HudCard.VALUE_MAX, many.rows[0].second.length)
    }

    @Test fun `T-REL-007 every card uses one lens layout, and a new card changes only texts`() {
        val room = card("""{"v":1,"id":"h1","app":"room","card":"status","title":"집 상황","rows":[["거실","움직임"],["현관","조용 \"<1>\""]],"foot":"노드 3/3"}""")!!
        val head = HudLayout.head(room, "room", "14:02")
        assertEquals("◆ ROOM · 14:02", head)
        val s = HudLayout.screen(room, head)
        assertEquals("거실 · 움직임\n현관 · 조용 \"<1>\"", s.main)
        assertEquals(HudLayout.MAIN_SP, s.mainSp)
        val tree = JsonParser.parseString(HudLayout.template(s)).asJsonObject
        assertEquals("LinearLayout", tree["type"].asString)
        assertEquals(HudLayout.BLACK, tree["props"].asJsonObject["backgroundColor"].asString)
        val texts = mutableMapOf<String, JsonObject>()
        val ids = mutableListOf<String>()
        fun walk(o: JsonObject) {
            val p = o["props"].asJsonObject
            ids += p["id"].asString // CXR-L 1.1 wants an id on every node
            if (o["type"].asString == "TextView") texts[p["id"].asString] = p
            o["children"]?.asJsonArray?.forEach { walk(it.asJsonObject) }
        }
        walk(tree)
        assertEquals(HudLayout.IDS, texts.keys.toList())
        assertEquals(ids.size, ids.toSet().size)
        assertEquals("조용 \"<1>\"", texts.getValue(HudLayout.ID_MAIN)["text"].asString.substringAfter("현관 · "))
        assertTrue(texts.values.all { it["textColor"].asString in setOf(HudLayout.BRIGHT, HudLayout.DIM) })
        assertFalse(HudLayout.template(s).contains("\\u003c")) // readable JSON, no HTML escaping
        // Only the layout keys Rokid's CXR-L 1.1 documentation lists.
        val allowed = setOf("id", "layout_width", "layout_height", "orientation", "gravity", "padding", "paddingTop", "paddingBottom",
            "backgroundColor", "marginBottom", "marginStart", "text", "textSize", "textColor", "textStyle")
        fun props(o: JsonObject): List<String> = o["props"].asJsonObject.keySet().toList() + (o["children"]?.asJsonArray?.flatMap { props(it.asJsonObject) } ?: emptyList())
        assertTrue(props(tree).toSet().minus(allowed).toString(), props(tree).all { it in allowed })

        // With nothing before, every line is set; afterwards only what changed.
        val first = JsonParser.parseString(HudLayout.update(null, s)).asJsonArray
        assertEquals(HudLayout.IDS, first.map { it.asJsonObject["id"].asString })
        val later = room.copy(rows = listOf("거실" to "조용", "현관" to "조용 \"<1>\""))
        val upd = JsonParser.parseString(HudLayout.update(s, HudLayout.screen(later, "◆ ROOM · 14:03"))).asJsonArray.map { it.asJsonObject }
        assertEquals(listOf(HudLayout.ID_HEAD, HudLayout.ID_MAIN), upd.map { it["id"].asString })
        assertTrue(upd.all { it["action"].asString == "update" })
        assertEquals(setOf("text"), upd[1]["props"].asJsonObject.keySet())
        assertEquals("[]", HudLayout.update(s, s))

        // A big value: the main block grows and the bar leads the footer.
        val timer = card("""{"v":1,"id":"h2","app":"focus","card":"big","title":"집중","value":"12:30","bar":0.5,"foot":"12:55에 끝"}""")!!
        val t = HudLayout.screen(timer, "h")
        assertEquals("12:30", t.main)
        assertEquals(HudLayout.BIG_SP, t.mainSp)
        assertEquals("■".repeat(10) + "□".repeat(10) + " · 12:55에 끝", t.foot)
        val toTimer = JsonParser.parseString(HudLayout.update(s, t)).asJsonArray.map { it.asJsonObject }
        val mainProps = toTimer.first { it["id"].asString == HudLayout.ID_MAIN }["props"].asJsonObject
        assertEquals("${HudLayout.BIG_SP}sp", mainProps["textSize"].asString)

        // An alert: the header turns bright and bold, and back again after.
        val alert = HudCard.fromAlert(Alert("a1", 0, "motion", Alert.LEVEL_ALERT, "거실 CSI: 움직임", "점수 1.16", 8, "built_in_simulator"), "시뮬레이션", "14:02")
        assertEquals("▲ 주의 · 14:02", HudLayout.head(alert, "주의", "14:02"))
        assertEquals("시뮬레이션 · 14:02", alert.foot)
        val a = HudLayout.screen(alert, "▲ 주의 · 14:02")
        assertEquals("점수 1.16", a.main)
        val headProps = JsonParser.parseString(HudLayout.update(s, a)).asJsonArray.map { it.asJsonObject }.first { it["id"].asString == HudLayout.ID_HEAD }["props"].asJsonObject
        assertEquals(HudLayout.BRIGHT, headProps["textColor"].asString)
        assertEquals("bold", headProps["textStyle"].asString)
        // Empty texts become a space, so no line collapses on the lens.
        assertEquals(" ", HudLayout.screen(room.copy(foot = ""), head).foot)
    }
}
