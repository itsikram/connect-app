package com.connect.app

import android.app.Notification
import android.content.Context
import android.util.Log
import androidx.core.app.NotificationCompat
import org.json.JSONObject

/**
 * The accounts signed in on this phone, as the app last saved them
 * (src/lib/accountVault.ts). The phone gets the pushes of all of them, each
 * saying whose it is in `accountId` (a profile id), and they are dealt with
 * here while the app is closed or shows another account.
 */
object AccountStore {
  private const val TAG = "AccountStore"
  private const val PREFS = "connect_accounts"
  private const val KEY_ACCOUNTS = "accounts"
  private const val KEY_PENDING_OPEN = "pending_open"

  private fun prefs(context: Context) =
    context.applicationContext.getSharedPreferences(PREFS, Context.MODE_PRIVATE)

  /** [json]: {"active": id, "api": url, "accounts": {id: {"name", "token"}}} */
  fun save(context: Context, json: String) {
    prefs(context).edit().putString(KEY_ACCOUNTS, json).apply()
  }

  /** Null until an app version that knows several accounts has been opened. */
  private fun read(context: Context): JSONObject? = try {
    prefs(context).getString(KEY_ACCOUNTS, null)?.let { JSONObject(it) }
  } catch (_: Exception) {
    null
  }

  private fun accountIn(stored: JSONObject?, accountId: String?): JSONObject? =
    if (accountId.isNullOrBlank()) null
    else stored?.optJSONObject("accounts")?.optJSONObject(accountId)

  /**
   * The name of the account [accountId] belongs to when that is signed in here
   * but not the one in use. Null for the one in use, which is handled as if it
   * were the only one.
   */
  fun otherAccountName(context: Context, accountId: String?): String? {
    val stored = read(context)
    val account = accountIn(stored, accountId) ?: return null
    if (stored?.optString("active") == accountId) return null
    return account.optString("name").ifBlank { "another account" }
  }

  fun isOther(context: Context, accountId: String?): Boolean =
    otherAccountName(context, accountId) != null

  /**
   * A push for an account that was logged out of here while the server could
   * not be told: nobody on this phone should see it. Only said when the
   * account in use is known, so a push is never dropped by mistake.
   */
  fun isLoggedOut(context: Context, accountId: String?): Boolean {
    if (accountId.isNullOrBlank()) return false
    val stored = read(context)
    return accountIn(stored, stored?.optString("active")) != null &&
      accountIn(stored, accountId) == null
  }

  /** Conversations of different accounts with the same person stay apart. */
  fun hasSeveral(context: Context): Boolean =
    (read(context)?.optJSONObject("accounts")?.length() ?: 0) > 1

  /** The session to answer the server with, for the account a push is for. */
  fun tokenFor(context: Context, accountId: String?): String {
    val stored = read(context)
    val token = accountIn(stored, accountId)?.optString("token").orEmpty()
    if (token.isNotBlank()) return token
    val isInUse = accountId.isNullOrBlank() || stored == null || stored.optString("active") == accountId
    return if (isInUse) IncomingCallStore.authToken(context) else ""
  }

  fun apiBaseUrl(context: Context): String =
    IncomingCallStore.apiBaseUrl(context).ifBlank { read(context)?.optString("api").orEmpty() }

  /** The profile id of the account in use; empty when this phone does not know it. */
  fun activeId(context: Context): String = read(context)?.optString("active").orEmpty()

  /** [notification] saying which account it is for, when that is not the one in use. */
  fun label(context: Context, notification: Notification, accountId: String?): Notification {
    val name = otherAccountName(context, accountId) ?: return notification
    return try {
      NotificationCompat.Builder(context, notification).setSubText(name).build()
    } catch (e: Exception) {
      Log.w(TAG, "Showing the notification without its account", e)
      notification
    }
  }

  /** A tapped notification of another account: the app opens that account for it. */
  fun savePendingOpen(context: Context, data: Map<String, String>) {
    prefs(context).edit().putString(KEY_PENDING_OPEN, JSONObject(data).toString()).apply()
  }

  fun consumePendingOpen(context: Context): String? {
    val json = prefs(context).getString(KEY_PENDING_OPEN, null) ?: return null
    prefs(context).edit().remove(KEY_PENDING_OPEN).apply()
    return json
  }
}
