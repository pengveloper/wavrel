package com.wavrel.relay

import android.content.Context
import android.content.Intent
import android.os.Bundle
import android.os.Handler
import android.os.Looper
import android.speech.RecognitionListener
import android.speech.RecognizerIntent
import android.speech.SpeechRecognizer

/**
 * Captions from the phone's own speech recognition, one sentence after another for as long as it
 * is on. Partial results go out at most every 300 ms and each final sentence once, through
 * [onLine]. Recognition is restarted after each sentence or silence; the relay never records or
 * keeps audio. Runs on the main thread, while the relay's screen is open (Android only lets an app
 * use the microphone in the foreground unless it runs a microphone service).
 */
class Captions(private val app: Context, private val onLine: (text: String, final: Boolean) -> Unit, private val onStop: (String?) -> Unit) {
    private val main = Handler(Looper.getMainLooper())
    private var rec: SpeechRecognizer? = null
    private var lastPartial = 0L
    var on = false
        private set

    fun available() = SpeechRecognizer.isRecognitionAvailable(app)

    fun start(): Boolean {
        if (on) return true
        if (!available()) return false
        on = true
        listen()
        return true
    }

    fun stop(reason: String? = null) {
        if (!on) return
        on = false
        main.removeCallbacksAndMessages(null)
        rec?.let { try { it.cancel(); it.destroy() } catch (_: Exception) {} }
        rec = null
        onStop(reason)
    }

    private fun listen() {
        if (!on) return
        val r = rec ?: SpeechRecognizer.createSpeechRecognizer(app).also { it.setRecognitionListener(listener); rec = it }
        val intent = Intent(RecognizerIntent.ACTION_RECOGNIZE_SPEECH)
            .putExtra(RecognizerIntent.EXTRA_LANGUAGE_MODEL, RecognizerIntent.LANGUAGE_MODEL_FREE_FORM)
            .putExtra(RecognizerIntent.EXTRA_PARTIAL_RESULTS, true)
            .putExtra(RecognizerIntent.EXTRA_MAX_RESULTS, 1)
            .putExtra(RecognizerIntent.EXTRA_CALLING_PACKAGE, app.packageName)
        try { r.startListening(intent) } catch (e: Exception) { stop(e.javaClass.simpleName) }
    }

    private fun again(delayMs: Long) {
        if (on) main.postDelayed({ listen() }, delayMs)
    }

    private val listener = object : RecognitionListener {
        override fun onReadyForSpeech(params: Bundle?) {}
        override fun onBeginningOfSpeech() {}
        override fun onRmsChanged(rmsdB: Float) {}
        override fun onBufferReceived(buffer: ByteArray?) {}
        override fun onEndOfSpeech() {}
        override fun onEvent(eventType: Int, params: Bundle?) {}

        override fun onPartialResults(partialResults: Bundle?) {
            val t = first(partialResults) ?: return
            val now = System.currentTimeMillis()
            if (now - lastPartial < 300) return
            lastPartial = now
            onLine(t, false)
        }

        override fun onResults(results: Bundle?) {
            first(results)?.let { onLine(it, true) }
            again(80)
        }

        override fun onError(error: Int) {
            when (error) {
                // Silence or nothing understood: just listen again.
                SpeechRecognizer.ERROR_NO_MATCH, SpeechRecognizer.ERROR_SPEECH_TIMEOUT -> again(150)
                SpeechRecognizer.ERROR_RECOGNIZER_BUSY, SpeechRecognizer.ERROR_CLIENT -> again(600)
                SpeechRecognizer.ERROR_INSUFFICIENT_PERMISSIONS -> stop(app.getString(R.string.captions_no_mic))
                else -> again(1200)
            }
        }
    }

    private fun first(b: Bundle?) = b?.getStringArrayList(SpeechRecognizer.RESULTS_RECOGNITION)?.firstOrNull()?.takeIf { it.isNotBlank() }
}
