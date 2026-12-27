package com.connect.app

import android.content.Context
import org.json.JSONObject
import java.net.HttpURLConnection
import java.net.URL

/** What the native side asks or tells the server about an incoming call. Blocking: not for the main thread. */
object IncomingCallServer {
  /**
   * "ringing", "accepted", "finished", or "unknown" when the server does not
   * know the call or cannot be reached (then nothing may be concluded).
   */
  fun stateOf(context: Context, data: Map<String, String>): String {
    val body = JSONObject()
      .put("channelName", data["channelName"].orEmpty())
      .put("callerId", callerOf(data))
    val reply = post(context, "/notification/call/state", data["accountId"], body) ?: return "unknown"
    return try {
      JSONObject(reply).optString("state").ifBlank { "unknown" }
    } catch (_: Exception) {
      "unknown"
    }
  }

  fun decline(context: Context, data: Map<String, String>) {
    val body = JSONObject()
      .put("callerId", callerOf(data))
      .put("channelName", data["channelName"].orEmpty())
      .put("isAudio", data["isAudio"] ?: "true")
      // So that the server tells my other phones to stop ringing, not this one.
      .put("pushToken", ConnectFirebaseMessagingService.pushToken(context))
    post(context, "/notification/call/reject-push", data["accountId"], body)
  }

  private fun callerOf(data: Map<String, String>) = (data["callerId"] ?: data["from"]).orEmpty()

  /** The reply's text, or null when it did not work out. */
  private fun post(context: Context, path: String, accountId: String?, body: JSONObject): String? {
    val apiBase = AccountStore.apiBaseUrl(context)
    val authToken = AccountStore.tokenFor(context, accountId)
    if (apiBase.isBlank() || authToken.isBlank()) return null
    var connection: HttpURLConnection? = null
    return try {
      connection = (URL(apiBase.trimEnd('/') + path).openConnection() as HttpURLConnection).apply {
        requestMethod = "POST"
        connectTimeout = 15_000
        readTimeout = 15_000
        setRequestProperty("Authorization", authToken)
        setRequestProperty("Content-Type", "application/json")
        doOutput = true
      }
      connection.outputStream.use { it.write(body.toString().toByteArray()) }
      if (connection.responseCode !in 200..299) null
      else connection.inputStream.bufferedReader().use { it.readText() }
    } catch (_: Exception) {
      null
    } finally {
      connection?.disconnect()
    }
  }
}
