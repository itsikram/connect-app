package com.connect.app.privatebrowser

import android.app.DownloadManager
import android.content.Context
import android.net.Uri
import android.os.Build
import android.os.Environment
import android.util.Log
import android.webkit.URLUtil
import android.webkit.WebView
import android.widget.Toast
import androidx.webkit.ProfileStore
import androidx.webkit.UserAgentMetadata
import androidx.webkit.WebSettingsCompat
import androidx.webkit.WebStorageCompat
import androidx.webkit.WebViewCompat
import androidx.webkit.WebViewFeature

/**
 * The Private Browser's identities. Each one is a WebView profile: its own
 * cookies, storage and cache, apart from Facebook, YouTube and every other
 * page in the app. Main thread only.
 */
object PrivateSessions {
  /** src/lib/privateBrowser/identity.ts has the same. */
  const val PREFIX = "connect-private-"
  private const val TAG = "PrivateBrowser"

  class Config(
    val userAgent: String,
    val script: String,
    val model: String,
    val platformVersion: String,
    val chromeVersion: String,
  )

  private val configs = HashMap<String, Config>()

  // Without all of these a site would see the real phone.
  fun supported(): Boolean = listOf(
    WebViewFeature.MULTI_PROFILE,
    WebViewFeature.DOCUMENT_START_SCRIPT,
    WebViewFeature.USER_AGENT_METADATA,
    WebViewFeature.DELETE_BROWSING_DATA,
  ).all { WebViewFeature.isFeatureSupported(it) }

  fun prepare(id: String, config: Config) {
    require(id.startsWith(PREFIX)) { "Not a private identity" }
    configs.clear()
    configs[id] = config
  }

  /** Before the first load. When anything fails the page stays offline. */
  fun apply(webView: WebView, id: String) {
    try {
      val config = checkNotNull(configs[id]) { "Identity was not prepared" }
      WebViewCompat.setProfile(webView, id)
      val settings = webView.settings
      settings.userAgentString = config.userAgent
      WebSettingsCompat.setUserAgentMetadata(settings, metadata(config))
      // Every request carries "X-Requested-With: com.connect.app". Seen on
      // WebView 134 and 149: they do not offer this setting, so it still does.
      if (WebViewFeature.isFeatureSupported(WebViewFeature.REQUESTED_WITH_HEADER_ALLOW_LIST)) {
        WebSettingsCompat.setRequestedWithHeaderOriginAllowList(settings, emptySet())
      }
      settings.saveFormData = false
      WebViewCompat.addDocumentStartJavaScript(webView, config.script, setOf("*"))
      webView.setDownloadListener { url, userAgent, disposition, type, _ ->
        download(webView, url, userAgent, disposition, type)
      }
    } catch (e: Exception) {
      Log.e(TAG, "Identity not applied, page kept offline", e)
      webView.settings.blockNetworkLoads = true
    }
  }

  private fun metadata(config: Config): UserAgentMetadata {
    val major = config.chromeVersion.substringBefore('.')
    val brand = { name: String, short: String, full: String ->
      UserAgentMetadata.BrandVersion.Builder()
        .setBrand(name).setMajorVersion(short).setFullVersion(full).build()
    }
    return UserAgentMetadata.Builder()
      .setBrandVersionList(
        listOf(
          brand("Chromium", major, config.chromeVersion),
          brand("Google Chrome", major, config.chromeVersion),
          brand("Not.A/Brand", "99", "99.0.0.0"),
        ),
      )
      .setFullVersion(config.chromeVersion)
      .setPlatform("Android")
      .setPlatformVersion(config.platformVersion)
      .setArchitecture("")
      .setModel(config.model)
      .setMobile(true)
      .build()
  }

  /**
   * Wipes every identity but [keep]. Android deletes the empty profile itself
   * only when it was not opened since the app started, so the rest go next time.
   */
  fun erase(keep: String?, done: () -> Unit) {
    val store = ProfileStore.getInstance()
    val names = store.allProfileNames.filter { it.startsWith(PREFIX) && it != keep }
    var left = names.size
    if (left == 0) return done()
    for (name in names) {
      configs.remove(name)
      val finished = {
        left -= 1
        if (left == 0) done()
      }
      // Not opened since the app started: gone in one go.
      val deleted = try {
        store.deleteProfile(name)
      } catch (e: IllegalStateException) {
        false
      }
      if (deleted) {
        finished()
        continue
      }
      val profile = store.getProfile(name)
      if (profile == null) {
        finished()
        continue
      }
      profile.cookieManager.removeAllCookies(null)
      WebStorageCompat.deleteBrowsingData(profile.webStorage) {
        profile.cookieManager.flush()
        finished()
      }
    }
  }

  /** As react-native-webview does it, but with this identity's cookies. */
  private fun download(webView: WebView, url: String, userAgent: String?, disposition: String?, type: String?) {
    val context = webView.context
    val say = { text: String -> Toast.makeText(context, text, Toast.LENGTH_LONG).show() }
    if (!URLUtil.isNetworkUrl(url)) return say("This file cannot be downloaded here")
    if (Build.VERSION.SDK_INT < Build.VERSION_CODES.Q) {
      return say("Downloads here need Android 10 or newer")
    }
    try {
      val name = URLUtil.guessFileName(url, disposition, type).replace(Regex("[\\\\/%\"]"), "_")
      val request = DownloadManager.Request(Uri.parse(url))
      WebViewCompat.getProfile(webView).cookieManager.getCookie(url)?.let {
        request.addRequestHeader("Cookie", it)
      }
      userAgent?.let { request.addRequestHeader("User-Agent", it) }
      request.setTitle(name)
      request.setNotificationVisibility(DownloadManager.Request.VISIBILITY_VISIBLE_NOTIFY_COMPLETED)
      request.setDestinationInExternalPublicDir(Environment.DIRECTORY_DOWNLOADS, name)
      (context.getSystemService(Context.DOWNLOAD_SERVICE) as DownloadManager).enqueue(request)
      say("Downloading $name")
    } catch (e: Exception) {
      Log.w(TAG, "Download failed", e)
      say("This file could not be downloaded")
    }
  }
}
