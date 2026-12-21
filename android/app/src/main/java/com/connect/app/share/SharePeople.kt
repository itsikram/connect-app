package com.connect.app.share

import android.content.Context
import android.content.Intent
import android.util.Log
import androidx.core.app.Person as ChatPerson
import androidx.core.content.pm.ShortcutInfoCompat
import androidx.core.content.pm.ShortcutManagerCompat
import androidx.core.graphics.drawable.IconCompat
import com.connect.app.AccountStore
import com.connect.app.MainActivity
import com.connect.app.NotificationAvatar
import com.connect.app.R

/**
 * Recent chats as people in Android's share sheet (res/xml/shortcuts.xml).
 * They use the same shortcut ids as chat notifications
 * (ConversationNotifications.kt), so a person is never listed twice.
 */
object SharePeople {
  private const val TAG = "SharePeople"
  private const val PREFIX = "chat_"

  /** The category in res/xml/shortcuts.xml. */
  const val CATEGORY = "com.connect.app.category.CHAT"

  class Person(val id: String, val name: String, val image: String?)

  /** Conversations of different accounts with the same person stay apart. */
  fun shortcutId(context: Context, personId: String, accountId: String?): String =
    if (!accountId.isNullOrBlank() && AccountStore.hasSeveral(context)) "$PREFIX${personId}_$accountId"
    else "$PREFIX$personId"

  /** Person and account ("" when not in the id) of a shortcut id made above. */
  fun parse(shortcutId: String?): Pair<String, String>? {
    if (shortcutId == null || !shortcutId.startsWith(PREFIX)) return null
    val parts = shortcutId.removePrefix(PREFIX).split('_')
    if (parts[0].isBlank()) return null
    return parts[0] to parts.getOrElse(1) { "" }
  }

  /** Blocking (loads photos): call off the main thread. */
  @Synchronized
  fun publish(context: Context, people: List<Person>, accountId: String) {
    try {
      val max = ShortcutManagerCompat.getMaxShortcutCountPerActivity(context)
      val shortcuts = people.take(max).mapIndexed { rank, person ->
        val icon = NotificationAvatar.load(person.image)?.let { IconCompat.createWithBitmap(it) }
          ?: IconCompat.createWithResource(context, R.mipmap.ic_launcher)
        ShortcutInfoCompat.Builder(context, shortcutId(context, person.id, accountId))
          .setShortLabel(person.name.ifBlank { "Chat" })
          .setLongLived(true)
          .setRank(rank)
          .setCategories(setOf(CATEGORY))
          .setPerson(ChatPerson.Builder().setKey(person.id).setName(person.name).setIcon(icon).build())
          .setIcon(icon)
          .setIntent(Intent(context, MainActivity::class.java).setAction(Intent.ACTION_VIEW))
          // They are for sharing, not for the menu of the app's icon.
          .setExcludedFromSurfaces(ShortcutInfoCompat.SURFACE_LAUNCHER)
          .build()
      }
      // Replaces the previous ones, also those of an account no longer in use.
      ShortcutManagerCompat.setDynamicShortcuts(context, shortcuts)
    } catch (e: Exception) {
      Log.w(TAG, "Could not publish people for the share sheet", e)
    }
  }
}
