package com.connect.app.assistant

import android.content.Context
import com.connect.app.AccountStore
import org.json.JSONArray
import org.json.JSONObject
import java.io.IOException
import java.net.HttpURLConnection
import java.net.URL
import java.net.URLEncoder

/**
 * What the widgets do without the app: the person's open tasks and newest
 * notifications, and questions to Connect AI, straight from the server, with
 * the session the app saved for pushes (AccountStore).
 *
 * The last lists are kept, so a widget can be drawn at once. They belong to
 * one session: after another sign-in they are not shown again.
 *
 * Every function that asks the server blocks: never on the main thread.
 */
object AssistantData {
  /** What the Connect AI widget shows: its shortcuts, or one of the lists. */
  const val HOME = "home"
  const val TASKS = "tasks"
  const val UPDATES = "updates"

  /** Why a list could not be loaded. */
  const val OFFLINE = "offline"
  const val SIGNED_OUT = "signedOut"

  /** [marked]: a notification nobody has seen yet. */
  class Item(val id: String, val text: String, val marked: Boolean)

  /** [count]: open tasks, or unseen notifications; there may be more than [items]. */
  class Page(
    val mode: String,
    val items: List<Item>,
    val count: Int,
    val loading: Boolean,
    val problem: String?,
    val loadedAt: Long,
  )

  private const val PREFS = "connect_assistant_widget"
  private const val KEY_MODE = "mode"
  private const val KEY_OWNER = "owner"
  private const val KEY_PRIVATE = "private"
  private const val KEY_LOADING = "loading_since"
  private const val KEY_PROBLEM = "problem"
  private const val KEY_AI = "ai"
  private const val KEY_AI_AT = "ai_at"

  private const val KEPT = 30
  private const val LOADING_MS = 25_000L
  private const val AI_SETTINGS_MS = 10 * 60_000L

  internal fun prefs(context: Context) =
    context.applicationContext.getSharedPreferences(PREFS, Context.MODE_PRIVATE)

  private fun token(context: Context) = AccountStore.tokenFor(context, null)

  private fun base(context: Context) = AccountStore.apiBaseUrl(context).trimEnd('/')

  /** Is someone signed in, as far as this phone knows? */
  fun signedIn(context: Context): Boolean = token(context).isNotBlank() && base(context).isNotBlank()

  /**
   * Connect is locked with App Lock: nothing personal on the home screen, the
   * buttons open the app as they did before.
   */
  fun isPrivate(context: Context): Boolean = prefs(context).getBoolean(KEY_PRIVATE, false)

  /** true when it changed. */
  fun setPrivate(context: Context, value: Boolean): Boolean {
    if (isPrivate(context) == value) return false
    prefs(context).edit().putBoolean(KEY_PRIVATE, value).apply()
    return true
  }

  /** May the widgets show this person's own things? */
  fun canShowLists(context: Context): Boolean = signedIn(context) && !isPrivate(context)

  /** Tells one session from the next, without keeping the session itself. */
  internal fun owner(context: Context) = token(context).hashCode().toString()

  fun mode(context: Context): String {
    val mode = prefs(context).getString(KEY_MODE, HOME) ?: HOME
    return if ((mode == TASKS || mode == UPDATES) && canShowLists(context)) mode else HOME
  }

  fun show(context: Context, mode: String) {
    prefs(context).edit()
      .putString(KEY_MODE, if (mode == TASKS || mode == UPDATES) mode else HOME)
      .remove(KEY_PROBLEM)
      .apply()
  }

  fun page(context: Context): Page {
    val mode = mode(context)
    val prefs = prefs(context)
    val mine = prefs.getString(KEY_OWNER, null) == owner(context)
    val kept = if (mode != HOME && mine) prefs.getString(mode, null) else null
    val items = ArrayList<Item>()
    var count = 0
    var loadedAt = 0L
    try {
      if (kept != null) {
        val json = JSONObject(kept)
        count = json.optInt("count")
        loadedAt = json.optLong("at")
        val list = json.optJSONArray("items") ?: JSONArray()
        for (i in 0 until list.length()) {
          val item = list.getJSONObject(i)
          items.add(Item(item.optString("id"), item.optString("text"), item.optBoolean("marked")))
        }
      }
    } catch (_: Exception) {
      items.clear()
    }
    val since = prefs.getLong(KEY_LOADING, 0L)
    return Page(
      mode,
      items,
      count,
      loading = System.currentTimeMillis() - since in 0 until LOADING_MS,
      problem = prefs.getString(KEY_PROBLEM, null),
      loadedAt = loadedAt,
    )
  }

  fun loadingStarted(context: Context) {
    prefs(context).edit().putLong(KEY_LOADING, System.currentTimeMillis()).apply()
  }

  /** Asks the server for the list on show and keeps it, or the reason it failed. */
  fun load(context: Context, mode: String) {
    val problem = fetch(context, mode)
    val editor = prefs(context).edit().remove(KEY_LOADING)
    if (problem == null) editor.remove(KEY_PROBLEM) else editor.putString(KEY_PROBLEM, problem)
    editor.apply()
  }

  /** Asks the server for the list of [mode] and keeps it. The reason when it failed. */
  private fun fetch(context: Context, mode: String): String? {
    val owner = owner(context)
    return try {
      val answer = call(context, "GET", if (mode == TASKS) "/tasks" else "/notification?limit=20")
      when {
        answer.code == 401 || answer.code == 403 -> SIGNED_OUT
        answer.code !in 200..299 -> OFFLINE
        else -> {
          val kept = if (mode == TASKS) tasks(answer.body) else updates(answer.body)
          val prefs = prefs(context)
          val editor = prefs.edit()
          // The lists of the session before are nobody's business now.
          if (prefs.getString(KEY_OWNER, null) != owner) editor.remove(TASKS).remove(UPDATES)
          editor.putString(mode, kept.toString()).putString(KEY_OWNER, owner).apply()
          null
        }
      }
    } catch (_: Exception) {
      OFFLINE
    }
  }

  /**
   * Both lists, loaded again when they are older than [olderThanMs]: Connect AI
   * answers questions about them. Nothing while App Lock is on.
   */
  fun freshen(context: Context, olderThanMs: Long) {
    if (!canShowLists(context)) return
    val prefs = prefs(context)
    val mine = prefs.getString(KEY_OWNER, null) == owner(context)
    for (mode in listOf(TASKS, UPDATES)) {
      val at = try {
        if (mine) JSONObject(prefs.getString(mode, null) ?: "{}").optLong("at") else 0L
      } catch (_: Exception) {
        0L
      }
      if (System.currentTimeMillis() - at !in 0 until olderThanMs) fetch(context, mode)
    }
  }

  private fun kept(items: List<Item>, count: Int) = JSONObject()
    .put("count", count)
    .put("at", System.currentTimeMillis())
    .put(
      "items",
      JSONArray().apply {
        items.take(KEPT).forEach {
          put(JSONObject().put("id", it.id).put("text", it.text).put("marked", it.marked))
        }
      },
    )

  internal fun idOf(json: JSONObject) = json.optString("_id").ifBlank { json.optString("id") }

  /** The tasks that are not done, the ones with a time first, soonest first. */
  private fun tasks(body: String): JSONObject {
    val list = JSONObject(body).optJSONArray("tasks") ?: JSONArray()
    val open = ArrayList<Pair<String, Item>>()
    for (i in 0 until list.length()) {
      val task = list.optJSONObject(i) ?: continue
      val text = plain(task.optString("text"))
      if (task.optBoolean("completed") || text.isEmpty() || idOf(task).isEmpty()) continue
      val time = if (task.isNull("taskTime")) "" else task.optString("taskTime")
      open.add(time to Item(idOf(task), text, false))
    }
    // ISO times sort as text; "~" puts the ones without a time after them.
    val sorted = open.sortedBy { it.first.ifEmpty { "~" } }.map { it.second }
    return kept(sorted, sorted.size)
  }

  private fun updates(body: String): JSONObject {
    val text = body.trim()
    val list = if (text.startsWith("[")) JSONArray(text) else JSONObject(text).let {
      it.optJSONArray("notifications") ?: it.optJSONArray("data") ?: JSONArray()
    }
    val items = ArrayList<Item>()
    for (i in 0 until list.length()) {
      val one = list.optJSONObject(i) ?: continue
      val words = plain(one.optString("text").ifBlank { one.optString("title") })
      if (words.isEmpty() || words == "null") continue
      items.add(Item(idOf(one), words, !one.optBoolean("isSeen")))
    }
    return kept(items, items.count { it.marked })
  }

  /** One line of plain text: no tags, no line breaks. */
  internal fun plain(text: String) =
    text.replace(Regex("<[^>]{0,200}>"), " ").replace(Regex("\\s+"), " ").trim()

  /** Takes a task out of the kept list at once: the tick feels immediate. */
  fun forgetTask(context: Context, id: String) {
    val prefs = prefs(context)
    try {
      val json = JSONObject(prefs.getString(TASKS, null) ?: return)
      val list = json.optJSONArray("items") ?: return
      val left = JSONArray()
      for (i in 0 until list.length()) {
        val item = list.getJSONObject(i)
        if (item.optString("id") != id) left.put(item)
      }
      if (left.length() == list.length()) return
      json.put("items", left).put("count", maxOf(0, json.optInt("count") - 1))
      prefs.edit().putString(TASKS, json.toString()).apply()
    } catch (_: Exception) {
      // The next load puts it right.
    }
  }

  /** Marks a task as done on the server. */
  fun finishTask(context: Context, id: String): Boolean = try {
    val path = "/tasks/" + URLEncoder.encode(id, "UTF-8")
    call(context, "PUT", path, JSONObject().put("completed", true)).code in 200..299
  } catch (_: Exception) {
    false
  }

  /** Adds a task; false when the server did not take it. */
  fun addTask(context: Context, text: String): Boolean = try {
    call(context, "POST", "/tasks", JSONObject().put("text", text.trim().take(500))).code in 200..299
  } catch (_: Exception) {
    false
  }

  /** What went wrong with a question, in words for the person: [reason] is from the server. */
  class Unanswered(val reason: String?, val signedOut: Boolean = false) : Exception(reason)

  /**
   * Connect AI's answer. [turns]: who said it ("user" or "assistant") and what,
   * oldest first, the question last.
   */
  @Throws(Unanswered::class)
  fun ask(context: Context, system: String, turns: List<Pair<String, String>>): String {
    val (provider, model) = aiSettings(context)
    val messages = JSONArray()
    turns.forEach { (role, content) -> messages.put(JSONObject().put("role", role).put("content", content)) }
    val body = JSONObject()
      .put("provider", provider)
      .put("model", model)
      .put("system", system)
      .put("messages", messages)
      .put("temperature", 0.4)
      .put("maxTokens", 500)
      .put("json", false)
      .put("useTools", false)
    val answer = try {
      // Cursor's agent starts a machine first; the others answer in seconds.
      call(context, "POST", "/ai-chat/complete", body, wait = if (provider == "cursor") 90_000 else 45_000)
    } catch (_: IOException) {
      throw Unanswered(null)
    }
    if (answer.code == 401 || answer.code == 403) throw Unanswered(null, signedOut = true)
    val json = try {
      JSONObject(answer.body)
    } catch (_: Exception) {
      JSONObject()
    }
    if (answer.code !in 200..299) throw Unanswered(json.optString("message").trim().ifEmpty { null })
    return json.optString("text").trim().ifEmpty { throw Unanswered(null) }
  }

  /** The AI and model chosen in Connect Admin, asked for every ten minutes at most. */
  private fun aiSettings(context: Context): Pair<String, String> {
    val prefs = prefs(context)
    var kept = prefs.getString(KEY_AI, null)
    if (kept == null || System.currentTimeMillis() - prefs.getLong(KEY_AI_AT, 0L) !in 0 until AI_SETTINGS_MS) {
      val answer = try {
        call(context, "GET", "/ai-chat/providers", wait = 12_000)
      } catch (_: IOException) {
        throw Unanswered(null)
      }
      if (answer.code == 401 || answer.code == 403) throw Unanswered(null, signedOut = true)
      if (answer.code in 200..299) {
        kept = answer.body
        prefs.edit().putString(KEY_AI, kept).putLong(KEY_AI_AT, System.currentTimeMillis()).apply()
      }
    }
    val json = try {
      JSONObject(kept ?: "{}")
    } catch (_: Exception) {
      JSONObject()
    }
    val enabled = json.optJSONObject("enabled")
    val configured = json.optJSONObject("configured")
    fun usable(name: String) = enabled?.optBoolean(name, true) != false && configured?.optBoolean(name) == true
    val chosen = json.optString("defaultProvider").ifBlank { "gemini" }
    val provider = if (usable(chosen)) chosen else DEFAULT_MODELS.keys.firstOrNull { usable(it) } ?: chosen
    val model = json.optJSONObject("models")?.optString(provider).orEmpty().ifBlank { DEFAULT_MODELS[provider].orEmpty() }
    return provider to model
  }

  /** As in the app: src/services/aiAgentService.ts. */
  private val DEFAULT_MODELS = linkedMapOf(
    "gemini" to "gemini-3.8-flash",
    "claude" to "claude-opus-5-6",
    "openai" to "gpt-4o-mini",
    "cursor" to "composer-2.5",
    "grok" to "grok-3-mini",
    "groq" to "openai/gpt-oss-20b",
    "ollama" to "llama3.1:8b",
  )

  /** The open tasks and newest notifications in a few lines, for the AI. */
  fun summary(context: Context): String {
    if (!canShowLists(context)) return ""
    val prefs = prefs(context)
    if (prefs.getString(KEY_OWNER, null) != owner(context)) return ""
    fun lines(key: String, title: String, max: Int): String = try {
      val json = JSONObject(prefs.getString(key, null) ?: return "")
      val list = json.optJSONArray("items") ?: JSONArray()
      val texts = (0 until minOf(max, list.length())).map { "- " + list.getJSONObject(it).optString("text").take(160) }
      "$title (${json.optInt("count")}):\n" + texts.joinToString("\n").ifEmpty { "- none" }
    } catch (_: Exception) {
      ""
    }
    return listOf(
      lines(TASKS, "The user's open tasks", 12),
      lines(UPDATES, "The user's newest notifications, unseen", 8),
    ).filter { it.isNotEmpty() }.joinToString("\n\n")
  }

  internal class Answer(val code: Int, val body: String)

  @Throws(IOException::class)
  internal fun call(
    context: Context,
    method: String,
    path: String,
    body: JSONObject? = null,
    wait: Int = 5000,
  ): Answer {
    val token = token(context)
    val base = base(context)
    if (token.isBlank() || base.isBlank()) return Answer(401, "")
    val connection = URL(base + path).openConnection() as HttpURLConnection
    try {
      connection.requestMethod = method
      connection.connectTimeout = 4000
      connection.readTimeout = wait
      connection.setRequestProperty("Authorization", token)
      connection.setRequestProperty("Accept", "application/json")
      if (body != null) {
        connection.setRequestProperty("Content-Type", "application/json")
        connection.doOutput = true
        connection.outputStream.use { it.write(body.toString().toByteArray(Charsets.UTF_8)) }
      }
      val code = connection.responseCode
      val stream = if (code in 200..299) connection.inputStream else connection.errorStream
      return Answer(code, stream?.bufferedReader(Charsets.UTF_8)?.use { it.readText() }.orEmpty())
    } finally {
      connection.disconnect()
    }
  }
}
