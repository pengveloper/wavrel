package com.wavrel.relay

import com.google.gson.Gson
import com.google.gson.JsonObject

/**
 * What the phone sends to the PC for two lens apps (docs/NOTIFY.md):
 * - `lab/in/caption`: a line the phone's speech recognition heard, partial while the person is
 *   still speaking and final when the sentence ends. The PC's Captions app shows it on the lens
 *   and can translate final lines with a local model.
 * - `lab/in/look`: a question and one picture from the glasses camera, a JPEG small enough for
 *   the hub's 64 KB message limit. The PC's Look and ask app sends it to a picture-reading model.
 * Both go only to the PC hub on the local network.
 */
object Hear {
    const val CAPTION = "lab/in/caption"
    const val LOOK = "lab/in/look"
    const val TEXT_MAX = 200
    const val QUESTION_MAX = 120
    /** Base64 characters of the picture: leaves room for the rest of the message under the hub's 64 KB limit. */
    const val IMAGE_MAX = 60_000

    private fun lang(l: String) = if (l == "ko") "ko" else "en"

    fun caption(id: String, text: String, final: Boolean, lang: String): String? {
        val t = Alert.clean(text, TEXT_MAX)
        if (t.isEmpty()) return null
        return Gson().toJson(JsonObject().apply {
            addProperty("v", 1)
            addProperty("id", Alert.clean(id, 40))
            addProperty("text", t)
            addProperty("final", final)
            addProperty("lang", lang(lang))
            addProperty("from", "relay")
        })
    }

    /** Null when the picture is not a JPEG in base64 or is too large; the caller shrinks it and tries again. */
    fun look(id: String, question: String, imageBase64: String, lang: String): String? {
        if (imageBase64.length > IMAGE_MAX || !imageBase64.startsWith("/9j/") || !BASE64.matches(imageBase64)) return null
        return Gson().toJson(JsonObject().apply {
            addProperty("v", 1)
            addProperty("id", Alert.clean(id, 40))
            addProperty("text", Alert.clean(question, QUESTION_MAX))
            addProperty("lang", lang(lang))
            addProperty("image", imageBase64)
            addProperty("from", "relay")
        })
    }

    private val BASE64 = Regex("^[A-Za-z0-9+/]+={0,2}$")
}
