package com.connect.app.assistant

import android.Manifest
import android.app.Activity
import android.app.PendingIntent
import android.content.Context
import android.content.Intent
import android.content.pm.PackageManager
import android.os.Build
import android.os.Bundle
import android.speech.RecognitionListener
import android.speech.RecognizerIntent
import android.speech.SpeechRecognizer
import android.speech.tts.TextToSpeech
import android.text.Editable
import android.text.TextWatcher
import android.util.Log
import android.view.Gravity
import android.view.View
import android.view.ViewGroup
import android.view.WindowInsets
import android.view.inputmethod.EditorInfo
import android.view.inputmethod.InputMethodManager
import android.widget.EditText
import android.widget.ImageView
import android.widget.LinearLayout
import android.widget.ScrollView
import android.widget.TextView
import com.connect.app.R
import java.text.SimpleDateFormat
import java.util.Date
import java.util.Locale
import java.util.TimeZone
import kotlin.concurrent.thread

/**
 * Connect AI in a small window over the home screen, opened by the widgets:
 * type or talk, and the answer comes here, without the app. It can add a
 * task; what needs the app itself (a message, a call) is handed over to the
 * app's assistant with one tap.
 *
 * It is a plain Android window: the app's own screens (React Native) do not
 * start for it, which is why it opens at once.
 */
@Suppress("DEPRECATION") // The older ways are needed down to Android 7.
class AssistantSheetActivity : Activity() {
  private lateinit var words: Context
  private lateinit var talk: LinearLayout
  private lateinit var scroll: ScrollView
  private lateinit var status: TextView
  private lateinit var input: EditText
  private lateinit var action: ImageView
  private lateinit var handOver: TextView

  /** [ASK], [VOICE] or [TASK]. */
  private var kind = AssistantLaunch.ASK
  private val turns = ArrayList<Pair<String, String>>()
  private var busy = false
  private var listening = false
  private var askingForMicrophone = false
  private var recognizer: SpeechRecognizer? = null
  private var speaker: TextToSpeech? = null
  private var speakerReady = false
  private var toSpeak: String? = null
  /** What "Continue in Connect" takes along. */
  private var lastQuestion = ""

  private val bangla get() = (AssistantWords.language(this) ?: Locale.getDefault().language) == "bn"

  override fun onCreate(saved: Bundle?) {
    super.onCreate(saved)
    words = AssistantWords.of(this)
    setContentView(R.layout.assistant_sheet)
    if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.R) window.setDecorFitsSystemWindows(false)

    val root = findViewById<View>(R.id.assistant_sheet_root)
    talk = findViewById(R.id.assistant_sheet_talk)
    scroll = findViewById(R.id.assistant_sheet_scroll)
    status = findViewById(R.id.assistant_sheet_status)
    input = findViewById(R.id.assistant_sheet_input)
    action = findViewById(R.id.assistant_sheet_action)
    handOver = findViewById(R.id.assistant_sheet_continue)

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
    root.setOnClickListener { finish() }
    findViewById<View>(R.id.assistant_sheet_card).setOnClickListener { /* Not a tap outside. */ }

    findViewById<TextView>(R.id.assistant_sheet_title).text = words.getString(R.string.assistant_name)
    findViewById<View>(R.id.assistant_sheet_close).apply {
      contentDescription = words.getString(R.string.assistant_close)
      setOnClickListener { finish() }
    }
    findViewById<View>(R.id.assistant_sheet_open).apply {
      contentDescription = words.getString(R.string.assistant_open_app)
      setOnClickListener { continueInApp(input.text.toString()) }
    }
    handOver.text = words.getString(R.string.assistant_continue)
    handOver.setOnClickListener { continueInApp(lastQuestion) }

    input.setOnEditorActionListener { _, id, _ ->
      if (id == EditorInfo.IME_ACTION_SEND) {
        send(input.text.toString(), spoken = false)
        true
      } else {
        false
      }
    }
    input.addTextChangedListener(object : TextWatcher {
      override fun beforeTextChanged(text: CharSequence?, start: Int, count: Int, after: Int) = Unit
      override fun onTextChanged(text: CharSequence?, start: Int, before: Int, count: Int) = Unit
      override fun afterTextChanged(text: Editable?) = showAction()
    })
    action.setOnClickListener {
      when {
        listening -> stopListening()
        input.text.isNullOrBlank() && kind != TASK -> listen()
        else -> send(input.text.toString(), spoken = false)
      }
    }
    start(intent)
  }

  override fun onNewIntent(intent: Intent) {
    super.onNewIntent(intent)
    setIntent(intent)
    start(intent)
  }

  /** A tap on a widget: what it asks for is in the action, never text. */
  private fun start(intent: Intent?) {
    kind = when (intent?.action?.takeIf { it.startsWith(ACTION) }?.removePrefix(ACTION)) {
      AssistantLaunch.VOICE -> AssistantLaunch.VOICE
      TASK -> TASK
      else -> AssistantLaunch.ASK
    }
    stopListening()
    input.hint = words.getString(if (kind == TASK) R.string.assistant_new_task else R.string.assistant_ask)
    showAction()
    if (kind == AssistantLaunch.VOICE) {
      listen()
    } else {
      showStatus(null)
      input.requestFocus()
      input.post {
        (getSystemService(Context.INPUT_METHOD_SERVICE) as? InputMethodManager)
          ?.showSoftInput(input, InputMethodManager.SHOW_IMPLICIT)
      }
    }
  }

  /** The button beside the field: the microphone while the field is empty, else send. */
  private fun showAction() {
    val typed = !input.text.isNullOrBlank() || kind == TASK
    action.setImageResource(if (typed && !listening) R.drawable.assistant_ic_send else R.drawable.assistant_ic_mic)
    action.alpha = if (listening) 0.55f else 1f
    action.contentDescription =
      words.getString(if (typed && !listening) R.string.assistant_send else R.string.assistant_talk)
  }

  private fun showStatus(word: Int?) {
    status.visibility = if (word == null) View.GONE else View.VISIBLE
    if (word != null) status.text = words.getString(word)
  }

  private fun say(text: String, mine: Boolean) {
    addLine(talk, text, mine)
    scroll.post { scroll.fullScroll(View.FOCUS_DOWN) }
  }

  private fun send(text: String, spoken: Boolean) {
    val question = text.trim().take(MAX_QUESTION)
    if (question.isEmpty() || busy) return
    input.setText("")
    handOver.visibility = View.GONE
    speaker?.stop()
    if (kind == TASK) {
      addTask(question, spoken)
      return
    }
    lastQuestion = question
    say(question, mine = true)
    busy = true
    showStatus(R.string.assistant_thinking)
    val app = applicationContext
    val earlier = turns.takeLast(HISTORY).toList()
    thread {
      val outcome = answerTo(app, earlier + ("user" to question))
      val answer = outcome.answer
      val problem = outcome.problem
      val task = answer?.let { taskIn(it) }
      val added = task?.let { AssistantData.addTask(app, it) }
      if (added == true) AssistantData.freshen(app, 0)
      runOnUiThread {
        if (isFinishing || isDestroyed) return@runOnUiThread
        busy = false
        showStatus(null)
        val reply = when {
          problem?.signedOut == true -> words.getString(R.string.assistant_session_over)
          problem != null -> problem.reason ?: words.getString(R.string.assistant_no_answer)
          task != null && added == true -> words.getString(R.string.assistant_task_added, task)
          task != null -> words.getString(R.string.assistant_task_failed)
          needsApp(answer.orEmpty()) -> words.getString(R.string.assistant_needs_app)
          else -> answer.orEmpty()
        }
        say(reply, mine = false)
        if (problem == null && task == null && needsApp(answer.orEmpty())) {
          handOver.visibility = View.VISIBLE
        } else if (problem == null) {
          turns.add("user" to question)
          turns.add("assistant" to reply)
        }
        if (added == true) AssistantWidget.refresh(app)
        if (spoken) speak(reply)
      }
    }
  }

  private class Outcome(val answer: String?, val problem: AssistantData.Unanswered?)

  private fun answerTo(app: Context, turns: List<Pair<String, String>>): Outcome = try {
    // It answers questions about the tasks and notifications too.
    AssistantData.freshen(app, LISTS_FRESH_MS)
    Outcome(AssistantData.ask(app, instructions(app), turns), null)
  } catch (e: AssistantData.Unanswered) {
    Outcome(null, e)
  } catch (e: Exception) {
    Log.w(TAG, "No answer", e)
    Outcome(null, AssistantData.Unanswered(null))
  }

  private fun addTask(text: String, spoken: Boolean) {
    say(text, mine = true)
    busy = true
    val app = applicationContext
    thread {
      val added = AssistantData.addTask(app, text)
      if (added) AssistantData.freshen(app, 0)
      runOnUiThread {
        if (isFinishing || isDestroyed) return@runOnUiThread
        busy = false
        val reply = words.getString(if (added) R.string.assistant_task_added else R.string.assistant_task_failed, text)
        say(reply, mine = false)
        if (added) AssistantWidget.refresh(app)
        if (spoken) speak(reply)
      }
    }
  }

  /** The task when the AI answered "ADD_TASK: …". */
  private fun taskIn(answer: String): String? {
    val line = answer.lineSequence().map { it.trim() }.firstOrNull { it.startsWith(ADD_TASK, ignoreCase = true) }
    return line?.substring(ADD_TASK.length)?.trim()?.trim('"', '“', '”')?.ifEmpty { null }
  }

  private fun needsApp(answer: String) = answer.length < 80 && answer.contains(OPEN_APP, ignoreCase = true)

  private fun instructions(context: Context): String {
    val now = SimpleDateFormat("EEEE, d MMMM yyyy, HH:mm", Locale.ENGLISH).format(Date())
    val lists = AssistantData.summary(context)
    return listOf(
      "You are Connect AI, the assistant of the Connect app, answering in a small window on the phone's home screen.",
      "Answer in ${if (bangla) "Bangla (Bengali script)" else "English"}, unless the user writes in another language. " +
        "Keep it short: one to three sentences of plain text. No markdown, no JSON.",
      "It is $now (${TimeZone.getDefault().id}).",
      lists,
      "Besides answering, you can do exactly one thing here: add a task to the user's task list. When the user " +
        "asks to add, save, note or remember something to do, or to be reminded of something, answer with only this line:\n" +
        "$ADD_TASK <the task, in the user's own words and language>",
      "For anything else that needs the Connect app itself (sending a message, calling someone, posting, opening a " +
        "screen, changing a setting, finishing or deleting a task, finding people), answer with only this word:\n$OPEN_APP",
      "Never say you did something that you cannot do here.",
    ).filter { it.isNotEmpty() }.joinToString("\n\n")
  }

  /** The app's own assistant takes over, with [text] in its field. */
  private fun continueInApp(text: String) {
    AssistantLaunch.handOver(this, text)
    finish()
  }

  // ---- Talking ----

  private fun listen() {
    if (busy || listening) return
    if (checkSelfPermission(Manifest.permission.RECORD_AUDIO) != PackageManager.PERMISSION_GRANTED) {
      askingForMicrophone = true
      requestPermissions(arrayOf(Manifest.permission.RECORD_AUDIO), MICROPHONE)
      return
    }
    if (!SpeechRecognizer.isRecognitionAvailable(this)) {
      showStatus(R.string.assistant_no_voice)
      input.requestFocus()
      return
    }
    speaker?.stop()
    if (speaker == null) prepareSpeaker()
    try {
      val heard = SpeechRecognizer.createSpeechRecognizer(this)
      recognizer = heard
      heard.setRecognitionListener(ears)
      heard.startListening(
        Intent(RecognizerIntent.ACTION_RECOGNIZE_SPEECH)
          .putExtra(RecognizerIntent.EXTRA_LANGUAGE_MODEL, RecognizerIntent.LANGUAGE_MODEL_FREE_FORM)
          .putExtra(RecognizerIntent.EXTRA_LANGUAGE, if (bangla) "bn-BD" else "en-US")
          .putExtra(RecognizerIntent.EXTRA_PARTIAL_RESULTS, true)
          .putExtra(RecognizerIntent.EXTRA_MAX_RESULTS, 1)
          .putExtra(RecognizerIntent.EXTRA_CALLING_PACKAGE, packageName),
      )
      listening = true
      showStatus(R.string.assistant_listening)
      showAction()
    } catch (e: Exception) {
      Log.w(TAG, "Could not listen", e)
      stopListening()
      showStatus(R.string.assistant_no_voice)
    }
  }

  private fun stopListening() {
    listening = false
    try {
      recognizer?.destroy()
    } catch (_: Exception) {
      // It was gone already.
    }
    recognizer = null
    if (::action.isInitialized) showAction()
  }

  private val ears = object : RecognitionListener {
    override fun onReadyForSpeech(params: Bundle?) = Unit
    override fun onBeginningOfSpeech() = Unit
    override fun onRmsChanged(rmsdB: Float) = Unit
    override fun onBufferReceived(buffer: ByteArray?) = Unit
    override fun onEndOfSpeech() = Unit
    override fun onEvent(eventType: Int, params: Bundle?) = Unit

    override fun onPartialResults(partialResults: Bundle?) {
      val heard = first(partialResults)
      if (listening && heard.isNotEmpty()) {
        input.setText(heard)
        input.setSelection(input.text.length)
      }
    }

    override fun onResults(results: Bundle?) {
      val heard = first(results).ifEmpty { input.text.toString() }
      stopListening()
      if (heard.isBlank()) showStatus(R.string.assistant_not_heard) else send(heard, spoken = true)
    }

    override fun onError(error: Int) {
      if (!listening) return
      val heard = input.text.toString()
      stopListening()
      when {
        heard.isNotBlank() -> send(heard, spoken = true)
        error == SpeechRecognizer.ERROR_INSUFFICIENT_PERMISSIONS -> showStatus(R.string.assistant_mic_denied)
        error == SpeechRecognizer.ERROR_NO_MATCH || error == SpeechRecognizer.ERROR_SPEECH_TIMEOUT ->
          showStatus(R.string.assistant_not_heard)
        else -> showStatus(R.string.assistant_no_voice)
      }
    }

    private fun first(results: Bundle?) =
      results?.getStringArrayList(SpeechRecognizer.RESULTS_RECOGNITION)?.firstOrNull().orEmpty().trim()
  }

  override fun onRequestPermissionsResult(code: Int, permissions: Array<out String>, results: IntArray) {
    super.onRequestPermissionsResult(code, permissions, results)
    if (code != MICROPHONE) return
    askingForMicrophone = false
    if (results.firstOrNull() == PackageManager.PERMISSION_GRANTED) listen()
    else showStatus(R.string.assistant_mic_denied)
  }

  /** A spoken question gets a spoken answer, when the phone has a voice for the language. */
  private fun prepareSpeaker() {
    speaker = TextToSpeech(applicationContext) { state ->
      val voice = speaker
      if (state != TextToSpeech.SUCCESS || voice == null) return@TextToSpeech
      val fits = try {
        voice.setLanguage(if (bangla) Locale("bn", "BD") else Locale.US)
      } catch (_: Exception) {
        TextToSpeech.LANG_NOT_SUPPORTED
      }
      speakerReady = fits >= TextToSpeech.LANG_AVAILABLE
      toSpeak?.let { speak(it) }
    }
  }

  private fun speak(text: String) {
    if (!speakerReady) {
      // Still starting: said as soon as it can.
      toSpeak = text
      return
    }
    toSpeak = null
    try {
      speaker?.speak(text, TextToSpeech.QUEUE_FLUSH, null, "answer")
    } catch (e: Exception) {
      Log.w(TAG, "Could not speak", e)
    }
  }

  // ---- Leaving ----

  override fun onStop() {
    super.onStop()
    // Left for the home screen or another app: the next tap starts fresh.
    if (!isChangingConfigurations && !askingForMicrophone) finish()
  }

  override fun finish() {
    super.finish()
    overridePendingTransition(0, android.R.anim.fade_out)
  }

  override fun onDestroy() {
    stopListening()
    try {
      speaker?.stop()
      speaker?.shutdown()
    } catch (_: Exception) {
      // Nothing was being said.
    }
    speaker = null
    super.onDestroy()
  }

  private fun dp(value: Int) = (value * resources.displayMetrics.density + 0.5f).toInt()

  companion object {
    private const val TAG = "ConnectAssistant"
    private const val ACTION = "com.connect.app.assistant.sheet."

    /** Besides [AssistantLaunch.ASK] and [AssistantLaunch.VOICE]: what is typed or said becomes a task. */
    const val TASK = "task"

    private const val ADD_TASK = "ADD_TASK:"
    private const val OPEN_APP = "OPEN_APP"
    private const val MICROPHONE = 1
    private const val MAX_QUESTION = 2000
    private const val HISTORY = 6
    private const val LISTS_FRESH_MS = 2 * 60_000L

    /** Adds what was said under the rest: the person's words in a bubble at the end, an answer plain. */
    fun addLine(talk: LinearLayout, text: String, mine: Boolean) {
      val context = talk.context
      fun dp(value: Int) = (value * context.resources.displayMetrics.density + 0.5f).toInt()
      val line = TextView(context).apply {
        this.text = text
        textSize = 16f
        setTextIsSelectable(!mine)
        setTextColor(context.getColor(if (mine) R.color.assistant_hint else R.color.assistant_text))
        setLineSpacing(0f, 1.15f)
        if (mine) {
          setBackgroundResource(R.drawable.assistant_bubble)
          setPadding(dp(14), dp(8), dp(14), dp(8))
        }
      }
      val place = LinearLayout.LayoutParams(ViewGroup.LayoutParams.WRAP_CONTENT, ViewGroup.LayoutParams.WRAP_CONTENT)
      place.gravity = if (mine) Gravity.END else Gravity.START
      place.topMargin = dp(if (talk.childCount == 0) 4 else 12)
      if (mine) place.marginStart = dp(40)
      talk.addView(line, place)
    }

    /** For a widget button. [kind]: [AssistantLaunch.ASK], [AssistantLaunch.VOICE] or [TASK]. */
    fun open(context: Context, kind: String): PendingIntent =
      PendingIntent.getActivity(
        context,
        0, // The action in the intent is what tells them apart.
        Intent(context, AssistantSheetActivity::class.java)
          .setAction(ACTION + kind)
          .addFlags(Intent.FLAG_ACTIVITY_NEW_TASK or Intent.FLAG_ACTIVITY_NO_ANIMATION),
        PendingIntent.FLAG_UPDATE_CURRENT or PendingIntent.FLAG_IMMUTABLE,
      )
  }
}
