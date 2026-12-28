package com.connect.app.assistant

import android.app.Activity
import android.app.PendingIntent
import android.content.Context
import android.content.Intent
import android.net.Uri
import android.os.Build
import android.os.Bundle
import android.os.Handler
import android.os.Looper
import android.text.InputFilter
import android.text.InputType
import android.view.View
import android.view.WindowInsets
import android.view.inputmethod.InputMethodManager
import android.widget.EditText
import android.widget.ImageView
import android.widget.TextView
import com.connect.app.R
import kotlin.concurrent.thread

/**
 * A small window over the home screen for what the Notes and Health widgets
 * cannot do in the widget itself, because a widget has no place to type: write
 * or change a note, and type today's steps, sleep, weight or a blood pressure
 * reading. Like [AssistantSheetActivity] it is a plain Android window, so the
 * app's own screens do not start for it.
 *
 * A note is saved when the window closes, as in the app. A number only with
 * "Done".
 */
@Suppress("DEPRECATION", "OVERRIDE_DEPRECATION") // The older ways are needed down to Android 7.
class AssistantEditActivity : Activity() {
  private lateinit var words: Context
  private lateinit var first: EditText
  private lateinit var second: EditText
  private lateinit var third: EditText
  private lateinit var status: TextView
  private lateinit var done: TextView
  private lateinit var delete: ImageView
  private val handler = Handler(Looper.getMainLooper())

  /** [NOTE], [STEPS], [SLEEP], [WEIGHT] or [PRESSURE]. */
  private var what = NOTE

  /** The note to change; empty for a new one. */
  private var id = ""

  /** The note as the server has it: null until it is read, and for a new one. */
  private var before: AssistantBoards.Note? = null
  private var busy = false

  /** Saved or deleted: nothing more to do when the window goes. */
  private var settled = false
  private var sureToDelete = false

  /** A save did not get through: the next "close" closes, and does not try again in the way. */
  private var failed = false

  override fun onCreate(saved: Bundle?) {
    super.onCreate(saved)
    words = AssistantWords.of(this)
    setContentView(R.layout.assistant_edit)
    if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.R) window.setDecorFitsSystemWindows(false)

    val root = findViewById<View>(R.id.assistant_edit_root)
    first = findViewById(R.id.assistant_edit_first)
    second = findViewById(R.id.assistant_edit_second)
    third = findViewById(R.id.assistant_edit_third)
    status = findViewById(R.id.assistant_edit_status)
    done = findViewById(R.id.assistant_edit_done)
    delete = findViewById(R.id.assistant_edit_delete)

    // Room for the keyboard and the phone's own bars.
    root.setOnApplyWindowInsetsListener { view, insets ->
      val top: Int
      val bottom: Int
      if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.R) {
        val bars = insets.getInsets(WindowInsets.Type.systemBars() or WindowInsets.Type.ime())
        top = bars.top
        bottom = bars.bottom
      } else {
        top = insets.systemWindowInsetTop
        bottom = insets.systemWindowInsetBottom
      }
      view.setPadding(0, top + dp(24), 0, bottom)
      insets
    }
    root.setOnClickListener { leave() }
    findViewById<View>(R.id.assistant_edit_card).setOnClickListener { /* Not a tap outside. */ }
    findViewById<View>(R.id.assistant_edit_close).apply {
      contentDescription = words.getString(R.string.assistant_close)
      setOnClickListener { leave() }
    }
    findViewById<View>(R.id.assistant_edit_open).apply {
      contentDescription = words.getString(R.string.assistant_open_app)
      setOnClickListener { openApp() }
    }
    delete.contentDescription = words.getString(R.string.assistant_note_delete)
    delete.setOnClickListener { deleteNote() }
    done.text = words.getString(R.string.assistant_save)
    done.setOnClickListener { save() }
    start(intent)
  }

  override fun onNewIntent(intent: Intent) {
    super.onNewIntent(intent)
    // The note that was open is saved before the next one comes.
    saveQuietly()
    setIntent(intent)
    start(intent)
  }

  private fun start(intent: Intent?) {
    what = intent?.action?.takeIf { it.startsWith(ACTION) }?.removePrefix(ACTION)?.takeIf { it in ALL } ?: NOTE
    id = try {
      intent?.data?.lastPathSegment?.takeIf { ID.matches(it) && it != NEW }.orEmpty()
    } catch (_: Exception) {
      ""
    }
    before = null
    busy = false
    settled = false
    sureToDelete = false
    failed = false
    showStatus(null)
    if (!AssistantData.canShowLists(this)) {
      // Signed out, or locked, since the widget was drawn.
      settled = true
      openApp()
      return
    }

    fun field(field: EditText, hint: Int?, type: Int = InputType.TYPE_CLASS_NUMBER, text: String = "") {
      field.visibility = if (hint == null) View.GONE else View.VISIBLE
      field.isEnabled = true
      field.hint = hint?.let { words.getString(it) }
      field.inputType = type
      field.filters = arrayOf(InputFilter.LengthFilter(if (type and InputType.TYPE_CLASS_NUMBER != 0) 7 else 20_000))
      field.setText(text)
      field.setSelection(field.text.length)
    }
    val decimal = InputType.TYPE_CLASS_NUMBER or InputType.TYPE_NUMBER_FLAG_DECIMAL
    val kept = AssistantBoards.board(this, AssistantBoards.HEALTH).json
    fun keptNumber(name: String, digits: Boolean): String {
      val value = kept?.optDouble(name, 0.0) ?: 0.0
      return when {
        value <= 0 || value.isNaN() -> ""
        digits -> value.toInt().toString()
        else -> (Math.round(value * 10) / 10.0).toString().removeSuffix(".0")
      }
    }

    val title: Int
    val icon: Int
    delete.visibility = View.GONE
    second.minLines = 1
    second.maxLines = 1
    when (what) {
      STEPS -> {
        title = R.string.assistant_steps
        icon = R.drawable.assistant_ic_steps
        field(first, R.string.assistant_steps_hint, text = keptNumber("steps", true))
        field(second, null)
        field(third, null)
      }
      SLEEP -> {
        title = R.string.assistant_sleep
        icon = R.drawable.assistant_ic_sleep
        field(first, R.string.assistant_sleep_hint, decimal, keptNumber("sleep", false))
        field(second, null)
        field(third, null)
      }
      WEIGHT -> {
        title = R.string.assistant_weight
        icon = R.drawable.assistant_ic_weight
        field(first, R.string.assistant_weight_hint, decimal, keptNumber("weight", false))
        field(second, null)
        field(third, null)
      }
      PRESSURE -> {
        title = R.string.assistant_pressure
        icon = R.drawable.assistant_ic_health
        field(first, R.string.assistant_systolic)
        field(second, R.string.assistant_diastolic)
        field(third, R.string.assistant_pulse)
      }
      else -> {
        title = if (id.isEmpty()) R.string.assistant_note_new else R.string.assistant_widget_notes
        icon = R.drawable.assistant_ic_note
        val text = InputType.TYPE_CLASS_TEXT or InputType.TYPE_TEXT_FLAG_CAP_SENTENCES or InputType.TYPE_TEXT_FLAG_AUTO_CORRECT
        field(first, R.string.assistant_note_title, text)
        first.filters = arrayOf(InputFilter.LengthFilter(200))
        field(second, R.string.assistant_note_text, text or InputType.TYPE_TEXT_FLAG_MULTI_LINE)
        // Never shorter than a note the server holds: a long one must not lose its end here.
        second.filters = arrayOf(InputFilter.LengthFilter(MAX_NOTE_BYTES))
        second.minLines = 3
        second.maxLines = 8
        field(third, null)
      }
    }
    findViewById<TextView>(R.id.assistant_edit_title).text = words.getString(title)
    findViewById<ImageView>(R.id.assistant_edit_icon).setImageResource(icon)
    done.visibility = View.VISIBLE

    if (what == NOTE && id.isNotEmpty()) {
      read()
    } else {
      // A new note starts with its words; the title can wait.
      val focus = if (what == NOTE) second else first
      focus.requestFocus()
      focus.postDelayed({
        (getSystemService(Context.INPUT_METHOD_SERVICE) as? InputMethodManager)?.showSoftInput(focus, 0)
      }, 200)
    }
  }

  /** Reads the note to change; until it is there nothing can be typed over it. */
  private fun read() {
    val note = id
    busy = true
    first.isEnabled = false
    second.isEnabled = false
    done.visibility = View.GONE
    showStatus(R.string.assistant_loading)
    val app = applicationContext
    thread {
      val read = AssistantBoards.note(app, note)
      runOnUiThread {
        if (isFinishing || isDestroyed || note != id || what != NOTE) return@runOnUiThread
        busy = false
        if (read == null) {
          showStatus(R.string.assistant_offline)
          return@runOnUiThread
        }
        before = read
        first.isEnabled = true
        second.isEnabled = true
        first.setText(read.title)
        second.setText(read.content)
        delete.visibility = View.VISIBLE
        done.visibility = View.VISIBLE
        showStatus(null)
      }
    }
  }

  private fun showStatus(word: Int?) {
    // Its place stays: "Done" does not jump.
    status.visibility = if (word == null) View.INVISIBLE else View.VISIBLE
    if (word != null) status.text = words.getString(word)
  }

  /** The title and the words of the note as typed; null when there is nothing to save. */
  private fun typedNote(): Pair<String, String>? {
    if (what != NOTE || settled) return null
    val content = second.text.toString()
    val typed = first.text.toString().trim()
    val old = before
    if (id.isNotEmpty()) {
      // Not read yet, or as it was.
      if (old == null || (typed == old.title.trim() && content == old.content)) return null
    } else if (typed.isEmpty() && content.isBlank()) {
      return null
    }
    val title = typed.ifEmpty {
      content.lineSequence().firstOrNull { it.isNotBlank() }?.trim()?.take(80)
        ?: words.getString(R.string.assistant_note_untitled)
    }
    return title to content
  }

  /** "Done". */
  private fun save() {
    if (busy) return
    val app = applicationContext
    if (what == NOTE) {
      val note = typedNote()
      if (note == null) {
        finish()
        return
      }
      if (note.second.toByteArray(Charsets.UTF_8).size > MAX_NOTE_BYTES) {
        showStatus(R.string.assistant_too_long)
        return
      }
      val target = id.ifEmpty { null }
      working()
      thread {
        val saved = AssistantBoards.saveNote(app, target, note.first, note.second)
        if (saved) AssistantActions.loadBoard(app, AssistantBoards.NOTES, null)
        runOnUiThread { finished(saved) }
      }
      return
    }

    val a = number(first)
    val b = number(second)
    val c = number(third)
    val fits = when (what) {
      STEPS -> a != null && a in 0.0..100_000.0
      SLEEP -> a != null && a in 0.0..24.0
      WEIGHT -> a != null && a in 25.0..350.0
      else -> a != null && b != null && AssistantBoards.pressureFits(a.toInt(), b.toInt(), c?.toInt() ?: 0)
    }
    if (!fits || a == null) {
      showStatus(R.string.assistant_check_number)
      return
    }
    working()
    thread {
      val saved = when (what) {
        STEPS -> AssistantBoards.setDaily(app, "steps", a)
        SLEEP -> AssistantBoards.setDaily(app, "sleepHours", a)
        WEIGHT -> AssistantBoards.addWeight(app, a)
        else -> AssistantBoards.addPressure(app, a.toInt(), b?.toInt() ?: 0, c?.toInt() ?: 0)
      }
      if (saved) {
        // A blood pressure reading stays on this phone: nothing to load.
        if (what == PRESSURE) AssistantWidget.refresh(app) else AssistantActions.loadBoard(app, AssistantBoards.HEALTH, null)
      }
      runOnUiThread { finished(saved) }
    }
  }

  private fun working() {
    busy = true
    done.isEnabled = false
    showStatus(R.string.assistant_saving)
  }

  private fun finished(saved: Boolean) {
    if (isFinishing || isDestroyed) return
    busy = false
    done.isEnabled = true
    if (saved) {
      settled = true
      finish()
    } else {
      failed = true
      showStatus(R.string.assistant_save_failed)
    }
  }

  /** The number in a field, also when typed with Bangla digits or a comma; null when it is none. */
  private fun number(field: EditText): Double? {
    if (field.visibility != View.VISIBLE) return null
    val text = field.text.toString().trim().map { if (it in '০'..'৯') '0' + (it - '০') else it }.joinToString("").replace(',', '.')
    return text.toDoubleOrNull()?.takeIf { !it.isNaN() && !it.isInfinite() }
  }

  /** The bin asks once more before the note is gone. */
  private fun deleteNote() {
    val note = id
    if (busy || what != NOTE || note.isEmpty()) return
    if (!sureToDelete) {
      sureToDelete = true
      showStatus(R.string.assistant_note_delete_sure)
      handler.postDelayed({
        if (sureToDelete && !busy) {
          sureToDelete = false
          showStatus(null)
        }
      }, 4000)
      return
    }
    sureToDelete = false
    working()
    val app = applicationContext
    thread {
      val deleted = AssistantBoards.deleteNote(app, note)
      if (deleted) AssistantActions.loadBoard(app, AssistantBoards.NOTES, null)
      runOnUiThread { finished(deleted) }
    }
  }

  /** Saves a note that was changed, without waiting for the answer: the window is going. */
  private fun saveQuietly() {
    val note = typedNote() ?: return
    if (busy || note.second.toByteArray(Charsets.UTF_8).size > MAX_NOTE_BYTES) return
    settled = true
    val app = applicationContext
    val target = id.ifEmpty { null }
    thread {
      if (AssistantBoards.saveNote(app, target, note.first, note.second)) {
        AssistantActions.loadBoard(app, AssistantBoards.NOTES, null)
      }
    }
  }

  /** The cross, a tap beside the window, the back button. */
  private fun leave() {
    if (what == NOTE && !busy && !failed && typedNote() != null) save() else finish()
  }

  override fun onBackPressed() = leave()

  private fun openApp() {
    saveQuietly()
    val intent = when (what) {
      NOTE -> if (id.isEmpty()) AssistantLaunch.intent(this, AssistantLaunch.NOTES) else AssistantLaunch.intent(this, AssistantLaunch.NOTE, id)
      PRESSURE -> AssistantLaunch.intent(this, AssistantLaunch.HEALTH, "pressure")
      WEIGHT -> AssistantLaunch.intent(this, AssistantLaunch.HEALTH, "weight")
      else -> AssistantLaunch.intent(this, AssistantLaunch.HEALTH)
    }
    try {
      startActivity(intent)
    } catch (_: Exception) {
      // The app is not there to open: nothing more to do.
    }
    finish()
  }

  override fun onStop() {
    super.onStop()
    // Left for the home screen or another app: the note is kept, the next tap starts fresh.
    if (!isChangingConfigurations) {
      saveQuietly()
      finish()
    }
  }

  override fun finish() {
    super.finish()
    overridePendingTransition(0, android.R.anim.fade_out)
  }

  override fun onDestroy() {
    handler.removeCallbacksAndMessages(null)
    super.onDestroy()
  }

  private fun dp(value: Int) = (value * resources.displayMetrics.density + 0.5f).toInt()

  companion object {
    const val NOTE = "note"
    const val STEPS = "steps"
    const val SLEEP = "sleep"
    const val WEIGHT = "weight"
    const val PRESSURE = "pressure"
    private val ALL = setOf(NOTE, STEPS, SLEEP, WEIGHT, PRESSURE)

    private const val ACTION = "com.connect.app.assistant.edit."
    private const val NEW = "new"
    private const val MAX_NOTE_BYTES = 65_535
    private val ID = Regex("^[A-Za-z0-9_-]{1,64}$")

    /** For a widget button. [id]: the note to change; empty for a new note, and for the numbers. */
    fun open(context: Context, what: String, id: String): PendingIntent =
      PendingIntent.getActivity(
        context,
        0, // The action and the data of the intent are what tell them apart.
        Intent(context, AssistantEditActivity::class.java)
          .setAction(ACTION + what)
          .setData(Uri.parse("connect-assistant://edit/" + id.ifEmpty { NEW }))
          .addFlags(Intent.FLAG_ACTIVITY_NEW_TASK or Intent.FLAG_ACTIVITY_NO_ANIMATION),
        PendingIntent.FLAG_UPDATE_CURRENT or PendingIntent.FLAG_IMMUTABLE,
      )
  }
}
