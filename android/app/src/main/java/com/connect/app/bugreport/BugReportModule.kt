package com.connect.app.bugreport

import android.app.Activity
import android.content.Context
import android.content.Intent
import android.graphics.Bitmap
import android.media.MediaMetadataRetriever
import android.media.projection.MediaProjectionConfig
import android.media.projection.MediaProjectionManager
import android.net.Uri
import android.os.Build
import com.facebook.react.bridge.Arguments
import com.facebook.react.bridge.BaseActivityEventListener
import com.facebook.react.bridge.Promise
import com.facebook.react.bridge.ReactApplicationContext
import com.facebook.react.bridge.ReactContextBaseJavaModule
import com.facebook.react.bridge.ReactMethod
import com.facebook.react.bridge.UiThreadUtil
import com.facebook.react.bridge.WritableMap
import java.io.File
import java.io.IOException
import java.util.UUID
import java.util.concurrent.Executors
import org.json.JSONArray

/**
 * Pictures and videos of the screen for bug reports (src/lib/bugReport/native.ts).
 * The iPhone has the same calls in modules/connect-bug-report.
 *
 * All files go to the app's cache; JavaScript moves the ones it keeps. A video
 * ends with one "ConnectBugVideo" event, whoever stopped it.
 */
class BugReportModule(private val reactContext: ReactApplicationContext) :
  ReactContextBaseJavaModule(reactContext) {

  private val work = Executors.newSingleThreadExecutor()

  /** Waiting for Android's "record the screen?" (main thread only). */
  private var asking: Promise? = null

  private val answer = object : BaseActivityEventListener() {
    override fun onActivityResult(activity: Activity, requestCode: Int, resultCode: Int, data: Intent?) {
      if (requestCode != ASK_TO_RECORD) return
      val promise = asking ?: return
      asking = null
      if (resultCode != Activity.RESULT_OK || data == null) {
        promise.reject("cancelled", "Not allowed", null)
        return
      }
      record(resultCode, data, promise)
    }
  }

  init {
    reactContext.addActivityEventListener(answer)
  }

  override fun getName(): String = "ConnectBugReport"

  override fun invalidate() {
    reactContext.removeActivityEventListener(answer)
    UiThreadUtil.runOnUiThread { ScreenRecordService.stop(reactContext) }
    work.shutdown()
    super.invalidate()
  }

  // NativeEventEmitter asks for these two.
  @ReactMethod fun addListener(@Suppress("UNUSED_PARAMETER") name: String) = Unit
  @ReactMethod fun removeListeners(@Suppress("UNUSED_PARAMETER") count: Double) = Unit

  /** { uri, width, height, elements } of what is on the screen, `elements` as JSON. */
  @ReactMethod
  fun takePicture(promise: Promise) {
    UiThreadUtil.runOnUiThread {
      val activity = reactContext.currentActivity
      if (activity == null) {
        promise.reject("failed", "The app is not on the screen.", null)
        return@runOnUiThread
      }
      try {
        val elements = ScreenPicture.elements(activity).toString()
        ScreenPicture.take(activity) { picture, problem ->
          if (picture == null) {
            promise.reject(if (problem is ScreenPicture.Protected) "protected" else "failed", problem?.message, problem)
          } else {
            inBackground(promise) {
              saved(picture).apply { putString("elements", elements) }
            }
          }
        }
      } catch (e: Exception) {
        promise.reject("failed", e.message, e)
      }
    }
  }

  /** Resolves once the recording runs; rejects with "cancelled" when it is not allowed. */
  @ReactMethod
  fun startRecording(promise: Promise) {
    UiThreadUtil.runOnUiThread {
      val activity = reactContext.currentActivity
      if (activity == null || asking != null || ScreenRecordService.listener != null) {
        promise.reject("busy", "A recording is already running.", null)
        return@runOnUiThread
      }
      val manager = reactContext.getSystemService(Context.MEDIA_PROJECTION_SERVICE) as MediaProjectionManager
      // Android 14 would also offer a single app, which starts somewhere else first.
      val question =
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.UPSIDE_DOWN_CAKE) {
          manager.createScreenCaptureIntent(MediaProjectionConfig.createConfigForDefaultDisplay())
        } else {
          manager.createScreenCaptureIntent()
        }
      asking = promise
      try {
        activity.startActivityForResult(question, ASK_TO_RECORD)
      } catch (e: RuntimeException) {
        asking = null
        promise.reject("failed", "This phone can't record its screen.", e)
      }
    }
  }

  private fun record(code: Int, data: Intent, promise: Promise) {
    val file = newFile("mp4")
    ScreenRecordService.start(reactContext, code, data, file, object : ScreenRecordService.Listener {
      private var running = false

      override fun onStart() {
        running = true
        promise.resolve(null)
      }

      override fun onEnd(file: File?, durationMs: Long, error: String?) {
        if (!running) {
          promise.reject("failed", error ?: "The video could not be started.", null)
          return
        }
        val video = Arguments.createMap()
        if (file != null) {
          video.putString("uri", Uri.fromFile(file).toString())
          video.putDouble("durationMs", durationMs.toDouble())
        } else {
          video.putString("error", error)
        }
        if (reactContext.hasActiveReactInstance()) reactContext.emitDeviceEvent("ConnectBugVideo", video)
      }
    })
  }

  @ReactMethod
  fun stopRecording() {
    UiThreadUtil.runOnUiThread { ScreenRecordService.stop(reactContext) }
  }

  /** The picture at one moment of a video. */
  @ReactMethod
  fun frameAt(uri: String, timeMs: Double, promise: Promise) = inBackground(promise) {
    val reader = MediaMetadataRetriever()
    try {
      reader.setDataSource(pathOf(uri))
      val frame = reader.getFrameAtTime((timeMs * 1000).toLong(), MediaMetadataRetriever.OPTION_CLOSEST)
        ?: reader.getFrameAtTime((timeMs * 1000).toLong())
        ?: throw IOException("There is no picture at this moment.")
      saved(frame)
    } finally {
      reader.release()
    }
  }

  /** A chosen picture, turned upright and not bigger than it needs to be. */
  @ReactMethod
  fun importPicture(uri: String, promise: Promise) = inBackground(promise) {
    saved(ChosenPicture.read(pathOf(uri)))
  }

  /** `pictures` is JSON: [{ uri, marks: [{ x, y, w, h, text }] }]. */
  @ReactMethod
  fun drawMarks(pictures: String, promise: Promise) = inBackground(promise) {
    saved(MarkDrawing.draw(JSONArray(pictures), ::pathOf))
  }

  private fun inBackground(promise: Promise, make: () -> WritableMap) {
    work.execute {
      try {
        promise.resolve(make())
      } catch (e: Exception) {
        promise.reject("failed", e.message, e)
      } catch (e: OutOfMemoryError) {
        promise.reject("failed", "The phone has too little memory for this picture.", null)
      }
    }
  }

  private fun saved(picture: Bitmap): WritableMap {
    val file = newFile("jpg")
    file.outputStream().use { picture.compress(Bitmap.CompressFormat.JPEG, 92, it) }
    val answer = Arguments.createMap().apply {
      putString("uri", Uri.fromFile(file).toString())
      putInt("width", picture.width)
      putInt("height", picture.height)
    }
    picture.recycle()
    return answer
  }

  private fun newFile(extension: String): File {
    val folder = File(reactContext.cacheDir, "bug-report").apply { mkdirs() }
    return File(folder, "${UUID.randomUUID()}.$extension")
  }

  private fun pathOf(uri: String): String {
    val parsed = Uri.parse(uri)
    if (parsed.scheme != "file") throw IOException("Not a file of this app")
    return parsed.path ?: throw IOException("Not a file of this app")
  }

  private companion object {
    const val ASK_TO_RECORD = 48232
  }
}
