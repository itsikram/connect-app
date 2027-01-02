package com.connect.app.privatebrowser

import com.facebook.react.uimanager.ReactStylesDiffMap
import com.facebook.react.uimanager.StateWrapper
import com.facebook.react.uimanager.ThemedReactContext
import com.reactnativecommunity.webview.RNCWebViewManager
import com.reactnativecommunity.webview.RNCWebViewWrapper

/**
 * The app's ordinary WebView. One whose nativeID names a private identity gets
 * that identity first: Android takes a profile only before anything is loaded,
 * and the address is among the props set right after the view is made.
 */
class PrivateWebViewManager : RNCWebViewManager() {
  override fun createViewInstance(
    reactTag: Int,
    reactContext: ThemedReactContext,
    initialProps: ReactStylesDiffMap?,
    stateWrapper: StateWrapper?,
  ): RNCWebViewWrapper {
    val id = initialProps?.takeIf { it.hasKey("nativeID") }?.getString("nativeID")
    pending = id?.takeIf { it.startsWith(PrivateSessions.PREFIX) }
    try {
      return super.createViewInstance(reactTag, reactContext, initialProps, stateWrapper)
    } finally {
      pending = null
    }
  }

  // Views are made on the main thread, one at a time.
  private var pending: String? = null

  override fun createViewInstance(context: ThemedReactContext): RNCWebViewWrapper {
    val wrapper = super.createViewInstance(context)
    pending?.let { PrivateSessions.apply(wrapper.webView, it) }
    return wrapper
  }
}
