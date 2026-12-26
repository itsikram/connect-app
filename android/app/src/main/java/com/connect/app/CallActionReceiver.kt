package com.connect.app

import android.content.BroadcastReceiver
import android.content.Context
import android.content.Intent
import android.os.Handler
import android.os.Looper
import java.util.concurrent.atomic.AtomicBoolean
import kotlin.concurrent.thread

class CallActionReceiver : BroadcastReceiver() {
  override fun onReceive(context: Context, intent: Intent?) {
    if (intent?.action != ACTION_DECLINE) return

    val accountId = intent.getStringExtra("accountId")
    // The app shows no call of another account, so it has nothing to end.
    if (!AccountStore.isOther(context, accountId)) {
      IncomingCallStore.savePendingFromIntent(context, intent)
    }
    val channelName = intent.getStringExtra("channelName")
    IncomingCallNotifier.cancel(context, channelName)
    LockScreenCallMode.releaseIfNoCall()

    val call = listOf("callerId", "channelName", "isAudio", "accountId")
      .mapNotNull { key -> intent.getStringExtra(key)?.let { key to it } }
      .toMap()
    if (call["callerId"].isNullOrEmpty() || call["channelName"].isNullOrEmpty()) return
    // Android may end the app as soon as this returns, and the caller would go
    // on hearing it ring. It allows about 10 seconds, however slow the network.
    val pending = goAsync()
    val finished = AtomicBoolean(false)
    val finish = Runnable { if (finished.compareAndSet(false, true)) pending.finish() }
    Handler(Looper.getMainLooper()).postDelayed(finish, 8_000L)
    val app = context.applicationContext
    thread(name = "call-decline") {
      try {
        IncomingCallServer.decline(app, call)
      } finally {
        finish.run()
      }
    }
  }

  companion object {
    const val ACTION_DECLINE = "com.connect.app.DECLINE_INCOMING_CALL"
  }
}
