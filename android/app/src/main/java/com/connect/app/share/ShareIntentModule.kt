package com.connect.app.share

import android.content.Context
import android.content.Intent
import android.graphics.Bitmap
import android.graphics.ImageDecoder
import android.media.MediaMetadataRetriever
import android.net.Uri
import android.os.Build
import android.provider.OpenableColumns
import android.util.Log
import android.webkit.MimeTypeMap
import androidx.core.content.FileProvider
import androidx.core.content.pm.ShortcutManagerCompat
import com.facebook.react.bridge.Arguments
import com.facebook.react.bridge.Promise
import com.facebook.react.bridge.ReactApplicationContext
import com.facebook.react.bridge.ReactContextBaseJavaModule
import com.facebook.react.bridge.ReactMethod
import com.facebook.react.bridge.ReadableArray
import com.facebook.react.bridge.WritableMap
import com.facebook.react.modules.core.DeviceEventManagerModule
import java.io.File
import java.util.UUID
import kotlin.concurrent.thread

/**
 * Makes Connect a target in the Android share sheet.
 *
 * MainActivity hands every ACTION_SEND / ACTION_SEND_MULTIPLE intent to
 * [onShareIntent], which keeps only the raw intent. JS then calls
 * [getPendingShare]: shared files are copied into the app cache there (off the
 * UI thread), because the content:// grant from the sending app does not last
 * and JS upload code needs a plain file:// path.
 *
 * "Connect Share" is a second entry in the share sheet (the activity-alias
 * ConnectShareTarget). It sends the files on to another phone, so nothing is
 * copied: it reads the originals, of any size and as they are.
 *
 * A share stays here until JS calls [finishShare], so it is offered again when
 * the JS code restarts (switching accounts) or Android closed the app halfway.
 */
class ShareIntentModule(private val reactContext: ReactApplicationContext) :
  ReactContextBaseJavaModule(reactContext) {

  init {
    instance = this
  }

  override fun getName(): String = "ShareIntent"

  /** Resolves the first share not in [known] (files copied to cache), or null. */
  @ReactMethod
  fun getPendingShare(known: ReadableArray, promise: Promise) {
    val ids = (0 until known.size()).mapNotNull { known.getString(it) }.toSet()
    val share = synchronized(shares) { shares.values.firstOrNull { it.id !in ids } }
    if (share == null) {
      promise.resolve(null)
      return
    }
    thread(name = "share-intent-copy") {
      try {
        // A second caller (after a JS restart) waits here for the same copy.
        val content = synchronized(share) {
          share.content ?: readShare(reactContext, share).also { share.content = it }
        }
        promise.resolve(content.toMap(share))
      } catch (e: Exception) {
        Log.e(TAG, "Could not read shared content", e)
        // Not again at the next look: it would fail the same way for ever.
        forget(share.id)
        promise.reject("share_error", e)
      }
    }
  }

  /** The share was used or cancelled: forget it and delete its copies. */
  @ReactMethod
  fun finishShare(id: String) {
    val share = forget(id) ?: return
    remember(reactContext, share.fingerprint)
    thread(name = "share-intent-clean") {
      synchronized(share) { share.content?.delete() }
    }
  }

  /**
   * Connect opens the phone's share sheet for one of its own files (expo-sharing
   * does, with this same address). Connect is in that sheet too, and must be able
   * to read the file it gets back, see [mayRead].
   */
  @ReactMethod
  fun allowOwnFile(uri: String, promise: Promise) {
    try {
      val file = File(Uri.parse(uri).path!!)
      val address = FileProvider.getUriForFile(reactContext, "${reactContext.packageName}.SharingFileProvider", file)
      synchronized(ownFiles) {
        ownFiles.remove(address)
        ownFiles.add(address)
        while (ownFiles.size > MAX_OWN_FILES) ownFiles.remove(ownFiles.first())
      }
      promise.resolve(true)
    } catch (e: Exception) {
      Log.w(TAG, "Not a file this app can share", e)
      promise.resolve(false)
    }
  }

  /** The chats offered as people in the share sheet; none when signed out. */
  @ReactMethod
  fun setPeople(people: ReadableArray, accountId: String) {
    val list = (0 until people.size()).mapNotNull { people.getMap(it) }.mapNotNull { person ->
      val id = person.getString("id")?.takeIf { it.isNotBlank() } ?: return@mapNotNull null
      SharePeople.Person(id, person.getString("name").orEmpty(), person.getString("image"))
    }
    thread(name = "share-people") { SharePeople.publish(reactContext, list, accountId) }
  }

  @ReactMethod
  fun addListener(eventName: String) {}

  @ReactMethod
  fun removeListeners(count: Int) {}

  /** One share, from the intent until JS is done with it. */
  private class Share(val id: String, val intent: Intent, val fingerprint: String) {
    @Volatile var cancelled = false
    var content: Content? = null

    /** "Connect Share" was picked in the share sheet, not "Connect". */
    val nearby = intent.component?.className == NEARBY_TARGET
  }

  private class CopiedFile(
    val file: File?,
    val name: String,
    val mime: String,
    val size: Long,
    val preview: File?,
    /** Where the file really is; null for one of our own, which may be deleted soon. */
    val original: Uri? = null,
  )

  private class Content(val text: String?, val subject: String?, val files: List<CopiedFile>, val skipped: Int) {
    fun toMap(share: Share): WritableMap = Arguments.createMap().apply {
      putString("id", share.id)
      putString("text", text)
      putString("subject", subject)
      putInt("skipped", skipped)
      if (share.nearby) putString("target", "nearby")
      SharePeople.parse(share.intent.getStringExtra(ShortcutManagerCompat.EXTRA_SHORTCUT_ID))?.let {
        putString("personId", it.first)
        putString("accountId", it.second)
      }
      putArray("files", Arguments.createArray().also { list ->
        files.forEachIndexed { index, copy ->
          list.pushMap(Arguments.createMap().apply {
            putString("uri", copy.file?.let { Uri.fromFile(it).toString() } ?: "too-big:$index")
            putString("name", copy.name)
            putString("mimeType", copy.mime)
            putDouble("size", copy.size.toDouble())
            copy.preview?.let { putString("preview", Uri.fromFile(it).toString()) }
            copy.original?.let { putString("original", it.toString()) }
          })
        }
      })
    }

    fun delete() = files.forEach {
      it.file?.delete()
      it.preview?.delete()
    }
  }

  private class Cancelled : Exception("The share was cancelled")

  companion object {
    private const val TAG = "ShareIntent"
    const val EVENT = "ShareIntentReceived"
    private const val EVENT_PROGRESS = "ShareIntentProgress"
    private const val PREFS = "connect_shares"
    private const val KEY_DONE = "done"
    private const val MAX_DONE = 50

    /** Nothing in Connect takes more (shareRules.ts), so more is not copied. */
    private const val MAX_BYTES = 99_000_000L
    private const val MAX_PICTURE_SIDE = 4096

    /** The activity-alias in AndroidManifest.xml. */
    private const val NEARBY_TARGET = "com.connect.app.ConnectShareTarget"
    private const val MAX_OWN_FILES = 20

    private val shares = LinkedHashMap<String, Share>()

    /** Files the user is sharing out of Connect itself. */
    private val ownFiles = LinkedHashSet<Uri>()

    @Volatile
    private var instance: ShareIntentModule? = null

    /**
     * Called from MainActivity for every launch intent. Returns true when the
     * intent was a share. The intent is rewritten to ACTION_MAIN so an activity
     * re-creation, or reopening from recents, does not deliver it twice.
     *
     * [restored]: Android made the activity again after closing the app, with
     * the intent it was first opened with. That share counts only when it had
     * not been used or cancelled yet.
     */
    fun onShareIntent(context: Context, intent: Intent?, restored: Boolean = false): Boolean {
      if (intent == null) return false
      val action = intent.action
      if (action != Intent.ACTION_SEND && action != Intent.ACTION_SEND_MULTIPLE) return false
      if (intent.flags and Intent.FLAG_ACTIVITY_LAUNCHED_FROM_HISTORY != 0) {
        intent.action = Intent.ACTION_MAIN
        return false
      }

      val fingerprint = try {
        fingerprintOf(intent)
      } catch (e: RuntimeException) {
        // Any app can send anything in an intent, also what cannot be read.
        Log.w(TAG, "Ignored an unreadable share", e)
        intent.action = Intent.ACTION_MAIN
        return false
      }
      val share = Share(UUID.randomUUID().toString(), Intent(intent), fingerprint)
      intent.action = Intent.ACTION_MAIN
      synchronized(shares) {
        if (restored && (shares.values.any { it.fingerprint == fingerprint } || isDone(context, fingerprint))) {
          return false
        }
        shares[share.id] = share
      }
      Log.d(TAG, "Share received type=${intent.type}")
      emit(EVENT, null)
      return true
    }

    private fun emit(event: String, data: WritableMap?) {
      try {
        val ctx = instance?.reactContext
        if (ctx != null && ctx.hasActiveReactInstance()) {
          ctx.getJSModule(DeviceEventManagerModule.RCTDeviceEventEmitter::class.java).emit(event, data)
        }
      } catch (e: Exception) {
        Log.w(TAG, "Could not notify JS of share", e)
      }
    }

    private fun forget(id: String): Share? =
      synchronized(shares) { shares.remove(id) }?.also { it.cancelled = true }

    // Android brings back the intent the activity was first opened with, which
    // can be older than the last share.
    private fun remember(context: Context, fingerprint: String) {
      val prefs = context.getSharedPreferences(PREFS, Context.MODE_PRIVATE)
      val done = prefs.getString(KEY_DONE, null).orEmpty().split(' ').filter { it.isNotEmpty() && it != fingerprint }
      prefs.edit().putString(KEY_DONE, (done + fingerprint).takeLast(MAX_DONE).joinToString(" ")).apply()
    }

    private fun isDone(context: Context, fingerprint: String) =
      context.getSharedPreferences(PREFS, Context.MODE_PRIVATE)
        .getString(KEY_DONE, null).orEmpty().split(' ').contains(fingerprint)

    private fun fingerprintOf(intent: Intent): String =
      listOf(
        intent.action,
        intent.type,
        intent.getCharSequenceExtra(Intent.EXTRA_TEXT)?.toString(),
        streamUris(intent).joinToString(" "),
      ).joinToString("|").let { text ->
        java.security.MessageDigest.getInstance("SHA-256").digest(text.toByteArray())
          .joinToString("") { "%02x".format(it) }
      }

    private fun readShare(context: Context, share: Share): Content {
      val intent = share.intent
      val dir = File(context.cacheDir, "shared").apply { mkdirs() }
      cleanOld(dir)

      val uris = streamUris(intent)
      val total = uris.sumOf { sizeOf(context, it) ?: 0L }
      val progress = Progress(total)
      if (uris.isNotEmpty() && !share.nearby) progress.report(0)

      val files = mutableListOf<CopiedFile>()
      var skipped = 0
      try {
        uris.forEachIndexed { index, uri ->
          try {
            val copy = copyToCache(context, share, uri, dir, index, progress)
            if (copy != null) files.add(copy) else skipped += 1
          } catch (e: Cancelled) {
            throw e
          } catch (e: Exception) {
            Log.w(TAG, "Skipped a shared file", e)
            skipped += 1
          }
        }
      } catch (e: Cancelled) {
        files.forEach {
          it.file?.delete()
          it.preview?.delete()
        }
        throw e
      }
      return Content(
        intent.getCharSequenceExtra(Intent.EXTRA_TEXT)?.toString(),
        intent.getStringExtra(Intent.EXTRA_SUBJECT),
        files,
        skipped,
      )
    }

    /** Tells JS how far copying is, a few times a second at most. */
    private class Progress(private val total: Long) {
      private var copied = 0L
      private var lastAt = 0L

      fun report(bytes: Int) {
        copied += bytes
        val now = System.currentTimeMillis()
        if (bytes > 0 && now - lastAt < 250) return
        lastAt = now
        val percent = if (total > 0) (copied * 100 / total).toInt().coerceIn(0, 100) else -1
        emit(EVENT_PROGRESS, Arguments.createMap().apply { putInt("percent", percent) })
      }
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
        list?.let { uris.addAll(it.filterNotNull()) }
      } else {
        val one: Uri? = if (Build.VERSION.SDK_INT >= 33) {
          intent.getParcelableExtra(Intent.EXTRA_STREAM, Uri::class.java)
        } else {
          intent.getParcelableExtra(Intent.EXTRA_STREAM)
        }
        one?.let { uris.add(it) }
      }
      // Some apps only put the files in ClipData. Next to a text it is just
      // the small picture browsers add to a link for the share sheet itself.
      if (uris.isEmpty() && intent.getCharSequenceExtra(Intent.EXTRA_TEXT).isNullOrBlank()) {
        intent.clipData?.let { clip ->
          for (i in 0 until clip.itemCount) clip.getItemAt(i).uri?.let { uris.add(it) }
        }
      }
      return uris.distinct()
    }

    /**
     * Never let another app make us read our own private files: not by path,
     * and not through one of our own content providers, which this app may open
     * even though the other one may not. Except for the very file that the user
     * is sharing out of Connect.
     */
    private fun mayRead(context: Context, uri: Uri): Boolean = when (uri.scheme) {
      "content" -> if (isOwnFile(uri)) true else {
        val authority = uri.authority?.substringAfterLast('@').orEmpty()
        val owner = context.packageManager.resolveContentProvider(authority, 0)?.packageName
        authority.isNotEmpty() && owner != context.packageName && !authority.startsWith(context.packageName)
      }
      "file" -> {
        val path = uri.path?.let { File(it).canonicalPath }.orEmpty()
        val shared = listOf("/storage/", "/sdcard/", "/mnt/").any { path.startsWith(it) }
        shared && !path.contains("/${context.packageName}/")
      }
      else -> false
    }

    private fun isOwnFile(uri: Uri) = synchronized(ownFiles) { uri in ownFiles }

    private fun sizeOf(context: Context, uri: Uri): Long? = try {
      if (!mayRead(context, uri)) null
      else if (uri.scheme == "file") uri.path?.let { File(it).length() }
      else context.contentResolver.query(uri, arrayOf(OpenableColumns.SIZE), null, null, null)?.use { c ->
        val col = c.getColumnIndex(OpenableColumns.SIZE)
        if (c.moveToFirst() && col >= 0 && !c.isNull(col)) c.getLong(col).takeIf { it > 0 } else null
      }
    } catch (_: Exception) {
      null
    }

    private fun nameOf(context: Context, uri: Uri): String? {
      val shown = if (uri.scheme != "content") null else try {
        context.contentResolver.query(uri, arrayOf(OpenableColumns.DISPLAY_NAME), null, null, null)?.use { c ->
          val col = c.getColumnIndex(OpenableColumns.DISPLAY_NAME)
          if (c.moveToFirst() && col >= 0) c.getString(col) else null
        }
      } catch (_: Exception) {
        null // The file itself may still open.
      }
      return shown ?: uri.lastPathSegment?.substringAfterLast('/')
    }

    private fun copyToCache(
      context: Context,
      share: Share,
      uri: Uri,
      dir: File,
      index: Int,
      progress: Progress,
    ): CopiedFile? {
      if (!mayRead(context, uri)) return null
      val original = uri.takeUnless { isOwnFile(it) }
      val resolver = context.contentResolver
      val name = nameOf(context, uri)

      var mime = resolver.getType(uri)
      if (mime == null || mime.contains('*') || mime == "application/octet-stream") {
        val ext = name?.substringAfterLast('.', "")?.lowercase()
        mime = ext?.let { MimeTypeMap.getSingleton().getMimeTypeFromExtension(it) }
          ?: share.intent.type?.takeIf { !it.contains('*') }
          ?: "application/octet-stream"
      }
      var safeName = (name ?: "shared").replace(Regex("[^A-Za-z0-9._ -]"), "_").takeLast(80)
      if (!safeName.contains('.')) {
        MimeTypeMap.getSingleton().getExtensionFromMimeType(mime)?.let { safeName = "$safeName.$it" }
      }
      val shownName = name ?: safeName

      val knownSize = sizeOf(context, uri)
      if (share.nearby && original != null) {
        return CopiedFile(null, shownName, mime, knownSize ?: 0L, null, original)
      }
      if (knownSize != null && knownSize > MAX_BYTES) {
        return CopiedFile(null, shownName, mime, knownSize, null, original)
      }

      val out = File(dir, "${share.id}_${index}_$safeName")
      try {
        val input = resolver.openInputStream(uri) ?: return null
        var size = 0L
        input.use { src ->
          out.outputStream().use { dst ->
            val buffer = ByteArray(256 * 1024)
            while (true) {
              val read = src.read(buffer)
              if (read < 0) break
              if (share.cancelled) throw Cancelled()
              size += read
              if (size > MAX_BYTES) break
              dst.write(buffer, 0, read)
              progress.report(read)
            }
          }
        }
        if (size > MAX_BYTES) {
          out.delete()
          return CopiedFile(null, shownName, mime, size, null, original)
        }
        if (size == 0L) {
          out.delete()
          return null
        }
      } catch (e: Exception) {
        out.delete()
        throw e
      }

      if (mime == "image/heic" || mime == "image/heif") {
        asJpeg(out)?.let { jpeg ->
          out.delete()
          return CopiedFile(jpeg, shownName.substringBeforeLast('.') + ".jpg", "image/jpeg", jpeg.length(), null, original)
        }
      }
      val preview = if (mime.startsWith("video/")) frameOf(out) else null
      return CopiedFile(out, shownName, mime, out.length(), preview, original)
    }

    /** Phone cameras save HEIC, which browsers and older phones cannot show. */
    private fun asJpeg(source: File): File? {
      if (Build.VERSION.SDK_INT < 28) return null
      val out = File(source.path + ".jpg")
      return try {
        val bitmap = ImageDecoder.decodeBitmap(ImageDecoder.createSource(source)) { decoder, info, _ ->
          decoder.allocator = ImageDecoder.ALLOCATOR_SOFTWARE
          val longest = maxOf(info.size.width, info.size.height)
          if (longest > MAX_PICTURE_SIDE) {
            val scale = MAX_PICTURE_SIDE.toFloat() / longest
            decoder.setTargetSize(
              (info.size.width * scale).toInt().coerceAtLeast(1),
              (info.size.height * scale).toInt().coerceAtLeast(1),
            )
          }
        }
        out.outputStream().use { bitmap.compress(Bitmap.CompressFormat.JPEG, 90, it) }
        bitmap.recycle()
        out
      } catch (e: Throwable) {
        Log.w(TAG, "Keeping the picture as it is", e)
        out.delete()
        null
      }
    }

    /** A picture of the video for the preview. */
    private fun frameOf(video: File): File? {
      if (Build.VERSION.SDK_INT < 27) return null
      val out = File(video.path + ".preview.jpg")
      val retriever = MediaMetadataRetriever()
      return try {
        retriever.setDataSource(video.path)
        val frame = retriever.getScaledFrameAtTime(0, MediaMetadataRetriever.OPTION_CLOSEST_SYNC, 320, 320)
          ?: return null
        out.outputStream().use { frame.compress(Bitmap.CompressFormat.JPEG, 80, it) }
        out
      } catch (e: Throwable) {
        out.delete()
        null
      } finally {
        try {
          retriever.release()
        } catch (_: Exception) {
        }
      }
    }

    /** Drop copies older than a day so the cache does not grow forever. */
    private fun cleanOld(dir: File) {
      val cutoff = System.currentTimeMillis() - 24L * 60 * 60 * 1000
      val inUse = synchronized(shares) { shares.keys.toList() }
      dir.listFiles()?.forEach { file ->
        if (file.lastModified() < cutoff && inUse.none { file.name.startsWith(it) }) file.delete()
      }
    }
  }
}
