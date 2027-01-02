package com.connect.app.privatebrowser

import com.facebook.react.ReactPackage
import com.facebook.react.ViewManagerOnDemandReactPackage
import com.facebook.react.bridge.NativeModule
import com.facebook.react.bridge.ReactApplicationContext
import com.facebook.react.uimanager.ViewManager
import com.reactnativecommunity.webview.RNCWebViewManagerImpl

/**
 * React Native asks packages of this kind for a view before all others, so
 * [PrivateWebViewManager] stands in for react-native-webview's own manager.
 */
class PrivateBrowserPackage : ReactPackage, ViewManagerOnDemandReactPackage {
  override fun createNativeModules(reactContext: ReactApplicationContext): List<NativeModule> =
    listOf(PrivateBrowserModule(reactContext))

  override fun createViewManagers(reactContext: ReactApplicationContext): List<ViewManager<*, *>> =
    emptyList()

  override fun getViewManagerNames(reactContext: ReactApplicationContext): Collection<String> =
    listOf(RNCWebViewManagerImpl.NAME)

  override fun createViewManager(
    reactContext: ReactApplicationContext,
    viewManagerName: String,
  ): ViewManager<in Nothing, in Nothing>? =
    if (viewManagerName == RNCWebViewManagerImpl.NAME) PrivateWebViewManager() else null
}
