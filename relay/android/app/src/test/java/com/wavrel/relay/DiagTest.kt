package com.wavrel.relay

import com.google.gson.JsonParser
import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertNull
import org.junit.Assert.assertTrue
import org.junit.Test

/** T-REL-015..016: the diagnostics text, the glasses status sent to the PC, and the first-connection checklist. */
class DiagTest {
    @Test fun `T-REL-015 diagnostics keep SDK names but never addresses or tokens`() {
        Diag.clear()
        Diag.log("event", "onCXRLConnected(true) parseAuthorizationResult openCustomView", now = 0)
        Diag.log("hub", "peer 192.168.0.23 mac a4:cf:12:9b:00:7e v6 fe80:0:0:0:1c2b:3dff:fe4e:5f6a", now = 0)
        Diag.log("approve", "token eyJhbGciOi1JIUzI1NiJ9xYz0123456789abcdef received", now = 0)
        Diag.log("ctl", "line\nbreak\u0007", now = 0)
        val l = Diag.lines()
        assertTrue(l[0].contains("parseAuthorizationResult") && l[0].contains("openCustomView"))
        assertFalse(l[1].contains("192.168") || l[1].contains("a4:cf") || l[1].contains("fe80"))
        assertTrue(l[1].contains("[ip]") && l[1].contains("[mac]"))
        assertFalse(l[2].contains("0123456789"))
        assertTrue(l[2].contains("[hidden]"))
        assertFalse(l[3].contains("\n"))
        // Only the newest lines are kept.
        repeat(Diag.MAX + 5) { Diag.log("n", "line $it", now = 0) }
        assertEquals(Diag.MAX, Diag.lines().size)
        assertTrue(Diag.lines().last().endsWith("line ${Diag.MAX + 4}"))
        val r = Diag.report(listOf("relay" to "0.10.1", "rokid app" to "Hi Rokid 1.2.3"))
        assertTrue(r.startsWith("Wavrel Relay diagnostics\nrelay: 0.10.1\nrokid app: Hi Rokid 1.2.3\n--- events"))
        Diag.clear()
        assertTrue(Diag.report(emptyList()).endsWith("(none yet)"))
    }

    @Test fun `T-REL-015 SDK values are described without their content`() {
        assertEquals("true", Sdk.describe(true))
        assertEquals("null", Sdk.describe(null))
        assertEquals("\"ok\"", Sdk.describe("ok"))
        assertEquals("text[40]", Sdk.describe("x".repeat(40)))
        assertEquals("bytes[3]", Sdk.describe(byteArrayOf(1, 2, 3)))
    }

    @Test fun `T-REL-016 glasses status goes out in the documented form`() {
        val j = JsonParser.parseString(GlassStatus.build("on", "com.rokid.sprite.global.aiapp", 82, true, "hm3x9a0", true, true, 1000)).asJsonObject
        assertEquals(1, j["v"].asInt)
        assertEquals("on", j["state"].asString)
        assertEquals("hi-rokid", j["app"].asString)
        assertEquals(82, j["battery"].asInt)
        assertTrue(j["wearing"].asBoolean)
        assertEquals("hm3x9a0", j["shown"].asString)
        assertTrue(j["ok"].asBoolean)
        assertTrue(j["hud"].asBoolean)
        assertEquals("relay", j["from"].asString)
        // Unknown apps, impossible battery values and odd ids are left out rather than sent.
        val k = JsonParser.parseString(GlassStatus.build("connecting", "com.example", 140, null, "bad id!", true, false, 1)).asJsonObject
        assertNull(k["app"]); assertNull(k["battery"]); assertNull(k["wearing"]); assertNull(k["shown"]); assertNull(k["ok"])
        assertEquals("unknown", JsonParser.parseString(GlassStatus.build("ON!", null, null, null, null, null, false, 1)).asJsonObject["state"].asString)
        assertEquals("rokid-ai", GlassStatus.app("com.rokid.sprite.aiapp"))
    }

    @Test fun `T-REL-016 the checklist ticks steps in order and names the next one`() {
        val none = GlassSteps.Facts(app = false, approved = false, connected = false, lens = false, hub = false, card = false)
        assertEquals(GlassSteps.Step.APP, GlassSteps.next(none))
        // An approval without the app does not count, and the hub steps stand on their own.
        val odd = none.copy(approved = true, connected = true, hub = true, card = true)
        assertEquals(listOf(false, false, false, false, true, true), GlassSteps.done(odd).map { it.second })
        assertEquals(GlassSteps.Step.APPROVE, GlassSteps.next(none.copy(app = true)))
        assertEquals(GlassSteps.Step.CONNECT, GlassSteps.next(none.copy(app = true, approved = true)))
        assertEquals(GlassSteps.Step.LENS, GlassSteps.next(none.copy(app = true, approved = true, connected = true)))
        assertEquals(GlassSteps.Step.HUB, GlassSteps.next(none.copy(app = true, approved = true, connected = true, lens = true)))
        assertEquals(GlassSteps.Step.CARD, GlassSteps.next(none.copy(app = true, approved = true, connected = true, lens = true, hub = true)))
        assertNull(GlassSteps.next(GlassSteps.Facts(true, true, true, true, true, true)))
    }
}
