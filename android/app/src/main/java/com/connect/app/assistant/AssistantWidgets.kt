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
import android.widget.RemoteViews
import com.connect.app.R
import java.util.Locale

/**
 * The Connect AI widgets for the home screen: an ask bar, the assistant with
 * its shortcuts, and one that starts listening at once.
 *
 * They hold nothing personal (a home screen is seen by others, and Connect can
 * be locked), so they never have to be refreshed: only the language changes.
 * Every tap opens the app through [AssistantLaunch].
 *
 * The iPhone has the same widgets: modules/connect-assistant-widget.
 */
sealed class AssistantWidget : AppWidgetProvider() {
  /** From this many dp wide and high, this layout. The first is the smallest. */
  protected abstract val layouts: List<Size>

  protected class Size(val width: Int, val height: Int, val layout: Int)

  override fun onUpdate(context: Context, manager: AppWidgetManager, ids: IntArray) {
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
    if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.S) {
      return RemoteViews(
        layouts.associate { SizeF(it.width.toFloat(), it.height.toFloat()) to fill(context, words, it.layout) },
      )
    }
    // Upright the widget is as narrow and as high as it gets, on its side the other way round.
    val upright = layoutFor(
      options.getInt(AppWidgetManager.OPTION_APPWIDGET_MIN_WIDTH),
      options.getInt(AppWidgetManager.OPTION_APPWIDGET_MAX_HEIGHT),
    )
    val sideways = layoutFor(
      options.getInt(AppWidgetManager.OPTION_APPWIDGET_MAX_WIDTH),
      options.getInt(AppWidgetManager.OPTION_APPWIDGET_MIN_HEIGHT),
    )
    if (upright == sideways) return fill(context, words, upright)
    return RemoteViews(fill(context, words, sideways), fill(context, words, upright))
  }

  /** Some home screens tell no size at all (0): then the layout it is added with. */
  private fun layoutFor(width: Int, height: Int): Int =
    if (width <= 0 || height <= 0) initialLayout
    else (layouts.lastOrNull { it.width <= width && it.height <= height } ?: layouts.first()).layout

  protected abstract val initialLayout: Int

  /** Not every layout has all of these; the ones it lacks are skipped. */
  private fun fill(context: Context, words: Context, layout: Int): RemoteViews {
    val views = RemoteViews(context.packageName, layout)
    val long = layout == R.layout.assistant_panel_tall
    fun text(id: Int, word: Int) = views.setTextViewText(id, words.getString(word))
    fun tap(id: Int, launch: String) = views.setOnClickPendingIntent(id, open(context, launch))

    text(R.id.assistant_hero, R.string.assistant_hero)
    text(R.id.assistant_ask_text, R.string.assistant_ask)
    text(R.id.assistant_talk_text, R.string.assistant_talk)
    text(R.id.assistant_message_text, if (long) R.string.assistant_message_long else R.string.assistant_message)
    text(R.id.assistant_call_text, if (long) R.string.assistant_call_long else R.string.assistant_call)
    text(R.id.assistant_updates_text, if (long) R.string.assistant_updates_long else R.string.assistant_updates)
    text(R.id.assistant_tasks_text, if (long) R.string.assistant_tasks_long else R.string.assistant_tasks)
    views.setContentDescription(R.id.assistant_voice, words.getString(R.string.assistant_talk))

    // Between the buttons: the same as the ask field.
    tap(android.R.id.background, background)
    tap(R.id.assistant_ask, AssistantLaunch.ASK)
    tap(R.id.assistant_voice, AssistantLaunch.VOICE)
    tap(R.id.assistant_message, AssistantLaunch.MESSAGE)
    tap(R.id.assistant_call, AssistantLaunch.CALL)
    tap(R.id.assistant_updates, AssistantLaunch.UPDATES)
    tap(R.id.assistant_tasks, AssistantLaunch.TASKS)
    return views
  }

  /** What a tap on the widget itself does. */
  protected open val background = AssistantLaunch.ASK

  private fun open(context: Context, launch: String): PendingIntent =
    PendingIntent.getActivity(
      context,
      0, // The action in the intent is what tells them apart.
      AssistantLaunch.intent(context, launch),
      PendingIntent.FLAG_UPDATE_CURRENT or PendingIntent.FLAG_IMMUTABLE,
    )

  companion object {
    /** The names the app uses for them (src/lib/assistantWidget.ts). */
    val KINDS: Map<String, Class<out AssistantWidget>> = mapOf(
      "bar" to AssistantBarWidget::class.java,
      "panel" to AssistantPanelWidget::class.java,
      "talk" to AssistantTalkWidget::class.java,
    )

    /** Draws every widget on the home screen again, in the language of now. */
    fun refresh(context: Context) {
      val manager = AppWidgetManager.getInstance(context) ?: return
      KINDS.values.forEach { kind ->
        val ids = manager.getAppWidgetIds(ComponentName(context, kind))
        if (ids.isNotEmpty()) kind.getDeclaredConstructor().newInstance().onUpdate(context, manager, ids)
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

  fun of(context: Context): Context {
    val language = prefs(context).getString(KEY_LANGUAGE, null) ?: return context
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
