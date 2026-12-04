package com.wavrel.relay

/** Small helpers for values that come back from Rokid's SDK. */
object Sdk {
    /**
     * A short, safe description of a value an SDK call returned or a callback passed, for the
     * diagnostics text: numbers, true/false and status names as they are, a short string in quotes,
     * and anything longer or any object only by its size or type, so a token never ends up there.
     */
    fun describe(v: Any?): String = when (v) {
        null -> "null"
        Unit -> "done"
        is Boolean, is Number -> v.toString()
        is Enum<*> -> v.name
        is String -> if (v.length <= 32) "\"$v\"" else "text[${v.length}]"
        is ByteArray -> "bytes[${v.size}]"
        else -> v.javaClass.simpleName.ifEmpty { "object" }
    }
}
