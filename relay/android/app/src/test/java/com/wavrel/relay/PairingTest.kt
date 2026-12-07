package com.wavrel.relay

import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertNull
import org.junit.Test

/** T-REL-017: pairing links from the PC's QR code. */
class PairingTest {
    private val pw = "Ab3!x_y-z+w=q.9"
    private val enc = "Ab3!x_y-z%2Bw%3Dq.9" // as the desktop app's encodeURIComponent writes it

    @Test fun `T-REL-017 both link forms give the same offer`() {
        val web = Pairing.parse("https://wavrel.com/pair/#v=1&h=192.168.0.12,10.8.0.2&p=1883&k=$enc")!!
        assertEquals(listOf("192.168.0.12", "10.8.0.2"), web.hosts)
        assertEquals(1883, web.port)
        assertEquals(pw, web.password)
        assertEquals(web, Pairing.parse("wavrel://pair?v=1&h=192.168.0.12,10.8.0.2&p=1883&k=$enc"))
        assertEquals(web, Pairing.parse("https://www.wavrel.com/pair?v=1&h=192.168.0.12,10.8.0.2&p=1883&k=$enc"))
        // The password never shows up in logs through toString.
        assertFalse(web.toString().contains(pw))
    }

    @Test fun `T-REL-017 anything else is refused`() {
        for (bad in listOf(
            null, "", "https://example.com/pair/#v=1&h=192.168.0.2&k=x", "https://wavrel.com/demo/#v=1&h=192.168.0.2&k=x",
            "wavrel://pair?v=2&h=192.168.0.2&k=x", "wavrel://pair?v=1&k=x", "wavrel://pair?v=1&h=192.168.0.2",
            "wavrel://pair?v=1&h=192.168.0.2&p=70000&k=x", "wavrel://pair?v=1&h=a%20b&k=x",
            "wavrel://pair?v=1&h=192.168.0.2&k=" + "x".repeat(Pairing.PASSWORD_MAX + 1), "http://wavrel.com/pair/#v=1&h=192.168.0.2&k=x",
        )) assertNull(bad, Pairing.parse(bad))
    }

    @Test fun `T-REL-017 the address on the phone's own Wi-Fi is picked`() {
        val o = Pairing.parse("wavrel://pair?v=1&h=10.8.0.2,192.168.0.12&p=46271&k=x")!!
        assertEquals("192.168.0.12:46271", Pairing.pick(o, listOf("192.168.0.31")))
        assertEquals("10.8.0.2:46271", Pairing.pick(o, emptyList()))
        assertEquals("192.168.0.12", Pairing.pick(o.copy(port = 1883), listOf("fe80::1", "192.168.0.31")))
    }
}
