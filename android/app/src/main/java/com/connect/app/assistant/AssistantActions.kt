package com.connect.app.assistant

import android.app.AlarmManager
import android.app.PendingIntent
import android.appwidget.AppWidgetManager
import android.content.BroadcastReceiver
import android.content.BroadcastReceiver.PendingResult
import android.content.ComponentName
import android.content.Context
import android.content.Intent
import android.net.Uri
import android.os.SystemClock
import android.util.Log
import kotlin.concurrent.thread

/**
 * The buttons of the widgets that work without the app: show the tasks or the
 * notifications in the Connect AI widget itself, tick a task, load a widget
 * again, a glass of water more.
 *
 * Only the widgets send these (the receiver is not exported), and an intent
 * names a list, a widget, a task id or an amount, never text.
 */
class AssistantActions : BroadcastReceiver() {
  override fun onReceive(context: Context, intent: Intent?) {
    val app = context.applicationContext
    val what = intent?.data?.lastPathSegment.orEmpty()
    when (intent?.action) {
      ACTION_SHOW -> {
        AssistantData.show(app, what)
        if (AssistantData.mode(app) == AssistantData.HOME) {
          planned(app)
          AssistantWidget.refresh(app)
        } else {
          load(app, goAsync())
        }
      }
      ACTION_REFRESH -> load(app, goAsync())
      ACTION_BOARD -> loadBoard(app, what, goAsync())
      ACTION_TICK -> loadAll(app, goAsync())
      ACTION_WATER -> {
        val ml = what.toIntOrNull()?.takeIf { it in 1..1000 } ?: return
        if (!AssistantData.canShowLists(app)) return
        AssistantBoards.bumpWater(app, ml)
        AssistantWidget.refresh(app)
        work(goAsync()) {
          AssistantBoards.addWater(app, ml)
          AssistantBoards.load(app, AssistantBoards.HEALTH)
          AssistantWidget.refresh(app)
        }
      }
      ACTION_DONE -> {
        if (what.isEmpty()) return
        AssistantData.forgetTask(app, what)
        AssistantWidget.refresh(app)
        work(goAsync()) {
          AssistantData.finishTask(app, what)
          AssistantData.load(app, AssistantData.TASKS)
          AssistantWidget.refresh(app)
        }
      }
    }
  }

  companion object {
    private const val TAG = "ConnectAssistant"
    private const val ACTION_SHOW = "com.connect.app.assistant.SHOW"
    private const val ACTION_REFRESH = "com.connect.app.assistant.REFRESH"
    private const val ACTION_DONE = "com.connect.app.assistant.DONE"
    private const val ACTION_BOARD = "com.connect.app.assistant.BOARD"
    private const val ACTION_WATER = "com.connect.app.assistant.WATER"
    private const val ACTION_TICK = "com.connect.app.assistant.TICK"

    /** A list on the home screen is not older than this while the phone is in use. */
    private const val FRESH_MS = 30 * 60_000L

    private fun intent(context: Context, action: String, what: String) =
      Intent(context, AssistantActions::class.java)
        .setAction(action)
        // Two buttons of one kind differ in this; extras would not tell them apart.
        .setData(Uri.parse("connect-assistant://widget/$what"))

    private fun pending(context: Context, action: String, what: String): PendingIntent =
      PendingIntent.getBroadcast(
        context,
        0,
        intent(context, action, what),
        PendingIntent.FLAG_UPDATE_CURRENT or PendingIntent.FLAG_IMMUTABLE,
      )

    /** [mode]: one of the lists, or [AssistantData.HOME] for the shortcuts. */
    fun show(context: Context, mode: String) = pending(context, ACTION_SHOW, mode)

    fun refresh(context: Context) = pending(context, ACTION_REFRESH, "now")

    fun done(context: Context, taskId: String) = pending(context, ACTION_DONE, taskId)

    /** Loads the Notes, Health or Ludo widget again ([AssistantBoards.ALL]). */
    fun board(context: Context, name: String) = pending(context, ACTION_BOARD, name)

    fun water(context: Context, ml: Int) = pending(context, ACTION_WATER, ml.toString())

    /** Keeps the app's process alive until [job] is over; [pending] is null outside a broadcast. */
    private fun work(pending: PendingResult?, job: () -> Unit) {
      thread {
        try {
          job()
        } catch (e: Exception) {
          Log.w(TAG, "A widget button did not finish", e)
        } finally {
          try {
            pending?.finish()
          } catch (_: Exception) {
            // Android gave up on the broadcast already.
          }
        }
      }
    }

    /** Draws "loading", asks the server for the list on show, and draws it. */
    fun load(context: Context, pending: PendingResult?) {
      val mode = AssistantData.mode(context)
      if (mode == AssistantData.HOME || !hasPanel(context)) {
        planned(context)
        pending?.finish()
        return
      }
      AssistantData.loadingStarted(context)
      AssistantWidget.refresh(context)
      planned(context)
      work(pending) {
        AssistantData.load(context, mode)
        AssistantWidget.refresh(context)
      }
    }

    /** Loads the list on show again when it is old. For Android's own redraws. */
    fun loadIfOld(context: Context, pending: () -> PendingResult?) {
      val page = AssistantData.page(context)
      if (page.mode == AssistantData.HOME || page.loading) return
      if (System.currentTimeMillis() - page.loadedAt in 0 until FRESH_MS) return
      load(context, pending())
    }

    private val BOARDS = mapOf(
      AssistantBoards.NOTES to AssistantNotesWidget::class.java,
      AssistantBoards.HEALTH to AssistantHealthWidget::class.java,
      AssistantBoards.LUDO to AssistantLudoWidget::class.java,
    )

    private fun onHomeScreen(context: Context, widget: Class<*>): Boolean =
      AppWidgetManager.getInstance(context)?.getAppWidgetIds(ComponentName(context, widget))?.isNotEmpty() == true

    /** The Notes, Health and Ludo widgets that are on the home screen. */
    private fun boardsOnShow(context: Context): List<String> =
      BOARDS.filter { onHomeScreen(context, it.value) }.keys.toList()

    private fun listOnShow(context: Context) =
      AssistantData.mode(context) != AssistantData.HOME && hasPanel(context)

    /** Draws "loading", asks the server for one of the Notes, Health and Ludo widgets, and draws it. */
    fun loadBoard(context: Context, name: String, pending: PendingResult?) {
      if (name !in AssistantBoards.ALL || !AssistantData.canShowLists(context)) {
        AssistantWidget.refresh(context)
        pending?.finish()
        return
      }
      AssistantBoards.loadingStarted(context, name)
      AssistantWidget.refresh(context)
      planned(context)
      work(pending) {
        AssistantBoards.load(context, name)
        AssistantWidget.refresh(context)
      }
    }

    /** For Android's own redraws: loads it when what is kept is old, or nothing. */
    fun loadBoardIfOld(context: Context, name: String, pending: () -> PendingResult?) {
      if (!AssistantData.canShowLists(context)) return
      val state = AssistantBoards.board(context, name)
      if (state.loading || System.currentTimeMillis() - state.loadedAt in 0 until FRESH_MS) return
      loadBoard(context, name, pending())
    }

    /**
     * Everything that is on the home screen, loaded again without "loading" in
     * between: every half hour, and when the app says something changed.
     */
    fun loadAll(context: Context, pending: PendingResult?) {
      val list = listOnShow(context)
      val boards = if (AssistantData.canShowLists(context)) boardsOnShow(context) else emptyList()
      planned(context)
      if (!list && boards.isEmpty()) {
        AssistantWidget.refresh(context)
        pending?.finish()
        return
      }
      work(pending) {
        if (list) AssistantData.load(context, AssistantData.mode(context))
        boards.forEach { AssistantBoards.load(context, it) }
        AssistantWidget.refresh(context)
      }
    }

    /**
     * While a widget shows something of the server's, it is loaded again every
     * half hour, but only when the phone is awake anyway: this never wakes it.
     * Call it when what is on the home screen changed.
     */
    fun planned(context: Context) {
      try {
        val alarms = context.getSystemService(Context.ALARM_SERVICE) as? AlarmManager ?: return
        val again = pending(context, ACTION_TICK, "tick")
        if (listOnShow(context) || boardsOnShow(context).isNotEmpty()) {
          alarms.setInexactRepeating(
            AlarmManager.ELAPSED_REALTIME,
            SystemClock.elapsedRealtime() + FRESH_MS,
            FRESH_MS,
            again,
          )
        } else {
          alarms.cancel(again)
        }
      } catch (e: Exception) {
        Log.w(TAG, "Could not plan the next load", e)
      }
    }

    private fun hasPanel(context: Context): Boolean = onHomeScreen(context, AssistantPanelWidget::class.java)

    /** The last Connect AI widget was taken off the home screen. */
    fun stop(context: Context) = planned(context)
  }
}
