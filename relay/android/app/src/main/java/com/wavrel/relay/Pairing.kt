package com.wavrel.relay

import java.net.URI
import java.net.URLDecoder

/**
 * A pairing link from the PC: the desktop app's hub panel shows it as a QR code, and the phone's
 * camera opens it. Two forms reach the relay:
 *
 * - `https://wavrel.com/pair/#v=1&h=192.168.0.12,10.0.0.5&p=1883&k=…` straight from the camera
 *   (an Android App Link; the values are after `#`, so they never reach the website), and
 * - `wavrel://pair?v=1&h=…&p=…&k=…` from the button on that page when the link opened in a browser.
 *
 * `h` lists up to three addresses of the PC, `p` is the hub port and `k` the hub password. The relay
 * asks before it uses them (MainActivity). Pure, for tests.
 */
object Pairing {
    data class Offer(val hosts: List<String>, val port: Int, val password: String) {
        override fun toString() = "Offer(hosts=$hosts, port=$port, password=hidden)"
    }

    private val HOSTS = setOf("wavrel.com", "www.wavrel.com")
    private val HOST = Regex("^[A-Za-z0-9.\\-]{1,253}$") // IPv4 or a host name; the PC sends IPv4
    const val PASSWORD_MAX = 128

    /** The offer in [link], or null when it is not a Wavrel pairing link or a value is missing or odd. */
    fun parse(link: String?): Offer? {
        if (link.isNullOrBlank() || link.length > 2048) return null
        val u = try { URI(link.trim()) } catch (e: Exception) { return null }
        val raw = when {
            u.scheme == "wavrel" && u.host == "pair" -> u.rawQuery
            u.scheme == "https" && u.host in HOSTS && (u.rawPath ?: "").startsWith("/pair") -> u.rawFragment ?: u.rawQuery
            else -> null
        } ?: return null
        val values = raw.split('&').mapNotNull { kv ->
            val i = kv.indexOf('=')
            if (i <= 0) null else kv.substring(0, i) to try { URLDecoder.decode(kv.substring(i + 1), "UTF-8") } catch (e: Exception) { return null }
        }.toMap()
        if (values["v"] != "1") return null
        val hosts = values["h"].orEmpty().split(',').map { it.trim() }.filter { it.isNotEmpty() && HOST.matches(it) }.distinct().take(3)
        val port = values["p"]?.toIntOrNull() ?: HubAddress.DEFAULT_PORT
        val password = values["k"].orEmpty()
        if (hosts.isEmpty() || port !in 1..65535 || password.isEmpty() || password.length > PASSWORD_MAX) return null
        return Offer(hosts, port, password)
    }

    /**
     * The address to use: the first one on the same /24 as one of the phone's own IPv4 addresses
     * (the PC on the home Wi-Fi rather than, say, a VPN or a virtual adapter), else the first.
     */
    fun pick(offer: Offer, phone: List<String>): String {
        val nets = phone.mapNotNull { a -> a.split('.').takeIf { it.size == 4 }?.take(3)?.joinToString(".") }.toSet()
        val host = offer.hosts.firstOrNull { h -> h.split('.').takeIf { it.size == 4 }?.take(3)?.joinToString(".") in nets } ?: offer.hosts.first()
        return HubAddress(host, offer.port).toString()
    }
}
