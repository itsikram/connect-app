package com.connect.app.bugreport

import android.app.Activity
import android.graphics.Bitmap
import android.graphics.Canvas
import android.graphics.Color
import android.os.Build
import android.os.Handler
import android.os.Looper
import android.util.Log
import android.view.PixelCopy
import android.view.SurfaceView
import android.view.View
import android.view.ViewGroup
import android.view.WindowManager
import android.view.inspector.WindowInspector
import android.widget.EditText
import android.widget.TextView
import org.json.JSONArray
import org.json.JSONObject

/**
 * A picture of Connect as it is on the screen now: the app's window and, over
 * it, every sheet and dialog (each is a window of its own). Only this app's own
 * windows, so Android asks nothing.
 */
object ScreenPicture {
  private const val TAG = "BugReport"
  private const val MAX_ELEMENTS = 1500

  class Protected : Exception("This screen is protected, so it can't be in a picture.")

  private val main = Handler(Looper.getMainLooper())

  /** Main thread only. [done] gets the picture, or the reason there is none. */
  fun take(activity: Activity, done: (Bitmap?, Exception?) -> Unit) {
    val decor = activity.window.decorView
    if (decor.width <= 0 || decor.height <= 0) {
      done(null, IllegalStateException("The app is not on the screen."))
      return
    }
    val windows = windows(decor)
    if (windows.any { flags(it) and WindowManager.LayoutParams.FLAG_SECURE != 0 }) {
      done(null, Protected())
      return
    }
    val picture = Bitmap.createBitmap(decor.width, decor.height, Bitmap.Config.ARGB_8888)
    val canvas = Canvas(picture)
    canvas.drawColor(Color.BLACK)
    val origin = IntArray(2).also(decor::getLocationOnScreen)

    fun next(index: Int) {
      val window = windows.getOrNull(index)
      if (window == null) {
        done(picture, null)
        return
      }
      dim(window)?.let(canvas::drawColor)
      // A video's own surface lies under its window, which has a hole there.
      copySurfaces(surfacesIn(window), canvas, origin) {
        copyWindow(activity, window) { copy ->
          if (copy == null && window === decor) {
            done(null, IllegalStateException("The screen could not be copied."))
          } else {
            if (copy != null) {
              val at = IntArray(2).also(window::getLocationOnScreen)
              canvas.drawBitmap(copy, (at[0] - origin[0]).toFloat(), (at[1] - origin[1]).toFloat(), null)
              copy.recycle()
            }
            next(index + 1)
          }
        }
      }
    }
    next(0)
  }

  /** This app's windows, the lowest first. */
  private fun windows(decor: View): List<View> {
    if (Build.VERSION.SDK_INT < Build.VERSION_CODES.Q) return listOf(decor)
    val others = WindowInspector.getGlobalWindowViews().filter {
      it !== decor && it.isAttachedToWindow && it.isShown && it.width > 0 && it.height > 0
    }
    return listOf(decor) + others
  }

  private fun flags(window: View) = (window.layoutParams as? WindowManager.LayoutParams)?.flags ?: 0

  private fun dim(window: View): Int? {
    val params = window.layoutParams as? WindowManager.LayoutParams ?: return null
    if (params.flags and WindowManager.LayoutParams.FLAG_DIM_BEHIND == 0) return null
    return Color.argb((params.dimAmount.coerceIn(0f, 1f) * 255).toInt(), 0, 0, 0)
  }

  private fun copyWindow(activity: Activity, window: View, done: (Bitmap?) -> Unit) {
    val copy = Bitmap.createBitmap(window.width, window.height, Bitmap.Config.ARGB_8888)
    val finish = { result: Int -> if (result == PixelCopy.SUCCESS) done(copy) else drawn(window, copy, done) }
    try {
      when {
        Build.VERSION.SDK_INT >= Build.VERSION_CODES.UPSIDE_DOWN_CAKE ->
          PixelCopy.request(
            PixelCopy.Request.Builder.ofWindow(window).setDestinationBitmap(copy).build(),
            activity.mainExecutor,
          ) { finish(it.status) }
        Build.VERSION.SDK_INT >= Build.VERSION_CODES.O && window === activity.window.decorView ->
          PixelCopy.request(activity.window, copy, { finish(it) }, main)
        else -> drawn(window, copy, done)
      }
    } catch (e: IllegalArgumentException) {
      // The window has no surface yet.
      Log.w(TAG, "window could not be copied", e)
      drawn(window, copy, done)
    }
  }

  /** Android 13 and older can copy only the main window; the others draw themselves. */
  private fun drawn(window: View, into: Bitmap, done: (Bitmap?) -> Unit) {
    val ok = try {
      into.eraseColor(Color.TRANSPARENT)
      window.draw(Canvas(into))
      true
    } catch (e: RuntimeException) {
      Log.w(TAG, "window could not be drawn", e)
      false
    }
    done(if (ok) into else null)
  }

  private fun surfacesIn(window: View): List<SurfaceView> {
    val found = mutableListOf<SurfaceView>()
    fun walk(view: View) {
      if (view.visibility != View.VISIBLE) return
      if (view is SurfaceView && view.width > 0 && view.height > 0 && view.holder.surface.isValid) found += view
      if (view is ViewGroup) for (i in 0 until view.childCount) walk(view.getChildAt(i))
    }
    walk(window)
    return found
  }

  private fun copySurfaces(surfaces: List<SurfaceView>, canvas: Canvas, origin: IntArray, done: () -> Unit) {
    val surface = surfaces.firstOrNull()
    if (surface == null) {
      done()
      return
    }
    val rest = surfaces.drop(1)
    val copy = Bitmap.createBitmap(surface.width, surface.height, Bitmap.Config.ARGB_8888)
    try {
      PixelCopy.request(surface, copy, { result ->
        if (result == PixelCopy.SUCCESS) {
          val at = IntArray(2).also(surface::getLocationOnScreen)
          canvas.drawBitmap(copy, (at[0] - origin[0]).toFloat(), (at[1] - origin[1]).toFloat(), null)
        }
        copy.recycle()
        copySurfaces(rest, canvas, origin, done)
      }, main)
    } catch (e: IllegalArgumentException) {
      // Gone meanwhile; its place stays black.
      copySurfaces(rest, canvas, origin, done)
    }
  }

  /**
   * What is on the screen, with its name and box (fractions of the picture), so
   * a mark can say which button or text it is on. Only the topmost full window
   * and what lies over it. Never what somebody typed into a field.
   */
  fun elements(activity: Activity): JSONArray {
    val decor = activity.window.decorView
    val width = decor.width.coerceAtLeast(1).toFloat()
    val height = decor.height.coerceAtLeast(1).toFloat()
    val origin = IntArray(2).also(decor::getLocationOnScreen)
    val all = windows(decor)
    val from = all.indexOfLast { it.width * it.height.toFloat() >= width * height * 0.5f }.coerceAtLeast(0)
    val found = JSONArray()
    val at = IntArray(2)

    fun walk(view: View) {
      if (view.visibility != View.VISIBLE || found.length() >= MAX_ELEMENTS) return
      view.getLocationOnScreen(at)
      val left = (at[0] - origin[0]).coerceAtLeast(0) / width
      val top = (at[1] - origin[1]).coerceAtLeast(0) / height
      val right = (at[0] - origin[0] + view.width).coerceAtMost(decor.width) / width
      val bottom = (at[1] - origin[1] + view.height).coerceAtMost(decor.height) / height
      val name = nameOf(view)
      if (name.isNotEmpty() && right - left > 0.01f && bottom - top > 0.005f) {
        found.put(
          JSONObject()
            .put("x", left.toDouble()).put("y", top.toDouble())
            .put("w", (right - left).toDouble()).put("h", (bottom - top).toDouble())
            .put("name", name),
        )
      }
      if (view is ViewGroup) for (i in 0 until view.childCount) walk(view.getChildAt(i))
    }
    all.drop(from).forEach(::walk)
    return found
  }

  private fun nameOf(view: View): String {
    val id = (view.getTag(com.facebook.react.R.id.react_test_id) as? String).orEmpty()
    val label = when (view) {
      is EditText -> view.hint ?: view.contentDescription
      is TextView -> view.contentDescription ?: view.text
      else -> view.contentDescription
    }?.toString().orEmpty().replace(Regex("\\s+"), " ").trim().take(40)
    if (label.isEmpty() && id.isEmpty()) return ""
    val kind = when {
      view is EditText -> "field"
      view.isClickable || view.isFocusable -> "button"
      else -> "text"
    }
    return listOf(kind, if (id.isEmpty()) "" else "#$id", if (label.isEmpty()) "" else "\"$label\"")
      .filter(String::isNotEmpty)
      .joinToString(" ")
  }
}
