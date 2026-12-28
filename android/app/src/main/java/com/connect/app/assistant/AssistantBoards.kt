package com.connect.app.assistant

import android.content.Context
import com.connect.app.AccountStore
import org.json.JSONArray
import org.json.JSONObject
import java.net.URLEncoder

/**
 * What the Notes, Health and Ludo widgets show and do without the app: the
 * newest notes, today's health numbers, the games and invitations, straight
 * from the server with the session the app saved (see [AssistantData]).
 *
 * The last answer of each is kept, so a widget can be drawn at once. It names
 * its session: after another sign-in it is not shown again.
 *
 * Every function that asks the server blocks: never on the main thread.
 */
object AssistantBoards {
  const val NOTES = "notes"
  const val HEALTH = "health"
  const val LUDO = "ludo"
  val ALL = listOf(NOTES, HEALTH, LUDO)

  /** [json]: what was kept of the last answer; null when there is none for this session. */
  class Board(val json: JSONObject?, val loading: Boolean, val problem: String?, val loadedAt: Long)

  private const val LOADING_MS = 25_000L
  private const val KEPT_NOTES = 30
  private const val KEPT_GAMES = 20
  private const val KEY_LOCAL = "health_local"
  private const val KEY_OUTBOX = "pressure_outbox"

  /** A note or game id that may travel in an intent (as in [AssistantLaunch]). */
  private val ID = Regex("^[A-Za-z0-9_-]{1,64}$")

  private fun key(name: String) = "board_$name"
  private fun loadingKey(name: String) = "board_${name}_loading"
  private fun problemKey(name: String) = "board_${name}_problem"

  fun board(context: Context, name: String): Board {
    val prefs = AssistantData.prefs(context)
    val kept = try {
      prefs.getString(key(name), null)
        ?.let { JSONObject(it) }
        ?.takeIf { it.optString("owner") == AssistantData.owner(context) }
    } catch (_: Exception) {
      null
    }
    val since = prefs.getLong(loadingKey(name), 0L)
    return Board(
      kept,
      loading = System.currentTimeMillis() - since in 0 until LOADING_MS,
      problem = prefs.getString(problemKey(name), null),
      loadedAt = kept?.optLong("at") ?: 0L,
    )
  }

  fun loadingStarted(context: Context, name: String) {
    AssistantData.prefs(context).edit().putLong(loadingKey(name), System.currentTimeMillis()).apply()
  }

  /** Asks the server and keeps the answer, or the reason it failed. */
  fun load(context: Context, name: String) {
    val problem = try {
      fetch(context, name)
    } catch (_: Exception) {
      AssistantData.OFFLINE
    }
    val editor = AssistantData.prefs(context).edit().remove(loadingKey(name))
    if (problem == null) editor.remove(problemKey(name)) else editor.putString(problemKey(name), problem)
    editor.apply()
  }

  private fun problemOf(answer: AssistantData.Answer): String? = when {
    answer.code == 401 || answer.code == 403 -> AssistantData.SIGNED_OUT
    answer.code !in 200..299 -> AssistantData.OFFLINE
    else -> null
  }

  private fun fetch(context: Context, name: String): String? {
    val owner = AssistantData.owner(context)
    val kept = when (name) {
      NOTES -> {
        val answer = AssistantData.call(context, "GET", "/notes", wait = 10_000)
        problemOf(answer)?.let { return it }
        notes(answer.body)
      }
      HEALTH -> {
        val answer = AssistantData.call(context, "GET", "/fitness/dashboard", wait = 10_000)
        problemOf(answer)?.let { return it }
        health(answer.body)
      }
      else -> {
        val games = AssistantData.call(context, "GET", "/ludo/my-games", wait = 10_000)
        problemOf(games)?.let { return it }
        // Without the invitations the games are still worth showing.
        val invites = try {
          AssistantData.call(context, "GET", "/notification?limit=50", wait = 8000).takeIf { it.code in 200..299 }?.body
        } catch (_: Exception) {
          null
        }
        ludo(games.body, invites, AccountStore.activeId(context))
      }
    }
    kept.put("owner", owner).put("at", System.currentTimeMillis())
    AssistantData.prefs(context).edit().putString(key(name), kept.toString()).apply()
    return null
  }

  /** Changes what is kept, so a button feels immediate; the next load puts it right. */
  private fun change(context: Context, name: String, change: (JSONObject) -> Unit) {
    try {
      val prefs = AssistantData.prefs(context)
      val json = JSONObject(prefs.getString(key(name), null) ?: return)
      change(json)
      prefs.edit().putString(key(name), json.toString()).apply()
    } catch (_: Exception) {
      // Nothing kept, nothing to change.
    }
  }

  private fun line(text: String) = text.replace(Regex("\\s+"), " ").trim()

  private fun number(json: JSONObject?, name: String): Double =
    json?.optDouble(name, 0.0)?.takeIf { !it.isNaN() && !it.isInfinite() } ?: 0.0

  // ---- Notes ----

  class Note(val id: String, val title: String, val content: String)

  private fun notes(body: String): JSONObject {
    val list = JSONObject(body).optJSONArray("notes") ?: JSONArray()
    val items = JSONArray()
    for (i in 0 until list.length()) {
      if (items.length() >= KEPT_NOTES) break
      val note = list.optJSONObject(i) ?: continue
      val id = AssistantData.idOf(note)
      if (!ID.matches(id)) continue
      items.put(
        JSONObject()
          .put("id", id)
          .put("title", line(note.optString("title")).take(120))
          .put("text", line(note.optString("content").take(600)).take(200)),
      )
    }
    return JSONObject().put("count", list.length()).put("items", items)
  }

  /** The whole note, or null when it could not be read. */
  fun note(context: Context, id: String): Note? = try {
    val answer = AssistantData.call(context, "GET", "/notes/" + URLEncoder.encode(id, "UTF-8"), wait = 10_000)
    val note = if (answer.code in 200..299) JSONObject(answer.body).optJSONObject("note") else null
    note?.let { Note(AssistantData.idOf(it).ifEmpty { id }, it.optString("title"), it.optString("content")) }
  } catch (_: Exception) {
    null
  }

  /** Writes a new note ([id] null) or changes one; false when the server did not take it. */
  fun saveNote(context: Context, id: String?, title: String, content: String): Boolean = try {
    val body = JSONObject().put("title", title.trim().take(200)).put("content", content)
    val answer = if (id == null) {
      AssistantData.call(context, "POST", "/notes", body, wait = 10_000)
    } else {
      AssistantData.call(context, "PUT", "/notes/" + URLEncoder.encode(id, "UTF-8"), body, wait = 10_000)
    }
    answer.code in 200..299
  } catch (_: Exception) {
    false
  }

  fun deleteNote(context: Context, id: String): Boolean = try {
    AssistantData.call(context, "DELETE", "/notes/" + URLEncoder.encode(id, "UTF-8"), wait = 10_000).code in 200..299
  } catch (_: Exception) {
    false
  }

  // ---- Health ----

  private fun health(body: String): JSONObject {
    val json = JSONObject(body)
    val profile = json.optJSONObject("profile")
    val kept = JSONObject().put("plan", profile != null)
    if (profile == null) return kept
    val totals = json.optJSONObject("totals")
    val habits = json.optJSONObject("habits")
    // The score is a number in a little object; older servers sent the number alone.
    val score = json.optJSONObject("score")?.optInt("score", -1) ?: json.optInt("score", -1)
    return kept
      .put("score", score)
      .put("calories", number(totals, "calories"))
      .put("caloriesTarget", number(profile, "targetCalories"))
      .put("waterMl", number(habits, "waterMl"))
      .put("waterTarget", number(profile, "waterTargetMl"))
      .put("steps", number(habits, "steps"))
      .put("stepTarget", number(profile, "stepTarget"))
      .put("sleep", number(habits, "sleepHours"))
      .put("sleepTarget", number(profile, "sleepTargetHours"))
      .put("weight", number(json, "currentWeightKg").takeIf { it > 0 } ?: number(profile, "weightKg"))
  }

  /** A glass of water more, in what is kept; [addWater] tells the server. */
  fun bumpWater(context: Context, ml: Int) = change(context, HEALTH) {
    it.put("waterMl", (number(it, "waterMl") + ml).coerceIn(0.0, 10_000.0))
  }

  fun addWater(context: Context, ml: Int): Boolean = try {
    AssistantData.call(context, "PUT", "/fitness/daily", JSONObject().put("addWaterMl", ml), wait = 10_000).code in 200..299
  } catch (_: Exception) {
    false
  }

  /** [field]: "steps" or "sleepHours", today's whole number. */
  fun setDaily(context: Context, field: String, value: Double): Boolean = try {
    val body = JSONObject().put(field, if (field == "steps") value.toInt() else value)
    AssistantData.call(context, "PUT", "/fitness/daily", body, wait = 10_000).code in 200..299
  } catch (_: Exception) {
    false
  }

  fun addWeight(context: Context, kg: Double): Boolean = try {
    AssistantData.call(context, "POST", "/fitness/weight", JSONObject().put("weightKg", kg), wait = 10_000).code in 200..299
  } catch (_: Exception) {
    false
  }

  /**
   * Blood pressure and heart rate are measured in the app and stay on this
   * phone: the app tells the newest of each ([setLocal]), nothing is uploaded.
   * The Google Play version of Connect has neither.
   */
  fun hasVitals(context: Context): Boolean = context.packageName != "online.connectbd.app"

  /** 0: there is none. */
  class Vitals(val systolic: Int, val diastolic: Int, val pulse: Int, val bpm: Int)

  /** [json]: {"account", "pressure": {"systolic", "diastolic", "pulse", "at"}, "heart": {"bpm", "at"}}, or empty. */
  fun setLocal(context: Context, json: String) {
    val editor = AssistantData.prefs(context).edit()
    val valid = try {
      json.isNotBlank() && JSONObject(json).length() > 0
    } catch (_: Exception) {
      false
    }
    if (valid) editor.putString(KEY_LOCAL, json) else editor.remove(KEY_LOCAL)
    editor.apply()
  }

  private fun local(context: Context): JSONObject? = try {
    val account = AccountStore.activeId(context)
    AssistantData.prefs(context).getString(KEY_LOCAL, null)
      ?.let { JSONObject(it) }
      ?.takeIf { account.isNotEmpty() && it.optString("account") == account }
  } catch (_: Exception) {
    null
  }

  fun vitals(context: Context): Vitals {
    val local = if (hasVitals(context)) local(context) else null
    val pressure = local?.optJSONObject("pressure")
    return Vitals(
      pressure?.optInt("systolic") ?: 0,
      pressure?.optInt("diastolic") ?: 0,
      pressure?.optInt("pulse") ?: 0,
      local?.optJSONObject("heart")?.optInt("bpm") ?: 0,
    )
  }

  /** The limits of the app's own screen (src/lib/bloodPressure.ts). [pulse] 0: not measured. */
  fun pressureFits(systolic: Int, diastolic: Int, pulse: Int): Boolean =
    systolic in 60..260 && diastolic in 30..160 && diastolic < systolic && (pulse == 0 || pulse in 30..230)

  /**
   * A reading typed on the home screen. It waits here until the app takes it
   * into its own list ([takePressure]); the widget shows it at once.
   */
  fun addPressure(context: Context, systolic: Int, diastolic: Int, pulse: Int): Boolean {
    val account = AccountStore.activeId(context)
    if (account.isEmpty() || !pressureFits(systolic, diastolic, pulse)) return false
    val at = System.currentTimeMillis()
    val reading = JSONObject().put("systolic", systolic).put("diastolic", diastolic).put("at", at)
    reading.put("pulse", if (pulse > 0) pulse else JSONObject.NULL)
    return try {
      val prefs = AssistantData.prefs(context)
      val waiting = JSONArray(prefs.getString(KEY_OUTBOX, null) ?: "[]")
      // Never opened again? Then the oldest give way.
      val kept = JSONArray()
      for (i in maxOf(0, waiting.length() - 49) until waiting.length()) kept.put(waiting.get(i))
      kept.put(JSONObject(reading.toString()).put("account", account).put("id", "w$at"))
      val local = (local(context) ?: JSONObject()).put("account", account).put("pressure", reading)
      prefs.edit().putString(KEY_OUTBOX, kept.toString()).putString(KEY_LOCAL, local.toString()).apply()
      true
    } catch (_: Exception) {
      false
    }
  }

  /** The readings typed on the home screen for [account], once: a JSON list, or null. */
  @Synchronized
  fun takePressure(context: Context, account: String): String? = try {
    val prefs = AssistantData.prefs(context)
    val waiting = JSONArray(prefs.getString(KEY_OUTBOX, null) ?: "[]")
    val mine = JSONArray()
    val others = JSONArray()
    for (i in 0 until waiting.length()) {
      val one = waiting.getJSONObject(i)
      if (one.optString("account") == account) mine.put(one.apply { remove("account") }) else others.put(one)
    }
    if (mine.length() == 0) {
      null
    } else {
      val editor = prefs.edit()
      if (others.length() == 0) editor.remove(KEY_OUTBOX) else editor.putString(KEY_OUTBOX, others.toString())
      editor.apply()
      mine.toString()
    }
  } catch (_: Exception) {
    null
  }

  // ---- Ludo ----

  /**
   * [invitations]: the newest notifications, where the invitations are.
   * [me]: my profile id, to tell whose turn it is.
   */
  private fun ludo(games: String, invitations: String?, me: String): JSONObject {
    val list = JSONObject(games).optJSONArray("games") ?: JSONArray()
    val mine = ArrayList<JSONObject>()
    for (i in 0 until list.length()) {
      if (mine.size >= KEPT_GAMES) break
      val game = list.optJSONObject(i) ?: continue
      if (game.optBoolean("gameEnded")) continue
      val players = game.optJSONArray("players") ?: JSONArray()
      val names = ArrayList<String>()
      var seat = -1
      for (p in 0 until players.length()) {
        val player = players.optJSONObject(p) ?: continue
        val profile = when (val who = player.opt("profileId")) {
          is JSONObject -> AssistantData.idOf(who)
          is String -> who
          else -> ""
        }
        if (me.isNotEmpty() && profile == me) seat = p
        else line(player.optString("name")).take(24).takeIf { it.isNotEmpty() }?.let { names.add(it) }
      }
      val started = game.optBoolean("gameStarted")
      val paused = game.optBoolean("paused")
      val id = game.optString("gameId")
      mine.add(
        JSONObject()
          // An id that may not travel in an intent: the tap then opens Ludo's own list.
          .put("id", if (ID.matches(id)) id else "")
          .put("names", names.joinToString(", "))
          .put("started", started)
          .put("paused", paused)
          .put("turn", started && !paused && seat >= 0 && game.optInt("currentPlayer", -1) == seat),
      )
    }
    val invites = JSONArray()
    val asked = HashSet<String>()
    try {
      val all = JSONArray(invitations ?: "[]")
      for (i in 0 until all.length()) {
        val one = all.optJSONObject(i) ?: continue
        if (one.optString("type") != "ludo_invite") continue
        val data = when (val raw = one.opt("data")) {
          is JSONObject -> raw
          is String -> JSONObject(raw)
          else -> continue
        }
        val game = data.optString("gameId")
        val slot = data.optInt("slotIndex", -1)
        // One line for a game, also when the server kept two invitations to it.
        if (!ID.matches(game) || slot !in 0..3 || !asked.add(game)) continue
        val name = line(data.optString("inviterName").ifBlank { data.optString("name") }).take(40)
        invites.put(JSONObject().put("game", game).put("slot", slot).put("name", name))
      }
    } catch (_: Exception) {
      // No invitations then.
    }
    // My turn first: that is what the widget is looked at for.
    val sorted = JSONArray()
    mine.sortedByDescending { it.optBoolean("turn") }.forEach { sorted.put(it) }
    return JSONObject().put("games", sorted).put("invites", invites)
  }
}
