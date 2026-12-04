package com.wavrel.relay

import java.time.Instant
import java.time.ZoneId
import java.time.format.DateTimeFormatter

/**
 * A short record of what the glasses link and the hub connection did, for the person to copy when
 * something does not work (Settings → Copy diagnostics). It never holds a secret: the approval
 * token, the hub password and the hub address are never passed in, and anything shaped like a MAC
 * address, an IP address or a long token is masked before a line is kept. Nothing leaves the phone
 * unless the person copies it.
 */
object Diag {
    const val MAX = 80
    const val LINE_MAX = 160
    private val kept = ArrayDeque<String>()
    private val clock = DateTimeFormatter.ofPattern("HH:mm:ss.SSS").withZone(ZoneId.systemDefault())

    @Synchronized
    fun log(tag: String, msg: String, now: Long = System.currentTimeMillis()) {
        kept.addLast(clock.format(Instant.ofEpochMilli(now)) + " " + tag + " " + redact(msg).take(LINE_MAX))
        while (kept.size > MAX) kept.removeFirst()
    }

    @Synchronized
    fun lines(): List<String> = kept.toList()

    @Synchronized
    fun clear() = kept.clear()

    private val MAC = Regex("(?i)\\b[0-9a-f]{2}(?:[:-][0-9a-f]{2}){5}\\b")
    private val IPV4 = Regex("\\b\\d{1,3}(?:\\.\\d{1,3}){3}\\b")
    private val IPV6 = Regex("(?i)\\b(?:[0-9a-f]{1,4}:){3,7}[0-9a-f]{1,4}\\b")
    private val LONG = Regex("[A-Za-z0-9+/_=-]{24,}")
    private val CONTROL = Regex("[\\u0000-\\u001f\\u007f]+")

    /** Masks MAC and IP addresses and long runs that contain a digit (tokens, serials); keeps SDK method names. */
    fun redact(s: String): String = s
        .replace(CONTROL, " ")
        .replace(MAC, "[mac]")
        .replace(IPV6, "[ip]")
        .replace(IPV4, "[ip]")
        .replace(LONG) { m -> if (m.value.any(Char::isDigit)) "[hidden]" else m.value }

    /** The text the person copies: facts the relay worked out, then the events, oldest first. */
    fun report(facts: List<Pair<String, String>>, events: List<String> = lines()): String = buildString {
        appendLine("Wavrel Relay diagnostics")
        for ((k, v) in facts) appendLine("$k: ${v.replace(CONTROL, " ").take(LINE_MAX)}")
        appendLine("--- events, oldest first ---")
        if (events.isEmpty()) appendLine("(none yet)")
        events.forEach { appendLine(it) }
    }.trimEnd()
}
