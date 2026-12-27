package com.connect.app

import android.content.Context
import android.content.Intent
import java.security.MessageDigest
import java.util.UUID

/**
 * Any app can start [MainActivity], with anything in its intent: "this call
 * was accepted", for one. What answers a call, joins a walkie-talkie or
 * switches accounts therefore counts only with a secret that this
 * installation made up for itself.
 */
object OwnIntent {
  private const val PREFS = "own_intent"
  private const val EXTRA = "connectKey"

  @Volatile private var secret: String? = null

  @Synchronized
  private fun secret(context: Context): String = secret ?: run {
    val prefs = context.applicationContext.getSharedPreferences(PREFS, Context.MODE_PRIVATE)
    val value = prefs.getString(EXTRA, null)
      // commit(): a notification made now must still be right after a restart.
      ?: (UUID.randomUUID().toString()).also { prefs.edit().putString(EXTRA, it).commit() }
    value.also { secret = it }
  }

  @JvmStatic
  fun sign(context: Context, intent: Intent): Intent = intent.putExtra(EXTRA, secret(context))

  fun isOurs(context: Context, intent: Intent?): Boolean {
    val given = try {
      intent?.getStringExtra(EXTRA)
    } catch (_: RuntimeException) {
      null // an intent with something in it that can't be read
    } ?: return false
    return MessageDigest.isEqual(given.toByteArray(), secret(context).toByteArray())
  }
}
