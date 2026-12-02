package com.connect.app.share

import android.content.Context
import android.content.Intent
import android.net.Uri
import android.os.Build
import android.provider.OpenableColumns
import android.util.Log
import android.webkit.MimeTypeMap
import com.facebook.react.bridge.Arguments
import com.facebook.react.bridge.Promise
import com.facebook.react.bridge.ReactApplicationContext
import com.facebook.react.bridge.ReactContextBaseJavaModule
import com.facebook.react.bridge.ReactMethod
import com.facebook.react.modules.core.DeviceEventManagerModule
import java.io.File
import kotlin.concurrent.thread

/**
 * Makes Connect a target in the Android share sheet.
 *
 * MainActivity hands every ACTION_SEND / ACTION_SEND_MULTIPLE intent to
 * [onShareIntent], which keeps only the raw intent. JS then calls
 * [getPendingShare]: shared files are copied into the app cache there (off the
 * UI thread), because the content:// grant from the sending app does not last
 * and JS upload code needs a plain file:// path.
 */
class ShareIntentModule(private val reactContext: ReactApplicationContext) :
  ReactContextBaseJavaModule(reactContext) {

  init {
    instance = this
  }

  override fun getName(): String = "ShareIntent"

  /** Resolves the waiting share (files copied to cache) or null, and clears it. */
  @ReactMethod
  fun getPendingShare(promise: Promise) {
    val intent = synchronized(lock) { pending.also { pending = null } }
    if (intent == null) {
      promise.resolve(null)
      return
    }
    thread(name = "share-intent-copy") {
      try {
        promise.resolve(readShare(reactContext, intent))
      } catch (e: Exception) {
        Log.e(TAG, "Could not read shared content", e)
        promise.reject("share_error", e)
      }
    }
  }

  @ReactMethod
  fun addListener(eventName: String) {}

  @ReactMethod
  fun removeListeners(count: Int) {}

  companion object {
    private const val TAG = "ShareIntent"
    const val EVENT = "ShareIntentReceived"
    private val lock = Any()
    private var pending: Intent? = null

    @Volatile
    private var instance: ShareIntentModule? = null

    /**
     * Called from MainActivity for every launch intent. Returns true when the
     * intent was a share. The intent is rewritten to ACTION_MAIN so an activity
     * re-creation, or reopening from recents, does not deliver it twice.
     */
    fun onShareIntent(intent: Intent?): Boolean {
      if (intent == null) return false
      val action = intent.action
      if (action != Intent.ACTION_SEND && action != Intent.ACTION_SEND_MULTIPLE) return false
      if (intent.flags and Intent.FLAG_ACTIVITY_LAUNCHED_FROM_HISTORY != 0) {
        intent.action = Intent.ACTION_MAIN
        return false
      }

      synchronized(lock) { pending = Intent(intent) }
      intent.action = Intent.ACTION_MAIN
      Log.d(TAG, "Share received type=${intent.type}")

      try {
        val ctx = instance?.reactContext
        if (ctx != null && ctx.hasActiveReactInstance()) {
          ctx.getJSModule(DeviceEventManagerModule.RCTDeviceEventEmitter::class.java)
            .emit(EVENT, null)
        }
      } catch (e: Exception) {
        Log.w(TAG, "Could not notify JS of share", e)
      }
      return true
    }

    private fun readShare(context: Context, intent: Intent): com.facebook.react.bridge.WritableMap {
      val result = Arguments.createMap()
      val text = intent.getCharSequenceExtra(Intent.EXTRA_TEXT)?.toString()
      val subject = intent.getStringExtra(Intent.EXTRA_SUBJECT)
      result.putString("text", text)
      result.putString("subject", subject)
      result.putString("mimeType", intent.type)

      val dir = File(context.cacheDir, "shared").apply { mkdirs() }
      cleanOld(dir)

      val files = Arguments.createArray()
      streamUris(intent).forEachIndexed { index, uri ->
        try {
          val copied = copyToCache(context, uri, intent.type, dir, index)
          if (copied != null) files.pushMap(copied)
        } catch (e: Exception) {
          Log.w(TAG, "Skipped shared file $uri", e)
        }
      }
      result.putArray("files", files)
      return result
    }

    @Suppress("DEPRECATION")
    private fun streamUris(intent: Intent): List<Uri> {
      val uris = mutableListOf<Uri>()
      if (intent.action == Intent.ACTION_SEND_MULTIPLE) {
        val list: ArrayList<Uri>? = if (Build.VERSION.SDK_INT >= 33) {
          intent.getParcelableArrayListExtra(Intent.EXTRA_STREAM, Uri::class.java)
        } else {
          intent.getParcelableArrayListExtra(Intent.EXTRA_STREAM)
        }
        list?.let { uris.addAll(it) }
      } else {
        val one: Uri? = if (Build.VERSION.SDK_INT >= 33) {
          intent.getParcelableExtra(Intent.EXTRA_STREAM, Uri::class.java)
        } else {
          intent.getParcelableExtra(Intent.EXTRA_STREAM)
        }
        one?.let { uris.add(it) }
      }
      // Some apps only put the files in ClipData.
      if (uris.isEmpty()) {
        intent.clipData?.let { clip ->
          for (i in 0 until clip.itemCount) clip.getItemAt(i).uri?.let { uris.add(it) }
        }
      }
      return uris.distinct()
    }

    private fun copyToCache(
      context: Context,
      uri: Uri,
      fallbackType: String?,
      dir: File,
      index: Int,
    ): com.facebook.react.bridge.WritableMap? {
      val resolver = context.contentResolver
      var name: String? = null
      if (uri.scheme == "content") {
        resolver.query(uri, arrayOf(OpenableColumns.DISPLAY_NAME), null, null, null)?.use { c ->
          if (c.moveToFirst()) {
            val col = c.getColumnIndex(OpenableColumns.DISPLAY_NAME)
            if (col >= 0) name = c.getString(col)
          }
        }
      } else if (uri.scheme == "file") {
        // Never let another app make us read our own private files.
        val path = uri.path ?: return null
        if (File(path).canonicalPath.startsWith(context.applicationInfo.dataDir)) return null
      }
      if (name == null) name = uri.lastPathSegment?.substringAfterLast('/')

      var mime = resolver.getType(uri)
      if (mime == null || mime == "*/*") {
        val ext = name?.substringAfterLast('.', "")?.lowercase()
        mime = ext?.let { MimeTypeMap.getSingleton().getMimeTypeFromExtension(it) }
          ?: fallbackType?.takeIf { !it.contains('*') }
          ?: "application/octet-stream"
      }
      var safeName = (name ?: "shared").replace(Regex("[^A-Za-z0-9._ -]"), "_").take(80)
      if (!safeName.contains('.')) {
        MimeTypeMap.getSingleton().getExtensionFromMimeType(mime)?.let { safeName = "$safeName.$it" }
      }

      val out = File(dir, "${System.currentTimeMillis()}_${index}_$safeName")
      val input = resolver.openInputStream(uri) ?: return null
      input.use { src -> out.outputStream().use { dst -> src.copyTo(dst) } }

      return Arguments.createMap().apply {
        putString("uri", Uri.fromFile(out).toString())
        putString("name", name ?: safeName)
        putString("mimeType", mime)
        putDouble("size", out.length().toDouble())
      }
    }

    /** Drop copies older than a day so the cache does not grow forever. */
    private fun cleanOld(dir: File) {
      val cutoff = System.currentTimeMillis() - 24L * 60 * 60 * 1000
      dir.listFiles()?.forEach { if (it.lastModified() < cutoff) it.delete() }
    }
  }
}
