package com.connect.app.walkie

import android.app.NotificationManager
import android.content.Context
import android.media.AudioManager
import android.os.Build
import com.connect.app.IncomingCallNotifier
import com.connect.app.OngoingCallService

/**
 * Who wins between the walkie-talkie and everything else that uses the
 * speaker or the microphone. The one place that decides on the Android side
 * (the JavaScript side has src/lib/walkieAutoJoin.ts):
 *
 *  - A phone call or a Connect call (ringing or running) always wins: no
 *    walkie-talkie starts, and a running one stops at once.
 *  - A spoken message that is playing is not talked over: the invite becomes
 *    a notification. A walkie-talkie that is playing is not talked over by a
 *    spoken message either (it becomes a notification, see
 *    ConnectFirebaseMessagingService).
 *  - On silent, vibrate or Do Not Disturb the phone stays quiet: the invite
 *    becomes a notification.
 *  - The microphone is only ever opened by the Talk button.
 */
object WalkiePolicy {
  /** A phone call or a Connect call is ringing or running. */
  fun callActive(context: Context): Boolean {
    if (OngoingCallService.isRunning || IncomingCallNotifier.activeCallerId != null) return true
    val audio = context.getSystemService(Context.AUDIO_SERVICE) as AudioManager
    return when (audio.mode) {
      AudioManager.MODE_IN_CALL, AudioManager.MODE_IN_COMMUNICATION, AudioManager.MODE_RINGTONE -> true
      else -> Build.VERSION.SDK_INT >= Build.VERSION_CODES.R && audio.mode == AudioManager.MODE_CALL_SCREENING
    }
  }

  /** Silent, vibrate or Do Not Disturb: nothing may start talking by itself. */
  fun quietMode(context: Context): Boolean {
    val audio = context.getSystemService(Context.AUDIO_SERVICE) as AudioManager
    if (audio.ringerMode != AudioManager.RINGER_MODE_NORMAL) return true
    val notifications = context.getSystemService(Context.NOTIFICATION_SERVICE) as NotificationManager
    return Build.VERSION.SDK_INT >= Build.VERSION_CODES.M &&
      notifications.currentInterruptionFilter != NotificationManager.INTERRUPTION_FILTER_ALL
  }

  enum class Invite { JOIN, ASK, DROP, IGNORE }

  /**
   * What to do with an invite that reached the phone while the app is not on
   * screen. [autoJoin] is the server's word that the person joined with this
   * connect before and left Auto join on.
   */
  fun onInvite(
    context: Context,
    autoJoin: Boolean,
    sessionRunning: Boolean,
    spokenMessagePlaying: Boolean,
    sameSession: Boolean = false
  ): Invite = decide(autoJoin, callActive(context), quietMode(context), sessionRunning, spokenMessagePlaying, sameSession)

  /** The rule itself, without Android (unit tested). */
  fun decide(
    autoJoin: Boolean,
    callActive: Boolean,
    quietMode: Boolean,
    sessionRunning: Boolean,
    spokenMessagePlaying: Boolean,
    sameSession: Boolean = false
  ): Invite = when {
    // Already talking with this person: a late or repeated invite for the
    // same session changes nothing (no second "wants to talk").
    sameSession -> Invite.IGNORE
    callActive -> Invite.DROP // the call rings and sounds as if nothing happened
    !autoJoin || quietMode || sessionRunning || spokenMessagePlaying -> Invite.ASK
    else -> Invite.JOIN
  }
}
