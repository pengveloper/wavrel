package com.wavrel.relay

import android.animation.ValueAnimator
import android.content.Context
import android.graphics.Canvas
import android.graphics.Paint
import android.graphics.RectF
import android.graphics.Typeface
import android.os.SystemClock
import android.text.Layout
import android.text.StaticLayout
import android.text.TextPaint
import android.text.TextUtils
import android.util.AttributeSet
import android.view.View
import kotlin.math.min

/**
 * What the glasses show right now, drawn from the same [HudLayout.Screen] the lens gets: green on
 * black in the 480 × 380 proportions of Rokid's display, with the top line, a rule, the title, the
 * main block (status rows as "label · value" lines, or a big value) and, under a rule, the footer. A card with a time limit gets a thin bar along the bottom that runs down
 * (the preview's own hint; the lens does not show it). When nothing is showing it says what the
 * relay is waiting for.
 */
class LensView(context: Context, attrs: AttributeSet?) : View(context, attrs) {
    private val density = resources.displayMetrics.density
    private val bright = context.getColor(R.color.phosphor)
    private val dim = context.getColor(R.color.phosphor_dim)
    private val faint = context.getColor(R.color.phosphor_faint)

    private val frame = Paint(Paint.ANTI_ALIAS_FLAG).apply { color = context.getColor(R.color.lens) }
    private val edge = Paint(Paint.ANTI_ALIAS_FLAG).apply {
        style = Paint.Style.STROKE
        strokeWidth = density
        color = context.getColor(R.color.edge)
    }
    private val bar = Paint(Paint.ANTI_ALIAS_FLAG).apply { color = bright }
    private val track = Paint(Paint.ANTI_ALIAS_FLAG).apply { color = faint }
    private val rule = Paint().apply { color = faint }
    private val text = TextPaint(Paint.ANTI_ALIAS_FLAG)
    private val rect = RectF()

    private var lens: Relay.Lens? = null
    private var startedAt = 0L // uptime millis
    private var idleTitle = ""
    private var idleBody = ""

    fun showCard(l: Relay.Lens) {
        if (lens?.card != l.card || lens?.head != l.head) {
            startedAt = SystemClock.uptimeMillis() - (System.currentTimeMillis() - l.since).coerceAtLeast(0)
        }
        lens = l
        val c = l.card
        contentDescription = (listOf(l.head, c.title, c.value, c.body) + c.rows.map { "${it.first} ${it.second}" } + c.foot)
            .filter { it.isNotEmpty() }.joinToString(". ")
        invalidate()
    }

    fun showIdle(title: String, body: String) {
        lens = null
        idleTitle = title
        idleBody = body
        contentDescription = "$title. $body"
        invalidate()
    }

    override fun onMeasure(widthMeasureSpec: Int, heightMeasureSpec: Int) {
        val w = MeasureSpec.getSize(widthMeasureSpec)
        val h = min((w * 380f / 480f).toInt(), (320 * density).toInt())
        setMeasuredDimension(w, resolveSize(h, heightMeasureSpec))
    }

    override fun onDraw(canvas: Canvas) {
        val w = width.toFloat()
        val h = height.toFloat()
        val r = 26 * density
        rect.set(0f, 0f, w, h)
        canvas.drawRoundRect(rect, r, r, frame)
        rect.inset(density / 2, density / 2)
        canvas.drawRoundRect(rect, r, r, edge)

        val pad = w * 0.06f
        val inner = (w - pad * 2).toInt().coerceAtLeast(1)
        val l = lens
        val now = SystemClock.uptimeMillis()
        val left = if (l == null || l.ttlMs <= 0) 1f else 1f - ((now - startedAt).toFloat() / l.ttlMs)

        if (l == null || left <= 0f) {
            var y = h / 2 - w * 0.06f
            y += block(canvas, idleTitle, pad, y, inner, w * 0.058f, dim, true, 2)
            block(canvas, idleBody, pad, y + w * 0.02f, inner, w * 0.04f, faint, false, 3)
            return
        }

        // The same five lines the glasses get (HudLayout.screen), at HudLayout's sizes on a 480 px wide lens.
        val s = HudLayout.screen(l.card, l.head)
        val u = w / 480f
        val head = make(s.head, inner, HudLayout.HEAD_SP * u, if (s.urgent) bright else dim, s.urgent, 1)
        val title = make(s.title, inner, HudLayout.TITLE_SP * u, bright, true, 2)
        val big = s.mainSp == HudLayout.BIG_SP
        val main = make(s.main, inner, s.mainSp * u, bright, big, if (big) 1 else HudCard.BODY_LINES, center = big)
        val foot = make(s.foot, inner, HudLayout.FOOT_SP * u, dim, false, 1)
        val gaps = floatArrayOf(6 * u, 10 * u, 8 * u, 10 * u, 6 * u) // under head, rule, title, main, rule
        val total = head.height + title.height + main.height + foot.height + 2 * u + gaps.sum()
        // Centred, as `gravity: center_vertical` does on the lens.
        var y = ((h - total) / 2).coerceAtLeast(pad * 0.6f)
        fun put(sl: StaticLayout, gap: Float) { canvas.save(); canvas.translate(pad, y); sl.draw(canvas); canvas.restore(); y += sl.height + gap }
        fun line(gap: Float) { canvas.drawRect(pad, y, w - pad, y + u.coerceAtLeast(1f), rule); y += u + gap }
        put(head, gaps[0])
        line(gaps[1])
        put(title, gaps[2])
        put(main, gaps[3])
        line(gaps[4])
        put(foot, 0f)

        if (l.ttlMs > 0) {
            val by = h - pad * 0.45f
            val bh = 2 * density
            canvas.drawRoundRect(pad, by, w - pad, by + bh, bh, bh, track)
            canvas.drawRoundRect(pad, by, pad + (w - pad * 2) * left.coerceIn(0f, 1f), by + bh, bh, bh, bar)
            if (ValueAnimator.areAnimatorsEnabled()) postInvalidateOnAnimation()
            else postInvalidateDelayed((startedAt + l.ttlMs - now).coerceAtLeast(16))
        }
    }

    private fun make(s: String, width: Int, size: Float, color: Int, bold: Boolean, maxLines: Int, center: Boolean = false): StaticLayout {
        text.textSize = size
        text.color = color
        text.typeface = if (bold) Typeface.DEFAULT_BOLD else Typeface.DEFAULT
        return StaticLayout.Builder.obtain(s, 0, s.length, text, width)
            .setAlignment(if (center) Layout.Alignment.ALIGN_CENTER else Layout.Alignment.ALIGN_NORMAL)
            .setMaxLines(maxLines)
            .setEllipsize(TextUtils.TruncateAt.END)
            .setIncludePad(false)
            .build()
    }

    private fun block(c: Canvas, s: String, x: Float, y: Float, width: Int, size: Float, color: Int, bold: Boolean, maxLines: Int): Float {
        if (s.isEmpty()) return 0f
        val sl = make(s, width, size, color, bold, maxLines)
        c.save()
        c.translate(x, y)
        sl.draw(c)
        c.restore()
        return sl.height.toFloat()
    }
}
