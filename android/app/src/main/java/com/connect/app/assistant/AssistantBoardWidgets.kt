package com.connect.app.assistant

import android.app.PendingIntent
import android.appwidget.AppWidgetManager
import android.content.Context
import android.view.View
import android.widget.RemoteViews
import com.connect.app.R
import org.json.JSONObject
import java.text.NumberFormat

/**
 * The Notes, Health and Ludo widgets: a title bar and as many lines as fit,
 * loaded from the server without the app ([AssistantBoards]). A note is
 * written and changed, and a health number typed, in a small window over the
 * home screen ([AssistantEditActivity]); a glass of water is one tap. A Ludo
 * board cannot be drawn in a widget: its lines open the app at that game.
 *
 * Signed out, or with App Lock on, they show their name only and open the app.
 */
abstract class AssistantBoardWidget : AssistantWidget() {
  /** One of [AssistantBoards.ALL]. */
  protected abstract val board: String

  /** dp: the height of one line, as in its layout. */
  protected abstract val line: Int
  protected abstract val icon: Int
  protected abstract val name: Int

  /** Opens the app at this widget's own screen ([AssistantLaunch]). */
  protected abstract val launch: String

  override val initialLayout = R.layout.assistant_board
  override val layouts: List<Size>
    get() = (1..MAX_LINES).map { rows ->
      Size(180, if (rows == 1) 100 else FRAME + rows * line, R.layout.assistant_board, rows)
    }

  /** Adds at most [rows] lines to [views] from what was [kept]; says how many. May set the title. */
  protected abstract fun lines(context: Context, words: Context, views: RemoteViews, kept: JSONObject, rows: Int): Int

  /** What to say when there is not one line. */
  protected abstract fun empty(words: Context): String

  /** The "+" in the title bar; null: none. */
  protected open fun add(context: Context): PendingIntent? = null

  override fun fill(context: Context, words: Context, size: Size): RemoteViews {
    val views = RemoteViews(context.packageName, R.layout.assistant_board)
    fun word(id: Int) = words.getString(id)
    views.setImageViewResource(R.id.assistant_board_icon, icon)
    views.setTextViewText(R.id.assistant_list_title, word(name))
    views.setOnClickPendingIntent(R.id.assistant_board_head, app(context, launch))
    // A home screen may draw this over what it already shows.
    views.removeAllViews(R.id.assistant_rows)

    val open = AssistantData.canShowLists(context)
    val state = if (open) AssistantBoards.board(context, board) else null
    val shown = state?.json?.let { lines(context, words, views, it, size.rows) } ?: 0
    val note = when {
      state == null -> word(if (AssistantData.signedIn(context)) R.string.assistant_closed else R.string.assistant_sign_in)
      shown > 0 -> null
      state.loading || (state.loadedAt == 0L && state.problem == null) -> word(R.string.assistant_loading)
      state.problem == AssistantData.SIGNED_OUT -> word(R.string.assistant_sign_in)
      state.json == null -> word(R.string.assistant_offline)
      else -> empty(words)
    }
    views.setViewVisibility(R.id.assistant_rows, if (note == null) View.VISIBLE else View.GONE)
    views.setViewVisibility(R.id.assistant_list_note, if (note == null) View.GONE else View.VISIBLE)
    if (note != null) {
      views.setTextViewText(R.id.assistant_list_note, note)
      views.setOnClickPendingIntent(R.id.assistant_list_note, app(context, launch))
    }

    val loading = state?.loading == true
    val add = if (open) add(context) else null
    views.setViewVisibility(R.id.assistant_refresh, if (open && !loading) View.VISIBLE else View.GONE)
    views.setViewVisibility(R.id.assistant_loading, if (loading) View.VISIBLE else View.GONE)
    views.setViewVisibility(R.id.assistant_add, if (add != null) View.VISIBLE else View.GONE)
    views.setContentDescription(R.id.assistant_refresh, word(R.string.assistant_refresh))
    if (open) views.setOnClickPendingIntent(R.id.assistant_refresh, AssistantActions.board(context, board))
    if (add != null) views.setOnClickPendingIntent(R.id.assistant_add, add)
    return views
  }

  override fun onUpdate(context: Context, manager: AppWidgetManager, ids: IntArray) {
    super.onUpdate(context, manager, ids)
    // Just added, or the phone was restarted: what is kept is old, or nothing.
    AssistantActions.loadBoardIfOld(context.applicationContext, board) {
      try {
        goAsync()
      } catch (_: Exception) {
        null
      }
    }
  }

  override fun onEnabled(context: Context) = AssistantActions.planned(context.applicationContext)

  override fun onDisabled(context: Context) = AssistantActions.planned(context.applicationContext)

  protected fun count(words: Context, number: Int): String =
    NumberFormat.getIntegerInstance(words.resources.configuration.locales[0]).format(number)

  private companion object {
    /** dp, as in assistant_board.xml: the padding and the title bar around the lines. */
    const val FRAME = 56
    const val MAX_LINES = 8
  }
}

class AssistantNotesWidget : AssistantBoardWidget() {
  override val board = AssistantBoards.NOTES
  override val line = 48
  override val icon = R.drawable.assistant_ic_note
  override val name = R.string.assistant_widget_notes
  override val launch = AssistantLaunch.NOTES

  override fun lines(context: Context, words: Context, views: RemoteViews, kept: JSONObject, rows: Int): Int {
    val notes = kept.optJSONArray("items") ?: return 0
    val shown = minOf(rows, notes.length())
    for (i in 0 until shown) {
      val note = notes.optJSONObject(i) ?: continue
      val row = RemoteViews(context.packageName, R.layout.assistant_note_row)
      row.setTextViewText(R.id.assistant_row_text, note.optString("title").ifBlank { words.getString(R.string.assistant_note_untitled) })
      row.setTextViewText(R.id.assistant_row_more, note.optString("text"))
      row.setOnClickPendingIntent(R.id.assistant_row, AssistantEditActivity.open(context, AssistantEditActivity.NOTE, note.optString("id")))
      views.addView(R.id.assistant_rows, row)
    }
    val all = kept.optInt("count")
    if (all > 0) views.setTextViewText(R.id.assistant_list_title, words.getString(name) + " · " + count(words, all))
    return shown
  }

  override fun empty(words: Context): String = words.getString(R.string.assistant_notes_none)

  override fun add(context: Context): PendingIntent = AssistantEditActivity.open(context, AssistantEditActivity.NOTE, "")
}

class AssistantHealthWidget : AssistantBoardWidget() {
  override val board = AssistantBoards.HEALTH
  override val line = 40
  override val icon = R.drawable.assistant_ic_health
  override val name = R.string.assistant_widget_health
  override val launch = AssistantLaunch.HEALTH

  override fun lines(context: Context, words: Context, views: RemoteViews, kept: JSONObject, rows: Int): Int {
    val locale = words.resources.configuration.locales[0]
    val whole = NumberFormat.getIntegerInstance(locale)
    val tenth = NumberFormat.getNumberInstance(locale).apply { maximumFractionDigits = 1 }
    fun word(id: Int) = words.getString(id)
    fun of(now: String, goal: Double, goalText: String) = if (goal > 0) "$now / $goalText" else now
    val all = ArrayList<RemoteViews>()

    /** [button]: its words and what it does, at the end of the line. */
    fun row(icon: Int, label: Int, value: String, tap: PendingIntent?, button: Pair<String, PendingIntent>? = null) {
      val row = RemoteViews(context.packageName, R.layout.assistant_health_row)
      row.setImageViewResource(R.id.assistant_row_icon, icon)
      row.setTextViewText(R.id.assistant_row_text, word(label))
      row.setTextViewText(R.id.assistant_row_value, value)
      if (tap != null) row.setOnClickPendingIntent(R.id.assistant_row, tap)
      row.setViewVisibility(R.id.assistant_row_tag, if (button == null) View.GONE else View.VISIBLE)
      if (button != null) {
        row.setTextViewText(R.id.assistant_row_tag, button.first)
        row.setOnClickPendingIntent(R.id.assistant_row_tag, button.second)
      }
      all.add(row)
    }
    fun edit(what: String) = AssistantEditActivity.open(context, what, "")

    val plan = kept.optBoolean("plan")
    if (plan) {
      val score = kept.optInt("score", -1)
      if (score >= 0) views.setTextViewText(R.id.assistant_list_title, word(name) + " · " + whole.format(score))
      val water = kept.optDouble("waterMl", 0.0)
      val waterGoal = kept.optDouble("waterTarget", 0.0)
      row(
        R.drawable.assistant_ic_drop,
        R.string.assistant_water,
        of(whole.format(water), waterGoal, whole.format(waterGoal)) + " " + word(R.string.assistant_ml),
        null,
        word(R.string.assistant_water_add) to AssistantActions.water(context, GLASS_ML),
      )
      val stepGoal = kept.optDouble("stepTarget", 0.0)
      row(
        R.drawable.assistant_ic_steps,
        R.string.assistant_steps,
        of(whole.format(kept.optDouble("steps", 0.0)), stepGoal, whole.format(stepGoal)),
        edit(AssistantEditActivity.STEPS),
      )
      val sleepGoal = kept.optDouble("sleepTarget", 0.0)
      row(
        R.drawable.assistant_ic_sleep,
        R.string.assistant_sleep,
        of(tenth.format(kept.optDouble("sleep", 0.0)), sleepGoal, tenth.format(sleepGoal)) + " " + word(R.string.assistant_hours),
        edit(AssistantEditActivity.SLEEP),
      )
      val eatGoal = kept.optDouble("caloriesTarget", 0.0)
      row(
        R.drawable.assistant_ic_fire,
        R.string.assistant_calories,
        of(whole.format(kept.optDouble("calories", 0.0)), eatGoal, whole.format(eatGoal)),
        app(context, launch),
      )
    } else {
      row(R.drawable.assistant_ic_health, R.string.assistant_health_plan, "", app(context, launch, "plan"))
    }
    if (AssistantBoards.hasVitals(context)) {
      val vitals = AssistantBoards.vitals(context)
      val pressure = when {
        vitals.systolic <= 0 -> word(R.string.assistant_not_set)
        vitals.pulse > 0 -> whole.format(vitals.systolic) + "/" + whole.format(vitals.diastolic) + " · " + whole.format(vitals.pulse)
        else -> whole.format(vitals.systolic) + "/" + whole.format(vitals.diastolic)
      }
      row(R.drawable.assistant_ic_health, R.string.assistant_pressure, pressure, edit(AssistantEditActivity.PRESSURE))
      if (vitals.bpm > 0) {
        row(
          R.drawable.assistant_ic_health,
          R.string.assistant_heart,
          whole.format(vitals.bpm) + " " + word(R.string.assistant_bpm),
          app(context, launch, "heart"),
        )
      }
    }
    if (plan) {
      val weight = kept.optDouble("weight", 0.0)
      row(
        R.drawable.assistant_ic_weight,
        R.string.assistant_weight,
        if (weight > 0) tenth.format(weight) + " " + word(R.string.assistant_kg) else word(R.string.assistant_not_set),
        edit(AssistantEditActivity.WEIGHT),
      )
    }
    val shown = all.take(rows)
    shown.forEach { views.addView(R.id.assistant_rows, it) }
    return shown.size
  }

  override fun empty(words: Context): String = words.getString(R.string.assistant_health_plan)

  private companion object {
    const val GLASS_ML = 250
  }
}

class AssistantLudoWidget : AssistantBoardWidget() {
  override val board = AssistantBoards.LUDO
  override val line = 44
  override val icon = R.drawable.assistant_ic_dice
  override val name = R.string.assistant_widget_ludo
  override val launch = AssistantLaunch.LUDO

  override fun lines(context: Context, words: Context, views: RemoteViews, kept: JSONObject, rows: Int): Int {
    fun word(id: Int) = words.getString(id)
    val all = ArrayList<RemoteViews>()

    /** [strong]: something to do now, said in a filled button; otherwise in grey words. */
    fun row(text: String, tag: String, strong: Boolean, tap: PendingIntent) {
      val row = RemoteViews(context.packageName, R.layout.assistant_ludo_row)
      row.setTextViewText(R.id.assistant_row_text, text)
      row.setTextViewText(if (strong) R.id.assistant_row_tag else R.id.assistant_row_soft, tag)
      row.setViewVisibility(R.id.assistant_row_tag, if (strong) View.VISIBLE else View.GONE)
      row.setViewVisibility(R.id.assistant_row_soft, if (strong) View.GONE else View.VISIBLE)
      row.setOnClickPendingIntent(R.id.assistant_row, tap)
      all.add(row)
    }

    var waiting = 0
    val invites = kept.optJSONArray("invites")
    for (i in 0 until (invites?.length() ?: 0)) {
      val invite = invites?.optJSONObject(i) ?: continue
      val who = invite.optString("name")
      row(
        if (who.isBlank()) word(R.string.assistant_ludo_invite) else words.getString(R.string.assistant_ludo_invited, who),
        word(R.string.assistant_ludo_join),
        true,
        app(context, launch, invite.optString("game"), invite.optInt("slot").toString()),
      )
      waiting += 1
    }
    val games = kept.optJSONArray("games")
    for (i in 0 until (games?.length() ?: 0)) {
      val game = games?.optJSONObject(i) ?: continue
      val names = game.optString("names")
      val turn = game.optBoolean("turn")
      val id = game.optString("id")
      row(
        if (names.isBlank()) word(R.string.assistant_ludo_game) else words.getString(R.string.assistant_ludo_with, names),
        word(
          when {
            turn -> R.string.assistant_ludo_turn
            game.optBoolean("paused") -> R.string.assistant_ludo_paused
            !game.optBoolean("started") -> R.string.assistant_ludo_lobby
            else -> R.string.assistant_ludo_waiting
          },
        ),
        turn,
        if (id.isEmpty()) app(context, launch) else app(context, launch, id),
      )
      if (turn) waiting += 1
    }
    if (waiting > 0) views.setTextViewText(R.id.assistant_list_title, word(name) + " · " + count(words, waiting))
    val shown = all.take(rows)
    shown.forEach { views.addView(R.id.assistant_rows, it) }
    return shown.size
  }

  override fun empty(words: Context): String = words.getString(R.string.assistant_ludo_none)

  /** A new game is set up in the app: who plays, and how many. */
  override fun add(context: Context): PendingIntent = app(context, launch)
}

/**
 * Music: the song, and previous, play or pause, next. The buttons work with
 * the app closed ([AssistantMusic]); the picture and the title open the
 * player.
 */
class AssistantMusicWidget : AssistantWidget() {
  override val initialLayout = R.layout.assistant_music
  override val layouts = listOf(
    Size(180, 40, R.layout.assistant_music),
    // Room for "previous" as well.
    Size(290, 40, R.layout.assistant_music, rows = 1),
  )

  override fun fill(context: Context, words: Context, size: Size): RemoteViews {
    val views = RemoteViews(context.packageName, R.layout.assistant_music)
    fun word(id: Int) = words.getString(id)
    views.setOnClickPendingIntent(R.id.assistant_music_open, app(context, AssistantLaunch.MUSIC))

    val now = if (AssistantData.canShowLists(context)) AssistantMusic.now(context) else null
    val track = now?.track
    val cover = track?.let { AssistantMusic.cover(context, it.cover) }
    views.setViewVisibility(R.id.assistant_music_cover, if (cover != null) View.VISIBLE else View.GONE)
    if (cover != null) views.setImageViewBitmap(R.id.assistant_music_cover, cover)
    views.setTextViewText(
      R.id.assistant_music_title,
      when {
        track != null -> track.title.ifBlank { word(R.string.assistant_widget_music) }
        !AssistantData.signedIn(context) -> word(R.string.assistant_sign_in)
        now == null -> word(R.string.assistant_closed)
        else -> word(R.string.assistant_music_none)
      },
    )
    // With the second line under it, a song's name has one line: the widget is one row high.
    views.setInt(R.id.assistant_music_title, "setMaxLines", if (track != null) 1 else 2)
    views.setViewVisibility(R.id.assistant_music_sub, if (track != null) View.VISIBLE else View.GONE)
    views.setTextViewText(R.id.assistant_music_sub, word(R.string.assistant_widget_music))

    val buttons = if (track != null) View.VISIBLE else View.GONE
    views.setViewVisibility(R.id.assistant_music_prev, if (track != null && size.rows == 1) View.VISIBLE else View.GONE)
    views.setViewVisibility(R.id.assistant_music_toggle, buttons)
    views.setViewVisibility(R.id.assistant_music_next, buttons)
    if (track != null) {
      val playing = now?.playing == true
      views.setImageViewResource(R.id.assistant_music_toggle, if (playing) R.drawable.assistant_ic_pause else R.drawable.assistant_ic_play)
      views.setContentDescription(R.id.assistant_music_toggle, word(if (playing) R.string.assistant_pause else R.string.assistant_play))
      views.setContentDescription(R.id.assistant_music_prev, word(R.string.assistant_previous))
      views.setContentDescription(R.id.assistant_music_next, word(R.string.assistant_next))
      views.setOnClickPendingIntent(R.id.assistant_music_prev, AssistantMusic.button(context, AssistantMusic.PREV))
      views.setOnClickPendingIntent(R.id.assistant_music_toggle, AssistantMusic.button(context, AssistantMusic.TOGGLE))
      views.setOnClickPendingIntent(R.id.assistant_music_next, AssistantMusic.button(context, AssistantMusic.NEXT))
    }
    return views
  }
}
