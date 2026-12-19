package com.connect.app.download

import com.facebook.react.bridge.ReactApplicationContext
import com.facebook.react.bridge.ReactContextBaseJavaModule
import com.facebook.react.bridge.ReactMethod

/** Lets the download queue (src/lib/downloadQueue.ts) run DownloadService. */
class DownloadModule(private val reactContext: ReactApplicationContext) :
  ReactContextBaseJavaModule(reactContext) {

  override fun getName() = "ConnectDownloads"

  @ReactMethod
  fun start(title: String) = DownloadService.start(reactContext.applicationContext, title)

  /** percent below 0: not known yet. */
  @ReactMethod
  fun update(title: String, text: String, percent: Int) = DownloadService.update(title, text, percent)

  @ReactMethod
  fun stop() = DownloadService.stop()

  // The app's code is starting again (account switch): its queue is gone.
  override fun invalidate() {
    DownloadService.stop()
    super.invalidate()
  }
}
