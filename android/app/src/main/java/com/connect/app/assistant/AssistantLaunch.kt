package com.connect.app.assistant

import android.content.Context
import android.content.Intent
import android.net.Uri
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

  /** The Notes, Health, Ludo and Music widgets: these open a screen, not the assistant. */
  const val NOTES = "notes"
  const val NOTE = "note"
  const val HEALTH = "health"
  const val LUDO = "ludo"
  const val MUSIC = "music"
  private val ALL = setOf(ASK, VOICE, MESSAGE, CALL, UPDATES, TASKS, NOTES, NOTE, HEALTH, LUDO, MUSIC)

  /** A note or game id, or a fixed word such as "plan": never free text. */
  private val PART = Regex("^[A-Za-z0-9_-]{1,64}$")

  private const val ACTION = "com.connect.app.assistant."

  /** Someone who unlocks or signs in later than this has moved on. */
  private const val MAX_AGE_MS = 5 * 60_000L

  private var waiting: String? = null
  private var since = 0L

  /** Told when a tap comes in while the app runs. */
  @Volatile
  var listener: (() -> Unit)? = null

  /** [parts]: at most two, such as a game and a seat; the app gets "ludo/<game>/<seat>". */
  fun intent(context: Context, launch: String, vararg parts: String): Intent =
    Intent(context, MainActivity::class.java)
      .setAction(ACTION + launch)
      .apply { if (parts.isNotEmpty()) data = Uri.parse("connect-assistant://open/" + parts.joinToString("/")) }
      .addFlags(Intent.FLAG_ACTIVITY_NEW_TASK)

  /**
   * Called from MainActivity for every intent. [restored]: Android made the
   * activity again with the intent it was first opened with, which was used
   * already. The same goes for an app reopened from the recent apps.
   */
  fun onIntent(intent: Intent?, restored: Boolean = false) {
    val launch = intent?.action?.takeIf { it.startsWith(ACTION) }?.removePrefix(ACTION) ?: return
    val parts = try {
      intent.data?.takeIf { it.scheme == "connect-assistant" && it.host == "open" }?.pathSegments.orEmpty()
    } catch (_: Exception) {
      emptyList()
    }
    intent.action = Intent.ACTION_MAIN
    intent.data = null
    if (restored || intent.flags and Intent.FLAG_ACTIVITY_LAUNCHED_FROM_HISTORY != 0) return
    if (launch !in ALL || parts.size > 2 || parts.any { !PART.matches(it) }) return
    synchronized(this) {
      waiting = (listOf(launch) + parts).joinToString("/")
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

  private var carried: String? = null
  private var carriedSince = 0L

  /**
   * Opens the app's assistant with what the person wrote or said in the ask
   * window on the home screen ([AssistantSheetActivity]). The words stay in
   * this process and never travel in the intent, so no other app can put
   * words into the assistant.
   */
  fun handOver(context: Context, text: String) {
    synchronized(this) {
      carried = text.trim().take(MAX_CARRIED).ifEmpty { null }
      carriedSince = SystemClock.elapsedRealtime()
    }
    context.startActivity(intent(context, ASK))
  }

  /** What came along from the ask window, once. */
  @Synchronized
  fun takeText(): String? {
    val text = carried
    carried = null
    return text?.takeIf { SystemClock.elapsedRealtime() - carriedSince <= MAX_AGE_MS }
  }

  private const val MAX_CARRIED = 2000
}
