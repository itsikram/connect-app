package com.connect.app.bugreport

import android.graphics.Bitmap
import android.graphics.BitmapFactory
import android.graphics.Canvas
import android.graphics.Color
import android.graphics.Paint
import android.graphics.Typeface
import android.text.Layout
import android.text.StaticLayout
import android.text.TextPaint
import java.io.File
import java.io.IOException
import org.json.JSONArray
import org.json.JSONObject

/**
 * The picture with its numbered marks and their texts drawn on it, as on the
 * website (web/src/bugReport/drawMarks.js). Several pictures come under each
 * other. Android's own text drawing, so Bangla looks right too.
 */
object MarkDrawing {
  private val MARK = Color.parseColor("#ff2d55")
  private val BACK = Color.parseColor("#101418")
  /** Higher than this, phones run out of memory. */
  private const val MAX_HEIGHT = 9000

  fun draw(pictures: JSONArray, pathOf: (String) -> String): Bitmap {
    val parts = (0 until pictures.length()).map { index ->
      val entry = pictures.getJSONObject(index)
      val file = pathOf(entry.getString("uri"))
      marked(file, entry.optJSONArray("marks") ?: JSONArray(), if (pictures.length() > 1) 2 else 1)
    }
    if (parts.isEmpty()) throw IOException("No picture")
    if (parts.size == 1) return parts[0]

    val gap = 24
    val width = parts.maxOf { it.width }
    val height = parts.sumOf { it.height } + gap * (parts.size - 1)
    val scale = minOf(1f, MAX_HEIGHT / height.toFloat())
    val out = Bitmap.createBitmap((width * scale).toInt(), (height * scale).toInt(), Bitmap.Config.ARGB_8888)
    val canvas = Canvas(out)
    canvas.drawColor(BACK)
    canvas.scale(scale, scale)
    var y = 0f
    parts.forEach {
      canvas.drawBitmap(it, 0f, y, Paint(Paint.FILTER_BITMAP_FLAG))
      y += it.height + gap
      it.recycle()
    }
    return out
  }

  private fun marked(path: String, marks: JSONArray, sample: Int): Bitmap {
    if (!File(path).exists()) throw IOException("The picture is gone")
    val image = BitmapFactory.decodeFile(path, BitmapFactory.Options().apply { inSampleSize = sample })
      ?: throw IOException("The picture could not be read")
    val width = image.width
    val height = image.height
    val unit = maxOf(14f, minOf(width.toFloat(), height * 1.4f) / 26f)

    val text = TextPaint(Paint.ANTI_ALIAS_FLAG).apply {
      color = Color.WHITE
      textSize = unit * 0.92f
    }
    val notes = (0 until marks.length()).mapNotNull { index ->
      val words = marks.getJSONObject(index).optString("text").trim()
      if (words.isEmpty()) null else index + 1 to layout(words, text, (width - unit * 4).toInt().coerceAtLeast(40))
    }
    val notesHeight =
      if (notes.isEmpty()) 0f else unit * 1.4f + notes.sumOf { (it.second.height + unit * 0.6f).toDouble() }.toFloat()

    val out = Bitmap.createBitmap(width, (height + notesHeight).toInt(), Bitmap.Config.ARGB_8888)
    val canvas = Canvas(out)
    canvas.drawColor(BACK)
    canvas.drawBitmap(image, 0f, 0f, null)
    image.recycle()

    for (index in 0 until marks.length()) drawMark(canvas, marks.getJSONObject(index), index + 1, width, height, unit)

    var y = height + unit * 0.9f
    notes.forEach { (number, words) ->
      badge(canvas, number, unit * 1.5f, y + unit * 0.55f, unit)
      canvas.save()
      canvas.translate(unit * 3, y)
      words.draw(canvas)
      canvas.restore()
      y += words.height + unit * 0.6f
    }
    return out
  }

  private fun layout(words: String, paint: TextPaint, width: Int): StaticLayout =
    StaticLayout.Builder.obtain(words, 0, words.length, paint, width)
      .setAlignment(Layout.Alignment.ALIGN_NORMAL)
      .setLineSpacing(0f, 1.1f)
      .build()

  private fun drawMark(canvas: Canvas, mark: JSONObject, number: Int, width: Int, height: Int, unit: Float) {
    val left = (mark.optDouble("x", 0.0) * width).toFloat()
    val top = (mark.optDouble("y", 0.0) * height).toFloat()
    val right = left + (mark.optDouble("w", 0.0) * width).toFloat()
    val bottom = top + (mark.optDouble("h", 0.0) * height).toFloat()
    val line = Paint(Paint.ANTI_ALIAS_FLAG).apply { style = Paint.Style.STROKE }
    // White outside, colour inside: seen on any background.
    line.color = Color.argb(230, 255, 255, 255)
    line.strokeWidth = unit * 0.36f
    canvas.drawRect(left, top, right, bottom, line)
    line.color = MARK
    line.strokeWidth = unit * 0.2f
    canvas.drawRect(left, top, right, bottom, line)
    badge(canvas, number, inside(left, width, unit), inside(top, height, unit), unit)
  }

  private fun inside(value: Float, most: Int, unit: Float) = minOf(maxOf(value, unit), maxOf(unit, most - unit))

  private fun badge(canvas: Canvas, number: Int, x: Float, y: Float, unit: Float) {
    val paint = Paint(Paint.ANTI_ALIAS_FLAG)
    paint.color = MARK
    canvas.drawCircle(x, y, unit * 0.85f, paint)
    paint.style = Paint.Style.STROKE
    paint.color = Color.WHITE
    paint.strokeWidth = maxOf(1.5f, unit * 0.1f)
    canvas.drawCircle(x, y, unit * 0.85f, paint)
    paint.style = Paint.Style.FILL
    paint.textSize = unit
    paint.typeface = Typeface.DEFAULT_BOLD
    paint.textAlign = Paint.Align.CENTER
    canvas.drawText(number.toString(), x, y - (paint.ascent() + paint.descent()) / 2, paint)
  }
}
