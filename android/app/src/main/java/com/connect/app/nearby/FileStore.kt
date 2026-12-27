package com.connect.app.nearby

import android.content.ContentResolver
import android.content.ContentValues
import android.content.Context
import android.content.Intent
import android.graphics.Bitmap
import android.graphics.BitmapFactory
import android.media.MediaMetadataRetriever
import android.media.MediaScannerConnection
import android.net.Uri
import android.os.Build
import android.os.Environment
import android.provider.MediaStore
import android.provider.OpenableColumns
import android.util.Size
import android.webkit.MimeTypeMap
import java.io.File
import java.io.FileInputStream
import java.io.FileOutputStream
import java.io.InputStream
import java.io.OutputStream
import java.util.concurrent.CountDownLatch
import java.util.concurrent.TimeUnit

/** A file picked on this phone, to send. */
data class LocalFile(val uri: String, val name: String, val size: Long, val mime: String)

/** Where a received file is being written. */
class SavedFile(
  val uri: Uri,
  val stream: OutputStream,
  private val pendingMediaStore: Boolean,
  private val legacyPath: String?,
) {
  /** Uri other apps can open (MediaStore), filled in by finish(). */
  var shareUri: Uri = uri
    private set

  fun finish(context: Context) {
    try { stream.close() } catch (_: Exception) {}
    if (pendingMediaStore && Build.VERSION.SDK_INT >= Build.VERSION_CODES.Q) {
      val values = ContentValues().apply { put(MediaStore.MediaColumns.IS_PENDING, 0) }
      try { context.contentResolver.update(uri, values, null, null) } catch (_: Exception) {}
    }
    if (legacyPath != null) shareUri = scan(context, legacyPath) ?: uri
  }

  fun discard(context: Context) {
    try { stream.close() } catch (_: Exception) {}
    try {
      if (legacyPath != null) File(legacyPath).delete() else context.contentResolver.delete(uri, null, null)
    } catch (_: Exception) {}
  }

  private fun scan(context: Context, path: String): Uri? {
    val latch = CountDownLatch(1)
    var result: Uri? = null
    MediaScannerConnection.scanFile(context, arrayOf(path), null) { _, scanned ->
      result = scanned
      latch.countDown()
    }
    latch.await(5, TimeUnit.SECONDS)
    return result
  }
}

object FileStore {
  const val FOLDER = "Connect Share"
  const val APP_FILE_MIME = "application/vnd.android.package-archive"

  fun open(context: Context, uriString: String): InputStream {
    val uri = parse(uriString)
    return if (uri.scheme == null || uri.scheme == "file") {
      FileInputStream(File(uri.path ?: uriString))
    } else {
      context.contentResolver.openInputStream(uri) ?: throw IllegalStateException("Cannot read $uriString")
    }
  }

  fun parse(value: String): Uri = if (value.startsWith("/")) Uri.fromFile(File(value)) else Uri.parse(value)

  /** Name, size and type of a picked or shared file. Size -1: unknown. */
  fun describe(context: Context, uriString: String): LocalFile {
    val uri = parse(uriString)
    var name: String? = null
    var size = -1L
    if (uri.scheme == ContentResolver.SCHEME_CONTENT) {
      try {
        context.contentResolver.query(uri, arrayOf(OpenableColumns.DISPLAY_NAME, OpenableColumns.SIZE), null, null, null)
          ?.use { cursor ->
            if (cursor.moveToFirst()) {
              val nameIndex = cursor.getColumnIndex(OpenableColumns.DISPLAY_NAME)
              val sizeIndex = cursor.getColumnIndex(OpenableColumns.SIZE)
              if (nameIndex >= 0 && !cursor.isNull(nameIndex)) name = cursor.getString(nameIndex)
              if (sizeIndex >= 0 && !cursor.isNull(sizeIndex)) size = cursor.getLong(sizeIndex)
            }
          }
      } catch (_: Exception) {}
      if (size < 0) {
        try {
          context.contentResolver.openAssetFileDescriptor(uri, "r")?.use { size = it.length }
        } catch (_: Exception) {}
      }
    } else {
      val file = File(uri.path ?: uriString)
      name = file.name
      size = if (file.exists()) file.length() else -1
    }
    val finalName = cleanName(name ?: uri.lastPathSegment ?: "file")
    var mime = if (uri.scheme == ContentResolver.SCHEME_CONTENT) context.contentResolver.getType(uri) else null
    if (mime.isNullOrBlank() || mime == "application/octet-stream") mime = mimeOf(finalName) ?: mime
    return LocalFile(uri.toString(), finalName, size, mime ?: "application/octet-stream")
  }

  /** Counts the bytes when a provider does not say how big a file is. */
  fun measure(context: Context, uriString: String): Long {
    open(context, uriString).use { input ->
      val buffer = ByteArray(64 * 1024)
      var total = 0L
      while (true) {
        val read = input.read(buffer)
        if (read < 0) break
        total += read
      }
      return total
    }
  }

  fun mimeOf(name: String): String? {
    val ext = name.substringAfterLast('.', "").lowercase()
    if (ext.isEmpty()) return null
    if (ext == "apk") return APP_FILE_MIME
    return MimeTypeMap.getSingleton().getMimeTypeFromExtension(ext)
  }

  /**
   * No folders, no control characters, not too long. Without the characters
   * that turn text around: "photo_gpj.apk" would read "photo_kpa.jpg".
   */
  fun cleanName(raw: String): String {
    var name = raw.replace(Regex("[\\u200e\\u200f\\u202a-\\u202e\\u2066-\\u2069]"), "")
      .replace(Regex("[\\\\/:*?\"<>|\\u0000-\\u001f]"), "_").trim().trimStart('.')
    if (name.isEmpty()) name = "file"
    if (name.length > 120) {
      val ext = name.substringAfterLast('.', "")
      name = if (ext.isNotEmpty() && ext.length <= 10) name.take(110 - ext.length) + "." + ext else name.take(120)
    }
    return name
  }

  /** A clean name and type. An app always looks like one: ending in .apk and typed as an app. */
  fun honest(rawName: String, rawMime: String): Pair<String, String> {
    val name = cleanName(rawName)
    val named = name.endsWith(".apk", ignoreCase = true)
    if (!named && !rawMime.contains("android.package-archive", ignoreCase = true)) return name to rawMime
    return (if (named) name else "$name.apk") to APP_FILE_MIME
  }

  /**
   * A new file in the phone's shared storage, where the Gallery, Music and
   * Files apps show it: photos in Pictures/Connect Share, videos in
   * Movies/Connect Share, audio in Music/Connect Share, the rest in
   * Download/Connect Share.
   */
  fun create(context: Context, rawName: String, rawMime: String): SavedFile {
    val (name, givenMime) = honest(rawName, rawMime)
    val mime = givenMime.takeIf { it.contains('/') && it != "application/octet-stream" } ?: mimeOf(name) ?: "application/octet-stream"
    if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.Q) {
      val resolver = context.contentResolver
      val (collection, dir) = when {
        mime.startsWith("image/") -> MediaStore.Images.Media.getContentUri(MediaStore.VOLUME_EXTERNAL_PRIMARY) to Environment.DIRECTORY_PICTURES
        mime.startsWith("video/") -> MediaStore.Video.Media.getContentUri(MediaStore.VOLUME_EXTERNAL_PRIMARY) to Environment.DIRECTORY_MOVIES
        mime.startsWith("audio/") -> MediaStore.Audio.Media.getContentUri(MediaStore.VOLUME_EXTERNAL_PRIMARY) to Environment.DIRECTORY_MUSIC
        else -> MediaStore.Downloads.getContentUri(MediaStore.VOLUME_EXTERNAL_PRIMARY) to Environment.DIRECTORY_DOWNLOADS
      }
      fun insert(target: Uri, folder: String): Uri? = try {
        resolver.insert(target, ContentValues().apply {
          put(MediaStore.MediaColumns.DISPLAY_NAME, name)
          put(MediaStore.MediaColumns.MIME_TYPE, mime)
          put(MediaStore.MediaColumns.RELATIVE_PATH, "$folder/$FOLDER")
          put(MediaStore.MediaColumns.IS_PENDING, 1)
        })
      } catch (_: Exception) {
        null
      }
      // A type the media collection refuses still fits in Download.
      val uri = insert(collection, dir)
        ?: insert(MediaStore.Downloads.getContentUri(MediaStore.VOLUME_EXTERNAL_PRIMARY), Environment.DIRECTORY_DOWNLOADS)
        ?: throw IllegalStateException("No room for $name")
      val stream = resolver.openOutputStream(uri, "w") ?: throw IllegalStateException("Cannot write $name")
      return SavedFile(uri, stream, true, null)
    }
    // Android 9 and older: the public Download folder (needs the storage
    // permission), else the app's own folder.
    @Suppress("DEPRECATION")
    val publicDir = File(Environment.getExternalStoragePublicDirectory(Environment.DIRECTORY_DOWNLOADS), FOLDER)
    val dir = if ((publicDir.exists() || publicDir.mkdirs()) && publicDir.canWrite()) publicDir
      else File(context.getExternalFilesDir(Environment.DIRECTORY_DOWNLOADS) ?: context.filesDir, FOLDER).apply { mkdirs() }
    var file = File(dir, name)
    var n = 1
    val base = name.substringBeforeLast('.', name)
    val ext = name.substringAfterLast('.', "")
    while (file.exists()) {
      file = File(dir, if (ext.isNotEmpty() && ext != name) "$base ($n).$ext" else "$name ($n)")
      n += 1
    }
    return SavedFile(Uri.fromFile(file), FileOutputStream(file), false, file.absolutePath)
  }

  /** A small JPEG of a photo or video, or null. */
  fun thumbnail(context: Context, uriString: String, size: Int): String? {
    val uri = parse(uriString)
    val dir = File(context.cacheDir, "share-thumbs").apply { mkdirs() }
    val out = File(dir, "${(uriString.hashCode().toLong() and 0xffffffffL)}_$size.jpg")
    if (out.exists() && out.length() > 0) return Uri.fromFile(out).toString()
    val bitmap: Bitmap? = try {
      if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.Q && uri.scheme == ContentResolver.SCHEME_CONTENT) {
        context.contentResolver.loadThumbnail(uri, Size(size, size), null)
      } else {
        val mime = describe(context, uriString).mime
        if (mime.startsWith("video/")) {
          val retriever = MediaMetadataRetriever()
          try {
            retriever.setDataSource(context, uri)
            retriever.getFrameAtTime(1_000_000)?.let { scale(it, size) }
          } finally {
            try { retriever.release() } catch (_: Exception) {}
          }
        } else {
          val bounds = BitmapFactory.Options().apply { inJustDecodeBounds = true }
          open(context, uriString).use { BitmapFactory.decodeStream(it, null, bounds) }
          var sample = 1
          while (bounds.outWidth / (sample * 2) >= size && bounds.outHeight / (sample * 2) >= size) sample *= 2
          open(context, uriString).use { BitmapFactory.decodeStream(it, null, BitmapFactory.Options().apply { inSampleSize = sample }) }
        }
      }
    } catch (_: Exception) {
      null
    }
    bitmap ?: return null
    return try {
      FileOutputStream(out).use { bitmap.compress(Bitmap.CompressFormat.JPEG, 82, it) }
      Uri.fromFile(out).toString()
    } catch (_: Exception) {
      null
    }
  }

  private fun scale(bitmap: Bitmap, size: Int): Bitmap {
    val ratio = size.toFloat() / maxOf(bitmap.width, bitmap.height)
    if (ratio >= 1f) return bitmap
    return Bitmap.createScaledBitmap(bitmap, (bitmap.width * ratio).toInt().coerceAtLeast(1), (bitmap.height * ratio).toInt().coerceAtLeast(1), true)
  }

  /** An Android app (.apk), whatever the sender called its type. */
  fun isAppFile(context: Context, uriString: String, mime: String?): Boolean {
    if (mime == APP_FILE_MIME) return true
    if (Uri.decode(uriString).substringBefore('?').lowercase().endsWith(".apk")) return true
    return try {
      context.contentResolver.getType(parse(uriString)) == APP_FILE_MIME
    } catch (_: Exception) {
      false
    }
  }

  fun openIntent(uriString: String, mime: String?): Intent {
    val uri = parse(uriString)
    return Intent(Intent.ACTION_VIEW).apply {
      setDataAndType(uri, mime?.takeIf { it.contains('/') } ?: "*/*")
      addFlags(Intent.FLAG_GRANT_READ_URI_PERMISSION or Intent.FLAG_ACTIVITY_NEW_TASK)
    }
  }
}
