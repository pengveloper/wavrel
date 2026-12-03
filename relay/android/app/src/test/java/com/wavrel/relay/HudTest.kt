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

    @Test fun `T-REL-007 lays out each card for the lens and updates it in place`() {
        val room = card("""{"v":1,"id":"h1","app":"room","card":"status","title":"집 상황","rows":[["거실","움직임"],["현관","조용 \"<1>\""]],"foot":"노드 3/3"}""")!!
        val head = HudLayout.head(room, "room", "14:02")
        assertEquals("◆ ROOM · 14:02", head)
        val open = JsonParser.parseString(HudLayout.open(room, head)).asJsonObject
        assertEquals("LinearLayout", open["type"].asString)
        assertEquals(HudLayout.BLACK, open["props"].asJsonObject["backgroundColor"].asString)
        val texts = mutableMapOf<String, JsonObject>()
        fun walk(o: JsonObject) {
            val p = o["props"].asJsonObject
            if (o["type"].asString == "TextView") texts[p["id"].asString] = p
            o["children"]?.asJsonArray?.forEach { walk(it.asJsonObject) }
        }
        walk(open)
        assertEquals(listOf("hd_head", "hd_title", "hd_r0_l", "hd_r0_v", "hd_r1_l", "hd_r1_v", "hd_foot"), texts.keys.toList())
        assertEquals("조용 \"<1>\"", texts.getValue("hd_r1_v")["text"].asString)
        assertTrue(texts.values.all { it["textColor"].asString in setOf(HudLayout.BRIGHT, HudLayout.DIM) })
        assertFalse(HudLayout.open(room, head).contains("\\u003c")) // readable JSON, no HTML escaping
        // Only properties from Rokid's own examples.
        val allowed = setOf("id", "layout_width", "layout_height", "orientation", "gravity", "paddingStart", "paddingEnd", "paddingTop", "paddingBottom",
            "backgroundColor", "text", "textSize", "textColor", "textStyle", "marginTop", "marginBottom")
        fun props(o: JsonObject): List<String> = o["props"].asJsonObject.keySet().toList() + (o["children"]?.asJsonArray?.flatMap { props(it.asJsonObject) } ?: emptyList())
        assertTrue(props(open).toSet().minus(allowed).toString(), props(open).all { it in allowed })

        // Same shape: only the texts that changed. Another shape: null, so the screen is opened again.
        val later = room.copy(rows = listOf("거실" to "조용", "현관" to "조용 \"<1>\""))
        val upd = JsonParser.parseString(HudLayout.update(room, head, later, "◆ ROOM · 14:03")!!).asJsonArray.map { it.asJsonObject }
        assertEquals(listOf("hd_head", "hd_r0_v"), upd.map { it["id"].asString })
        assertTrue(upd.all { it["action"].asString == "update" })
        assertEquals("조용", upd[1]["props"].asJsonObject["text"].asString)
        assertEquals("[]", HudLayout.update(room, head, room, head))
        assertNull(HudLayout.update(room, head, room.copy(rows = room.rows.take(1)), head))

        val timer = card("""{"v":1,"id":"h2","app":"focus","card":"big","title":"집중","value":"12:30","bar":0.5}""")!!
        assertEquals("■".repeat(10) + "□".repeat(10), HudLayout.texts(timer, "h")[HudLayout.ID_BAR])
        assertNull(HudLayout.update(timer, "h", room, "h"))

        val alert = HudCard.fromAlert(Alert("a1", 0, "motion", Alert.LEVEL_ALERT, "거실 CSI: 움직임", "점수 1.16", 8, "built_in_simulator"), "시뮬레이션", "14:02")
        assertEquals("▲ 주의 · 14:02", HudLayout.head(alert, "주의", "14:02"))
        assertEquals("시뮬레이션 · 14:02", alert.foot)
        assertEquals("점수 1.16", HudLayout.texts(alert, "h")[HudLayout.ID_BODY])
    }
}
