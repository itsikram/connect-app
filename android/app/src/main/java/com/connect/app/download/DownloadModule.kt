package com.connect.app.download

import com.facebook.react.bridge.LifecycleEventListener
import com.facebook.react.bridge.ReactApplicationContext
import com.facebook.react.bridge.ReactContextBaseJavaModule
import com.facebook.react.bridge.ReactMethod
import com.facebook.react.common.LifecycleState

/**
 * Lets the download queue (src/lib/downloadQueue.ts) run DownloadService, and
 * tells that service when Connect comes to the screen or leaves it.
 */
class DownloadModule(private val reactContext: ReactApplicationContext) :
  ReactContextBaseJavaModule(reactContext), LifecycleEventListener {

  override fun getName() = "ConnectDownloads"

  override fun initialize() {
    super.initialize()
    DownloadService.setAppOnScreen(reactContext.lifecycleState == LifecycleState.RESUMED)
    reactContext.addLifecycleEventListener(this)
  }

  @ReactMethod
  fun start() = DownloadService.start(reactContext.applicationContext)

  @ReactMethod
  fun stop() = DownloadService.stop()

  override fun onHostResume() = DownloadService.setAppOnScreen(true)

  override fun onHostPause() = DownloadService.setAppOnScreen(false)

  override fun onHostDestroy() = Unit

  // The app's code is starting again (account switch): its queue is gone.
  override fun invalidate() {
    reactContext.removeLifecycleEventListener(this)
    DownloadService.stop()
    super.invalidate()
  }
}
