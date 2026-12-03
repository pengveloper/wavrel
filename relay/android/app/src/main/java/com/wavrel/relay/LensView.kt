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
 * What the glasses show right now, drawn the way [HudLayout] lays it out on the lens: green on
 * black in the 480 × 380 proportions of Rokid's display, with the top line, a rule, the card, a
 * rule and the footer. A card with a time limit gets a thin bar along the bottom that runs down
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

    /** One line of the drawing: text, size as a share of the width, colour, bold, maximum lines, gap after it. */
    private data class Part(val s: String, val size: Float, val color: Int, val bold: Boolean, val lines: Int, val gap: Float, val center: Boolean = false)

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

        // Sizes follow HudLayout (13 / 20 or 24 / 16–18 / 60 / 12 sp on a 480 px wide lens).
        val c = l.card
        val u = w / 480f
        val top = listOf(
            Part(l.head, 13 * u, if (c.urgent) bright else dim, c.urgent, 1, 0f),
            Part("—", 0f, faint, false, 1, 0f),
            Part(c.title, (if (c.card == "alert") 24 else 20) * u, bright, true, 2, 8 * u),
        )
        val body = when (c.card) {
            "status" -> emptyList()
            "big" -> listOfNotNull(Part(c.value, 60 * u, bright, true, 1, 6 * u, center = true), c.bar?.let { Part(HudLayout.bar(it), 14 * u, dim, false, 1, 4 * u, center = true) })
            else -> listOf(Part(c.body, (if (c.card == "alert") 17 else 18) * u, bright, false, HudCard.BODY_LINES, 4 * u))
        }
        val foot = listOf(Part("—", 0f, faint, false, 1, 0f), Part(c.foot, 12 * u, dim, false, 1, 0f))

        // Measure everything first so the card sits in the middle, as `gravity: center_vertical` does on the lens.
        val ruleGap = listOf(6 * u, 10 * u, 8 * u, 6 * u)
        val rowH = 17 * u * 1.3f + 4 * u
        val layouts = (top + body + foot).map { p -> if (p.size == 0f || p.s.isEmpty()) null else make(p.s, inner, p.size, p.color, p.bold, p.lines, p.center) }
        val heights = layouts.mapIndexed { i, sl -> if ((top + body + foot)[i].size == 0f) 1 * u else (sl?.height?.toFloat() ?: 0f) }
        var total = heights.sum() + (top + body + foot).sumOf { it.gap.toDouble() }.toFloat() + ruleGap.sum()
        if (c.card == "status") total += rowH * c.rows.size
        var y = ((h - total) / 2).coerceAtLeast(pad * 0.6f)
        var ruleNo = 0

        fun drawParts(parts: List<Part>, offset: Int) {
            parts.forEachIndexed { k, p ->
                val i = offset + k
                if (p.size == 0f) {
                    y += ruleGap[ruleNo]
                    canvas.drawRect(pad, y, w - pad, y + u.coerceAtLeast(1f), rule)
                    y += u + ruleGap[ruleNo + 1]
                    ruleNo += 2
                    return@forEachIndexed
                }
                layouts[i]?.let { sl ->
                    canvas.save(); canvas.translate(pad, y); sl.draw(canvas); canvas.restore()
                    y += sl.height
                }
                y += p.gap
            }
        }

        drawParts(top, 0)
        if (c.card == "status") {
            val labelW = (120 * u).toInt()
            for ((label, value) in c.rows) {
                val a = make(label, labelW, 16 * u, dim, false, 1, false)
                val b = make(value, (inner - labelW).coerceAtLeast(1), 17 * u, bright, true, 1, false)
                canvas.save(); canvas.translate(pad, y + (b.height - a.height) / 2f); a.draw(canvas); canvas.restore()
                canvas.save(); canvas.translate(pad + labelW, y); b.draw(canvas); canvas.restore()
                y += rowH
            }
        }
        drawParts(body, top.size)
        drawParts(foot, top.size + body.size)

        if (l.ttlMs > 0) {
            val by = h - pad * 0.45f
            val bh = 2 * density
            canvas.drawRoundRect(pad, by, w - pad, by + bh, bh, bh, track)
            canvas.drawRoundRect(pad, by, pad + (w - pad * 2) * left.coerceIn(0f, 1f), by + bh, bh, bh, bar)
            if (ValueAnimator.areAnimatorsEnabled()) postInvalidateOnAnimation()
            else postInvalidateDelayed((startedAt + l.ttlMs - now).coerceAtLeast(16))
        }
    }

    private fun make(s: String, width: Int, size: Float, color: Int, bold: Boolean, maxLines: Int, center: Boolean): StaticLayout {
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
        val sl = make(s, width, size, color, bold, maxLines, false)
        c.save()
        c.translate(x, y)
        sl.draw(c)
        c.restore()
        return sl.height.toFloat()
    }
}
