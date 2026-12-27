package com.connect.app.assistant

import android.content.Context
import android.content.Intent
import android.os.SystemClock
import com.connect.app.MainActivity

/**
 * A tap on a Connect AI widget, kept until the app can open the assistant:
 * React Native may still be starting, or the app may be locked or signed out.
 *
 * Any app can start MainActivity, so an intent only ever names one of [ALL].
 * What each one says to the assistant is in the app itself
 * (src/lib/assistantWidget.ts); text from an intent never gets there.
 */
object AssistantLaunch {
  const val ASK = "ask"
  const val VOICE = "voice"
  const val MESSAGE = "message"
  const val CALL = "call"
  const val UPDATES = "updates"
  const val TASKS = "tasks"
  private val ALL = setOf(ASK, VOICE, MESSAGE, CALL, UPDATES, TASKS)

  private const val ACTION = "com.connect.app.assistant."

  /** Someone who unlocks or signs in later than this has moved on. */
  private const val MAX_AGE_MS = 5 * 60_000L

  private var waiting: String? = null
  private var since = 0L

  /** Told when a tap comes in while the app runs. */
  @Volatile
  var listener: (() -> Unit)? = null

  fun intent(context: Context, launch: String): Intent =
    Intent(context, MainActivity::class.java)
      .setAction(ACTION + launch)
      .addFlags(Intent.FLAG_ACTIVITY_NEW_TASK)

  /**
   * Called from MainActivity for every intent. [restored]: Android made the
   * activity again with the intent it was first opened with, which was used
   * already. The same goes for an app reopened from the recent apps.
   */
  fun onIntent(intent: Intent?, restored: Boolean = false) {
    val launch = intent?.action?.takeIf { it.startsWith(ACTION) }?.removePrefix(ACTION) ?: return
    intent.action = Intent.ACTION_MAIN
    if (restored || intent.flags and Intent.FLAG_ACTIVITY_LAUNCHED_FROM_HISTORY != 0) return
    if (launch !in ALL) return
    synchronized(this) {
      waiting = launch
      since = SystemClock.elapsedRealtime()
    }
    listener?.invoke()
  }

  /** The tap that waits, once. */
  @Synchronized
  fun take(): String? {
    val launch = waiting
    waiting = null
    return launch?.takeIf { SystemClock.elapsedRealtime() - since <= MAX_AGE_MS }
  }
}
