package com.connect.app.bugreport

import android.graphics.Bitmap
import android.graphics.BitmapFactory
import android.graphics.Matrix
import android.media.ExifInterface
import java.io.IOException

/** A picture from the gallery, with the turn a camera only notes down really done. */
object ChosenPicture {
  private const val MAX_SIDE = 2400

  fun read(path: String): Bitmap {
    val bounds = BitmapFactory.Options().apply { inJustDecodeBounds = true }
    BitmapFactory.decodeFile(path, bounds)
    val longest = maxOf(bounds.outWidth, bounds.outHeight)
    if (longest <= 0) throw IOException("The picture could not be read")
    var sample = 1
    while (longest / (sample * 2) >= MAX_SIDE) sample *= 2
    val picture = BitmapFactory.decodeFile(path, BitmapFactory.Options().apply { inSampleSize = sample })
      ?: throw IOException("The picture could not be read")

    val change = Matrix()
    val scale = MAX_SIDE / maxOf(picture.width, picture.height).toFloat()
    if (scale < 1) change.postScale(scale, scale)
    when (orientation(path)) {
      ExifInterface.ORIENTATION_ROTATE_90 -> change.postRotate(90f)
      ExifInterface.ORIENTATION_ROTATE_180 -> change.postRotate(180f)
      ExifInterface.ORIENTATION_ROTATE_270 -> change.postRotate(270f)
    }
    if (change.isIdentity) return picture
    val turned = Bitmap.createBitmap(picture, 0, 0, picture.width, picture.height, change, true)
    if (turned !== picture) picture.recycle()
    return turned
  }

  private fun orientation(path: String): Int =
    try {
      ExifInterface(path).getAttributeInt(ExifInterface.TAG_ORIENTATION, ExifInterface.ORIENTATION_NORMAL)
    } catch (e: IOException) {
      // Kinds of pictures that carry no such note.
      ExifInterface.ORIENTATION_NORMAL
    }
}
