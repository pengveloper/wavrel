package com.wavrel.relay

import com.google.gson.JsonParser
import org.junit.Assert.assertEquals
import org.junit.Assert.assertNull
import org.junit.Test

/** T-REL-014: what the phone sends for captions and for a picture from the glasses (docs/NOTIFY.md). */
class HearTest {
    @Test fun `T-REL-014 captions and pictures go out in the documented form, within the hub's limit`() {
        val c = JsonParser.parseString(Hear.caption("c1", "  안녕하세요\n반갑습니다 ", true, "ko")!!).asJsonObject
        assertEquals(1, c["v"].asInt)
        assertEquals("안녕하세요 반갑습니다", c["text"].asString)
        assertEquals(true, c["final"].asBoolean)
        assertEquals("ko", c["lang"].asString)
        assertEquals("en", JsonParser.parseString(Hear.caption("c2", "hi", false, "de")!!).asJsonObject["lang"].asString)
        assertNull(Hear.caption("c3", "   ", true, "ko"))
        assertEquals(Hear.TEXT_MAX, JsonParser.parseString(Hear.caption("c4", "가".repeat(500), true, "ko")!!).asJsonObject["text"].asString.length)

        val jpeg = "/9j/" + "A".repeat(1000)
        val l = JsonParser.parseString(Hear.look("l1", "앞에 뭐가 있어?", jpeg, "ko")!!).asJsonObject
        assertEquals(jpeg, l["image"].asString)
        assertEquals("앞에 뭐가 있어?", l["text"].asString)
        // Not a JPEG, not base64, or too large for the hub: refused, so the phone shrinks it first.
        assertNull(Hear.look("l2", "q", "iVBORw0KGgo" + "A".repeat(100), "ko"))
        assertNull(Hear.look("l3", "q", "/9j/<script>", "ko"))
        assertNull(Hear.look("l4", "q", "/9j/" + "A".repeat(Hear.IMAGE_MAX), "ko"))
        val biggest = Hear.look("l5", "가".repeat(200), "/9j/" + "A".repeat(Hear.IMAGE_MAX - 4), "ko")!!
        assertEquals(true, biggest.toByteArray(Charsets.UTF_8).size < 65_536)
    }
}
