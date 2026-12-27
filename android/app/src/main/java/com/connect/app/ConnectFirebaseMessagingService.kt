package com.connect.app

import android.app.NotificationChannel
import android.app.NotificationManager
import android.app.PendingIntent
import android.content.Context
import android.content.Intent
import android.os.Build
import android.os.Bundle
import android.util.Log
import androidx.core.app.NotificationCompat
import com.connect.app.walkie.WalkieService
import com.google.firebase.messaging.RemoteMessage
import expo.modules.notifications.service.ExpoFirebaseMessagingService
import org.json.JSONObject

class ConnectFirebaseMessagingService : ExpoFirebaseMessagingService() {
  companion object {
    private const val TAG = "ConnectFCM"
    private const val PREFS = "connect_push"
    private const val TOKEN_KEY = "fcm_token"

    /** This phone's push address, or "" when it is not known yet. */
    fun pushToken(context: Context): String =
      context.getSharedPreferences(PREFS, Context.MODE_PRIVATE).getString(TOKEN_KEY, null).orEmpty()
  }

  override fun onNewToken(token: String) {
    super.onNewToken(token)
    // Persist rotation immediately. JavaScript re-registers this value with the
    // authenticated API the next time the user opens the app.
    getSharedPreferences(PREFS, MODE_PRIVATE)
      .edit()
      .putString(TOKEN_KEY, token)
      .apply()
    Log.i(TAG, "FCM token refreshed")
  }

  override fun onMessageReceived(remoteMessage: RemoteMessage) {
    val data = remoteMessage.data

    // Sent to an Expo push token (the app's fallback when it has no native
    // FCM token): Expo draws its own format, so only calls need handling here.
    val expoData = expoPayloadOf(data)
    if (AccountStore.isLoggedOut(applicationContext, (expoData ?: data)["accountId"])) return
    if (expoData != null) {
      when (expoData["type"]) {
        "incoming_call" -> if (ringIncomingCall(expoData)) return
        "speak_message", "speak-message" -> if (speakMessage(expoData, remoteMessage.sentTime)) return
        "walkie_invite" -> if (walkieInvite(expoData, remoteMessage)) return
        "missed_call" -> IncomingCallNotifier.cancelIfRingingFor(
          applicationContext, expoData["callerId"] ?: expoData["senderId"], expoData["channelName"]
        )
      }
      super.onMessageReceived(remoteMessage)
      return
    }

    if (data["type"] == "incoming_call") {
      if (!ringIncomingCall(data)) super.onMessageReceived(remoteMessage)
      return
    }

    // "Speak message": a friend asked this phone to read a message aloud.
    // It is data-only, so before this it fell through to showDataNotification
    // below and showed up as a plain "Connect" notification, unspoken.
    if (data["type"] == "speak_message" || data["type"] == "speak-message") {
      if (!speakMessage(data, remoteMessage.sentTime)) showDataNotification(data)
      return
    }

    // Walkie-talkie: join by itself for someone joined with before, or ask
    // with a notification whose Join really joins (WalkieService).
    if (data["type"] == "walkie_invite" && walkieInvite(data, remoteMessage)) return

    // The caller hung up or the call timed out (the server sends missed_call
    // in both cases, data-only so it always reaches this service): stop a
    // native ring still going for that caller, then show the missed-call
    // notification below as usual.
    if (data["type"] == "missed_call") {
      IncomingCallNotifier.cancelIfRingingFor(
        applicationContext, data["callerId"] ?: data["senderId"], data["channelName"]
      )
      // I answered or declined it on another device: it only had to stop ringing.
      if (!data["callHandled"].isNullOrEmpty()) return
      // Connect is open here and showed the call itself: nothing to add.
      if (!AccountStore.isOther(applicationContext, data["accountId"]) &&
        IncomingCallStore.reactRunning && IncomingCallStore.appInForeground
      ) return
    }

    // Notifications from a person arrive data-only with their avatar in
    // `image` (see avatarMulticastPayload on the server), so the OS never
    // draws them with the app logo. Hand them to Expo as a notification
    // message: it shows the image as the large icon and keeps the JS
    // foreground handler and tap navigation working. Also without an image
    // (somebody without a photo): a tap on the one drawn below opens the
    // app, not the chat.
    if (remoteMessage.notification == null && !data["title"].isNullOrBlank()) {
      super.onMessageReceived(withAvatarNotification(remoteMessage))
      return
    }

    // A data-only FCM message cannot be rendered by Android automatically.
    // Render it here because this service is also invoked after the app is
    // swiped away and the React Native runtime is unavailable.
    if (remoteMessage.notification == null && data.isNotEmpty()) {
      showDataNotification(data)
      return
    }

    super.onMessageReceived(remoteMessage)
  }

  /**
   * Backgrounded, locked or killed: ring natively. Handing the call to Expo
   * only posted a plain notification, and the JS fallback (a Notifee
   * foreground service) is not allowed to start from the background, so
   * nothing rang.
   * @return false when the app is on screen: the JS call screen rings in-app.
   */
  private fun ringIncomingCall(data: Map<String, String>): Boolean {
    // For another account signed in on this phone: no screen here can show it,
    // so it always rings natively, and only as a notification. The call screen
    // would open on the account in use. During a call it ends up as a missed
    // call, as it does for the account in use.
    if (AccountStore.isOther(applicationContext, data["accountId"])) {
      if (!OngoingCallService.isRunning) {
        IncomingCallNotifier.show(applicationContext, data, fullScreen = false)
      }
      return true
    }
    if (IncomingCallStore.reactRunning && IncomingCallStore.appInForeground) return false
    IncomingCallNotifier.show(applicationContext, data)
    if (IncomingCallStore.reactRunning) {
      // Let the running JS app know so the call screen is ready when it is opened.
      CallNotificationModule.emitIncomingCallRinging(data)
    }
    return true
  }

  /**
   * On screen, the app reads it out from the socket event (same as the web);
   * otherwise play it natively, since the JS runtime is frozen or gone.
   * @return true when handled (played, skipped as stale, or left to the app).
   */
  private fun speakMessage(data: Map<String, String>, sentAtMs: Long): Boolean {
    // The app only hears of messages to the account in use.
    val appReadsIt = !AccountStore.isOther(applicationContext, data["accountId"])
    if (appReadsIt && IncomingCallStore.reactRunning && IncomingCallStore.appInForeground) return true
    // Never two voices at once: during a walkie-talkie in the background the
    // message arrives as a notification instead of being read out.
    if (WalkieService.active) return false
    return SpokenMessageService.start(applicationContext, data, sentAtMs)
  }

  /**
   * On screen, the app deals with the invite from its socket (auto join or
   * the question); otherwise the service does, the app's page being frozen
   * or gone.
   * @return true when handled here or left to the app
   */
  private fun walkieInvite(data: Map<String, String>, remoteMessage: RemoteMessage): Boolean {
    val forAppInUse = !AccountStore.isOther(applicationContext, data["accountId"])
    if (forAppInUse && IncomingCallStore.reactRunning && IncomingCallStore.appInForeground) return true
    return WalkieService.onInvitePush(
      applicationContext, data, remoteMessage.sentTime,
      highPriority = remoteMessage.priority == RemoteMessage.PRIORITY_HIGH
    )
  }

  /** Our data from an Expo push, which carries it as JSON in `body`; null for other pushes. */
  private fun expoPayloadOf(data: Map<String, String>): Map<String, String>? {
    if (!data.containsKey("scopeKey") && !data.containsKey("experienceId")) return null
    val json = try {
      JSONObject(data["body"] ?: return null)
    } catch (_: Exception) {
      return null
    }
    val payload = HashMap<String, String>()
    json.keys().forEach { key -> if (!json.isNull(key)) payload[key] = json.get(key).toString() }
    return payload
  }

  /** Same message plus FCM notification fields (`gcm.n.*`) built from its data. */
  private fun withAvatarNotification(remoteMessage: RemoteMessage): RemoteMessage {
    val data = remoteMessage.data
    val bundle = Bundle(remoteMessage.toIntent().extras ?: Bundle())
    bundle.putString("gcm.n.e", "1")
    bundle.putString("gcm.n.title", data["title"])
    bundle.putString("gcm.n.body", data["body"] ?: data["message"] ?: "")
    data["image"]?.takeIf { it.isNotBlank() }?.let { bundle.putString("gcm.n.image", it) }
    val channelId = data["channelId"] ?: "messages_chat_peek_v3"
    // A sound picked for this sender has its own channel; make sure it exists.
    MessageSoundChannels.ensure(this, channelId)
    bundle.putString("gcm.n.android_channel_id", channelId)
    // Android 7 has no channels: the sound comes from here.
    when {
      channelId == MessageSoundChannels.SILENT_CHANNEL_ID -> {}
      MessageSoundChannels.soundIdOf(channelId) != null ->
        bundle.putString("gcm.n.sound2", "msg_${MessageSoundChannels.soundIdOf(channelId)}")
      else -> bundle.putString("gcm.n.sound2", "default")
    }
    return RemoteMessage(bundle)
  }

  private fun showDataNotification(data: Map<String, String>) {
    val channelId = data["channelId"] ?: "messages_chat_peek_v3"
    val title = data["title"] ?: "Connect"
    val body = data["body"] ?: data["message"] ?: "You have a new notification"
    val notificationId = (data["messageId"] ?: System.currentTimeMillis().toString()).hashCode()

    val manager = getSystemService(NotificationManager::class.java)
    val isSoundChannel = MessageSoundChannels.ensure(this, channelId)
    if (!isSoundChannel &&
      Build.VERSION.SDK_INT >= Build.VERSION_CODES.O &&
      manager.getNotificationChannel(channelId) == null
    ) {
      manager.createNotificationChannel(
        NotificationChannel(
          channelId,
          "Connect notifications",
          NotificationManager.IMPORTANCE_HIGH
        )
      )
    }

    val intent = Intent(this, MainActivity::class.java).apply {
      flags = Intent.FLAG_ACTIVITY_NEW_TASK or
        Intent.FLAG_ACTIVITY_CLEAR_TOP or
        Intent.FLAG_ACTIVITY_SINGLE_TOP
      putExtra("notificationData", HashMap(data))
      OwnIntent.sign(this@ConnectFirebaseMessagingService, this)
    }
    val pendingIntent = PendingIntent.getActivity(
      this,
      notificationId,
      intent,
      PendingIntent.FLAG_UPDATE_CURRENT or PendingIntent.FLAG_IMMUTABLE
    )

    val builder = NotificationCompat.Builder(this, channelId)
      .setSmallIcon(R.drawable.ic_notification)
      .setContentTitle(title)
      .setContentText(body)
      .setStyle(NotificationCompat.BigTextStyle().bigText(body))
      .setPriority(NotificationCompat.PRIORITY_HIGH)
      .setAutoCancel(true)
      .setContentIntent(pendingIntent)
      .setSubText(AccountStore.otherAccountName(this, data["accountId"]))
    NotificationAvatar.load(data["image"])?.let { builder.setLargeIcon(it) }
    // Android 7 (no channels): the per-connection sound, or none.
    if (channelId == MessageSoundChannels.SILENT_CHANNEL_ID) {
      builder.setSilent(true)
    } else {
      MessageSoundChannels.soundUri(this, channelId)?.let { builder.setSound(it) }
    }

    // A chat message becomes a conversation, with Reply, like the ones Expo draws.
    manager.notify(
      notificationId,
      ConversationNotifications.restyle(this, builder.build(), data, null, notificationId)
    )
  }
}
