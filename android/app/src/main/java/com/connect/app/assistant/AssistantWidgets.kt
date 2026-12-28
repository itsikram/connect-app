package com.connect.app.assistant

import android.app.PendingIntent
import android.appwidget.AppWidgetManager
import android.appwidget.AppWidgetProvider
import android.content.ComponentName
import android.content.Context
import android.content.res.Configuration
import android.os.Build
import android.os.Bundle
import android.util.SizeF
import android.view.View
import android.widget.RemoteViews
import com.connect.app.R
import java.text.NumberFormat
import java.util.Locale

/**
 * Connect's widgets for the home screen. Here: the Connect AI ones, an ask
 * bar, the assistant with its shortcuts, and one that starts listening at
 * once. Notes, Health, Ludo and Music are in AssistantBoardWidgets.kt.
 *
 * They work without the app. Asking and talking open a small window over the
 * home screen ([AssistantSheetActivity]); "My tasks" and "What's new" show
 * their list in the widget itself ([AssistantActions], [AssistantData]). Only
 * "Message" and "Call" open the app, through [AssistantLaunch], and so does
 * everything else while nobody is signed in.
 *
 * A home screen is seen by others: with App Lock on, the lists stay in the app.
 *
 * The iPhone has the same widgets: modules/connect-assistant-widget.
 */
abstract class AssistantWidget : AppWidgetProvider() {
  /** From this many dp wide and high, this layout. The first is the smallest. */
  protected abstract val layouts: List<Size>

  /** [rows]: how many lines of a list fit. */
  protected class Size(val width: Int, val height: Int, val layout: Int, val rows: Int = 0)

  /** The sizes to choose from right now. */
  protected open fun sizes(context: Context): List<Size> = layouts

  override fun onUpdate(context: Context, manager: AppWidgetManager, ids: IntArray) = draw(context, manager, ids)

  internal fun draw(context: Context, manager: AppWidgetManager, ids: IntArray) {
    ids.forEach { manager.updateAppWidget(it, views(context, manager.getAppWidgetOptions(it))) }
  }

  override fun onAppWidgetOptionsChanged(
    context: Context,
    manager: AppWidgetManager,
    id: Int,
    options: Bundle,
  ) {
    // Since Android 12 the home screen picks the layout itself.
    if (Build.VERSION.SDK_INT < Build.VERSION_CODES.S) manager.updateAppWidget(id, views(context, options))
  }

  private fun views(context: Context, options: Bundle): RemoteViews {
    val words = AssistantWords.of(context)
    val sizes = sizes(context)
    if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.S) {
      return RemoteViews(
        sizes.associate { SizeF(it.width.toFloat(), it.height.toFloat()) to fill(context, words, it) },
      )
    }
    // Upright the widget is as narrow and as high as it gets, on its side the other way round.
    val upright = sizeFor(
      sizes,
      options.getInt(AppWidgetManager.OPTION_APPWIDGET_MIN_WIDTH),
      options.getInt(AppWidgetManager.OPTION_APPWIDGET_MAX_HEIGHT),
    )
    val sideways = sizeFor(
      sizes,
      options.getInt(AppWidgetManager.OPTION_APPWIDGET_MAX_WIDTH),
      options.getInt(AppWidgetManager.OPTION_APPWIDGET_MIN_HEIGHT),
    )
    if (upright === sideways) return fill(context, words, upright)
    return RemoteViews(fill(context, words, sideways), fill(context, words, upright))
  }

  /** Some home screens tell no size at all (0): then the layout it is added with. */
  private fun sizeFor(sizes: List<Size>, width: Int, height: Int): Size =
    if (width <= 0 || height <= 0) {
      sizes.firstOrNull { it.layout == initialLayout } ?: sizes[minOf(2, sizes.lastIndex)]
    } else {
      sizes.lastOrNull { it.width <= width && it.height <= height } ?: sizes.first()
    }

  /** The widget as it is drawn at [width] x [height] dp, in the language of [words]. */
  fun drawn(context: Context, words: Context, width: Int, height: Int): RemoteViews =
    fill(context, words, sizeFor(sizes(context), width, height))

  protected abstract val initialLayout: Int

  /** One size of the widget, as things are now, in the language of [words]. */
  protected open fun fill(context: Context, words: Context, size: Size): RemoteViews =
    if (size.layout == R.layout.assistant_panel_list) list(context, words, size.rows)
    else shortcuts(context, words, size.layout)

  /** Not every layout has all of these; the ones it lacks are skipped. */
  private fun shortcuts(context: Context, words: Context, layout: Int): RemoteViews {
    val views = RemoteViews(context.packageName, layout)
    val long = layout == R.layout.assistant_panel_tall
    fun text(id: Int, word: Int) = views.setTextViewText(id, words.getString(word))

    text(R.id.assistant_hero, R.string.assistant_hero)
    text(R.id.assistant_ask_text, R.string.assistant_ask)
    text(R.id.assistant_talk_text, R.string.assistant_talk)
    text(R.id.assistant_message_text, if (long) R.string.assistant_message_long else R.string.assistant_message)
    text(R.id.assistant_call_text, if (long) R.string.assistant_call_long else R.string.assistant_call)
    text(R.id.assistant_updates_text, if (long) R.string.assistant_updates_long else R.string.assistant_updates)
    text(R.id.assistant_tasks_text, if (long) R.string.assistant_tasks_long else R.string.assistant_tasks)
    views.setContentDescription(R.id.assistant_voice, words.getString(R.string.assistant_talk))

    // Signed out, the app has to open: it shows where to sign in.
    val alone = AssistantData.signedIn(context)
    val lists = AssistantData.canShowLists(context)
    fun ask(launch: String) = if (alone) AssistantSheetActivity.open(context, launch) else app(context, launch)
    fun show(mode: String, launch: String) = if (lists) AssistantActions.show(context, mode) else app(context, launch)

    // Between the buttons: the same as the ask field.
    views.setOnClickPendingIntent(android.R.id.background, ask(background))
    views.setOnClickPendingIntent(R.id.assistant_ask, ask(AssistantLaunch.ASK))
    views.setOnClickPendingIntent(R.id.assistant_voice, ask(AssistantLaunch.VOICE))
    views.setOnClickPendingIntent(R.id.assistant_message, app(context, AssistantLaunch.MESSAGE))
    views.setOnClickPendingIntent(R.id.assistant_call, app(context, AssistantLaunch.CALL))
    views.setOnClickPendingIntent(R.id.assistant_updates, show(AssistantData.UPDATES, AssistantLaunch.UPDATES))
    views.setOnClickPendingIntent(R.id.assistant_tasks, show(AssistantData.TASKS, AssistantLaunch.TASKS))
    return views
  }

  /** The open tasks or the newest notifications, in the widget itself. */
  private fun list(context: Context, words: Context, rows: Int): RemoteViews {
    val page = AssistantData.page(context)
    val tasks = page.mode == AssistantData.TASKS
    val views = RemoteViews(context.packageName, R.layout.assistant_panel_list)
    fun word(id: Int) = words.getString(id)

    val title = word(if (tasks) R.string.assistant_tasks else R.string.assistant_updates)
    val count = NumberFormat.getIntegerInstance(words.resources.configuration.locales[0]).format(page.count)
    views.setTextViewText(R.id.assistant_list_title, if (page.count > 0) "$title · $count" else title)

    // A home screen may draw this over the list it already shows: without
    // this the lines of before would stay above the new ones.
    views.removeAllViews(R.id.assistant_rows)
    val shown = page.items.take(rows)
    for (item in shown) {
      val row = RemoteViews(context.packageName, if (tasks) R.layout.assistant_task_row else R.layout.assistant_update_row)
      row.setTextViewText(R.id.assistant_row_text, item.text)
      if (tasks) {
        row.setContentDescription(R.id.assistant_row_done, word(R.string.assistant_done) + ": " + item.text)
        row.setOnClickPendingIntent(R.id.assistant_row_done, AssistantActions.done(context, item.id))
      } else {
        row.setViewVisibility(R.id.assistant_row_dot, if (item.marked) View.VISIBLE else View.INVISIBLE)
      }
      views.addView(R.id.assistant_rows, row)
    }

    val signedOut = page.problem == AssistantData.SIGNED_OUT
    val note = when {
      shown.isNotEmpty() -> null
      page.loading || (page.loadedAt == 0L && page.problem == null) -> R.string.assistant_loading
      signedOut -> R.string.assistant_sign_in
      page.problem != null -> R.string.assistant_offline
      tasks -> R.string.assistant_tasks_none
      else -> R.string.assistant_updates_none
    }
    views.setViewVisibility(R.id.assistant_rows, if (note == null) View.VISIBLE else View.GONE)
    views.setViewVisibility(R.id.assistant_list_note, if (note == null) View.GONE else View.VISIBLE)
    if (note != null) views.setTextViewText(R.id.assistant_list_note, word(note))
    if (signedOut) views.setOnClickPendingIntent(R.id.assistant_list_note, app(context, AssistantLaunch.ASK))

    views.setViewVisibility(R.id.assistant_refresh, if (page.loading) View.GONE else View.VISIBLE)
    views.setViewVisibility(R.id.assistant_loading, if (page.loading) View.VISIBLE else View.GONE)
    views.setViewVisibility(R.id.assistant_add, if (tasks) View.VISIBLE else View.GONE)
    views.setContentDescription(R.id.assistant_back, word(R.string.assistant_back))
    views.setContentDescription(R.id.assistant_refresh, word(R.string.assistant_refresh))
    views.setContentDescription(R.id.assistant_add, word(R.string.assistant_add_task))
    views.setOnClickPendingIntent(R.id.assistant_back, AssistantActions.show(context, AssistantData.HOME))
    views.setOnClickPendingIntent(R.id.assistant_refresh, AssistantActions.refresh(context))
    views.setOnClickPendingIntent(R.id.assistant_add, AssistantSheetActivity.open(context, AssistantSheetActivity.TASK))
    return views
  }

  /** What a tap on the widget itself does. */
  protected open val background = AssistantLaunch.ASK

  /** Opens the app, which then opens its assistant, or the screen [launch] and [parts] name. */
  protected fun app(context: Context, launch: String, vararg parts: String): PendingIntent =
    PendingIntent.getActivity(
      context,
      0, // The action and the data of the intent are what tell them apart.
      AssistantLaunch.intent(context, launch, *parts),
      PendingIntent.FLAG_UPDATE_CURRENT or PendingIntent.FLAG_IMMUTABLE,
    )

  companion object {
    /** The names the app uses for them (src/lib/assistantWidget.ts). */
    val KINDS: Map<String, Class<out AssistantWidget>> = mapOf(
      "bar" to AssistantBarWidget::class.java,
      "panel" to AssistantPanelWidget::class.java,
      "talk" to AssistantTalkWidget::class.java,
      "notes" to AssistantNotesWidget::class.java,
      "health" to AssistantHealthWidget::class.java,
      "ludo" to AssistantLudoWidget::class.java,
      "music" to AssistantMusicWidget::class.java,
    )

    /** Draws every widget on the home screen again, as things are now. */
    fun refresh(context: Context) {
      val manager = AppWidgetManager.getInstance(context) ?: return
      KINDS.values.forEach { kind ->
        val ids = manager.getAppWidgetIds(ComponentName(context, kind))
        if (ids.isNotEmpty()) kind.getDeclaredConstructor().newInstance().draw(context, manager, ids)
      }
    }
  }
}

class AssistantBarWidget : AssistantWidget() {
  override val initialLayout = R.layout.assistant_bar
  override val layouts = listOf(
    Size(40, 40, R.layout.assistant_bar_narrow),
    Size(240, 40, R.layout.assistant_bar),
  )
}

class AssistantPanelWidget : AssistantWidget() {
  override val initialLayout = R.layout.assistant_panel
  override val layouts = listOf(
    Size(180, 100, R.layout.assistant_panel_short),
    Size(180, 168, R.layout.assistant_panel),
    Size(180, 320, R.layout.assistant_panel_tall),
  )

  /** A list has as many lines as fit under its title. */
  override fun sizes(context: Context): List<Size> {
    val line = when (AssistantData.mode(context)) {
      AssistantData.TASKS -> TASK_LINE
      AssistantData.UPDATES -> UPDATE_LINE
      else -> return layouts
    }
    return (1..MAX_LINES).map { rows ->
      Size(180, if (rows == 1) 100 else LIST_FRAME + rows * line, R.layout.assistant_panel_list, rows)
    }
  }

  override fun onUpdate(context: Context, manager: AppWidgetManager, ids: IntArray) {
    super.onUpdate(context, manager, ids)
    // After a restart of the phone, or a long sleep: the list is old.
    AssistantActions.loadIfOld(context.applicationContext) {
      try {
        goAsync()
      } catch (_: Exception) {
        null
      }
    }
  }

  override fun onDisabled(context: Context) {
    AssistantActions.stop(context.applicationContext)
  }

  private companion object {
    /** dp, as in the layouts: the frame around the lines, a task, a notification. */
    const val LIST_FRAME = 56
    const val TASK_LINE = 40
    const val UPDATE_LINE = 48
    const val MAX_LINES = 8
  }
}

class AssistantTalkWidget : AssistantWidget() {
  override val initialLayout = R.layout.assistant_talk
  override val background = AssistantLaunch.VOICE
  override val layouts = listOf(
    Size(40, 40, R.layout.assistant_talk_round),
    Size(120, 40, R.layout.assistant_talk_row),
    Size(120, 120, R.layout.assistant_talk),
  )
}

/**
 * The language of the widgets: the one chosen in Connect (Settings > Display
 * and sound > Voice language), which the assistant speaks too. The phone's own
 * until the app was opened once.
 */
object AssistantWords {
  private const val PREFS = "connect_assistant_widget"
  private const val KEY_LANGUAGE = "language"

  /** "bn" or "en"; null until the app was opened once. */
  fun language(context: Context): String? = prefs(context).getString(KEY_LANGUAGE, null)

  fun of(context: Context): Context {
    val language = language(context) ?: return context
    val configuration = Configuration(context.resources.configuration)
    configuration.setLocale(Locale.forLanguageTag(language))
    return context.createConfigurationContext(configuration)
  }

  fun set(context: Context, language: String) {
    val prefs = prefs(context)
    if (prefs.getString(KEY_LANGUAGE, null) == language) return
    prefs.edit().putString(KEY_LANGUAGE, language).apply()
    AssistantWidget.refresh(context)
  }

  private fun prefs(context: Context) = context.getSharedPreferences(PREFS, Context.MODE_PRIVATE)
}
