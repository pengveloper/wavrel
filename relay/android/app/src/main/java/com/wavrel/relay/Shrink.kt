package com.wavrel.relay

import android.graphics.Bitmap
import android.graphics.BitmapFactory
import android.util.Base64
import java.io.ByteArrayOutputStream

/**
 * Makes a glasses photo small enough to cross the hub (base64 under [Hear.IMAGE_MAX] characters):
 * the long side down to 640, then 480 pixels, and JPEG quality down from 70 until it fits.
 * Picture-reading models work at about this size anyway. Null when it cannot be decoded or made small enough.
 */
object Shrink {
    fun jpegBase64(bytes: ByteArray): String? {
        for (side in intArrayOf(640, 480, 360)) {
            val bmp = decode(bytes, side) ?: return null
            try {
                for (q in intArrayOf(70, 55, 40)) {
                    val out = ByteArrayOutputStream()
                    bmp.compress(Bitmap.CompressFormat.JPEG, q, out)
                    val b64 = Base64.encodeToString(out.toByteArray(), Base64.NO_WRAP)
                    if (b64.length <= Hear.IMAGE_MAX) return b64
                }
            } finally {
                bmp.recycle()
            }
        }
        return null
    }

    private fun decode(bytes: ByteArray, side: Int): Bitmap? {
        val bounds = BitmapFactory.Options().apply { inJustDecodeBounds = true }
        BitmapFactory.decodeByteArray(bytes, 0, bytes.size, bounds)
        val longSide = maxOf(bounds.outWidth, bounds.outHeight)
        if (longSide <= 0) return null
        var sample = 1
        while (longSide / (sample * 2) >= side) sample *= 2
        val raw = BitmapFactory.decodeByteArray(bytes, 0, bytes.size, BitmapFactory.Options().apply { inSampleSize = sample }) ?: return null
        val scale = side.toFloat() / maxOf(raw.width, raw.height)
        if (scale >= 1f) return raw
        val scaled = Bitmap.createScaledBitmap(raw, (raw.width * scale).toInt().coerceAtLeast(1), (raw.height * scale).toInt().coerceAtLeast(1), true)
        if (scaled !== raw) raw.recycle()
        return scaled
    }
}
