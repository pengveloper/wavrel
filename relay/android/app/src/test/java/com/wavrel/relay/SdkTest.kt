package com.wavrel.relay

import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertNull
import org.junit.Assert.assertTrue
import org.junit.Test

/** T-REL-008, T-REL-013: reaching Rokid's CXR-L SDK by name, against stand-ins shaped like its releases. */
class SdkTest {
    // Shaped like CxrDefs in CXR-L 1.0.3 and later.
    enum class SessionType { NONE, CUSTOMVIEW, CUSTOMAPP }
    class Session(val sessionType: SessionType, val customAppPackageName: String? = null)
    enum class GlassPermission { DEVICE_MANAGE, CUSTOM_VIEW }
    class AuthResult(val token: String)
    interface ConnectCbk { fun onCXRLConnected(connected: Boolean) }

    class Link {
        var opened: String? = null
        fun openCustomView(data: String): Boolean { opened = data; return true }
        fun customViewUpdate(data: String): Boolean = data.isNotEmpty()
        fun connect(token: String): Boolean = token == "ok"
        fun setGlassBrightness(level: Int): Boolean = level in 0..15
    }

    @Test fun `T-REL-008 finds calls by any of their names and argument types`() {
        val link = Link()
        val open = Sdk.method(Link::class.java, listOf("openCustomView", "customViewOpen"), listOf("{}"))!!
        assertTrue(Sdk.ok(open.invoke(link, "{}")))
        assertEquals("{}", link.opened)
        assertEquals("customViewUpdate", Sdk.method(Link::class.java, listOf("updateCustomView", "customViewUpdate"), listOf("[]"))!!.name)
        assertEquals("setGlassBrightness", Sdk.method(Link::class.java, listOf("setGlassBrightness"), listOf(8))!!.name)
        assertNull("an Int does not go where a String is wanted", Sdk.method(Link::class.java, listOf("connect"), listOf(3)))
        assertNull(Sdk.method(Link::class.java, listOf("closeCustomView", "customViewClose"), emptyList()))
        assertFalse(Sdk.ok(false))
        assertTrue(Sdk.ok(null))
        assertTrue(Sdk.ok(Status.REQUEST_SUCCEED))
        assertFalse(Sdk.ok(Status.REQUEST_FAILED))
    }

    enum class Status { REQUEST_SUCCEED, REQUEST_FAILED }

    @Test fun `T-REL-013 builds a session, asks for every permission and reads the token`() {
        val type = Sdk.enumConst(SessionType::class.java, "CUSTOMVIEW")!!
        val (ctor, args) = Sdk.session(Session::class.java.constructors, type)!!
        val session = ctor.newInstance(*args) as Session
        assertEquals(SessionType.CUSTOMVIEW, session.sessionType)
        assertNull(session.customAppPackageName)
        assertNull(Sdk.enumConst(SessionType::class.java, "VIDEO"))

        @Suppress("UNCHECKED_CAST")
        val perms = Sdk.permissions(Array<GlassPermission>::class.java) as Array<GlassPermission>
        assertEquals(GlassPermission.values().toList(), perms.toList())
        assertNull(Sdk.permissions(String::class.java))

        assertEquals("tok", Sdk.token(AuthResult("tok")))
        assertEquals("tok", Sdk.token("tok"))
        assertNull(Sdk.token(AuthResult("  ")))
        assertNull(Sdk.token(null))

        var heard: Boolean? = null
        val cb = Sdk.proxy(ConnectCbk::class.java) { name, a -> if (name == "onCXRLConnected") heard = a[0] as Boolean } as ConnectCbk
        cb.onCXRLConnected(true)
        assertEquals(true, heard)
        assertTrue(cb == cb)
        assertTrue(cb.toString().contains("ConnectCbk"))
        assertEquals(false, Sdk.defaultFor(java.lang.Boolean.TYPE))
        assertEquals(0, Sdk.defaultFor(Integer.TYPE))
    }
}
