package com.connect.app

import android.app.NotificationChannel
import android.app.NotificationManager
import android.content.Context
import android.media.AudioAttributes
import android.net.Uri
import android.os.Build

/**
 * Message sounds picked per connection (chat → User info → Sounds). Android 8+
 * takes a notification's sound from its channel, so each sound has a channel
 * (`messages_snd_<id>_v1`, sound res/raw/msg_<id>.wav) plus one silent
 * channel. The server puts chats from that person on it (connectSounds.js);
 * the JS app creates the same channels in configureNotificationsChannel.
 */
object MessageSoundChannels {
  const val SILENT_CHANNEL_ID = "messages_silent_v1"
  private val SOUND_IDS = setOf("chime", "ping", "pop", "bell", "bubble")
  private val CHANNEL_PATTERN = Regex("^messages_snd_([a-z]+)_v1$")

  fun ensureAll(context: Context) {
    SOUND_IDS.forEach { ensure(context, "messages_snd_${it}_v1") }
    ensure(context, SILENT_CHANNEL_ID)
  }

  /** The sound id in a per-sound channel id, or null for any other channel. */
  fun soundIdOf(channelId: String?): String? {
    val id = channelId?.let { CHANNEL_PATTERN.find(it)?.groupValues?.get(1) } ?: return null
    return if (id in SOUND_IDS) id else null
  }

  /** res/raw/msg_<id> for a per-sound channel, or null. */
  fun soundUri(context: Context, channelId: String?): Uri? {
    val id = soundIdOf(channelId) ?: return null
    val resId = context.resources.getIdentifier("msg_$id", "raw", context.packageName)
    return if (resId != 0) Uri.parse("android.resource://${context.packageName}/$resId") else null
  }

  /**
   * Creates [channelId] when it is one of these channels and missing.
   * @return true when it is one of them (and now exists).
   */
  fun ensure(context: Context, channelId: String?): Boolean {
    if (channelId == null) return false
    val isSilent = channelId == SILENT_CHANNEL_ID
    val uri = if (isSilent) null else soundUri(context, channelId)
    if (!isSilent && uri == null) return false
    if (Build.VERSION.SDK_INT < Build.VERSION_CODES.O) return true

    val manager = context.getSystemService(NotificationManager::class.java) ?: return false
    if (manager.getNotificationChannel(channelId) != null) return true
    val name = if (isSilent) "Chat messages (silent)" else "Chat messages (${soundIdOf(channelId)} sound)"
    manager.createNotificationChannel(
      NotificationChannel(channelId, name, NotificationManager.IMPORTANCE_HIGH).apply {
        description = "Messages from people you gave this sound"
        if (isSilent) {
          setSound(null, null)
          enableVibration(false)
        } else {
          setSound(
            uri,
            AudioAttributes.Builder()
              .setUsage(AudioAttributes.USAGE_NOTIFICATION)
              .setContentType(AudioAttributes.CONTENT_TYPE_SONIFICATION)
              .build()
          )
          enableVibration(true)
        }
      }
    )
    return true
  }
}
