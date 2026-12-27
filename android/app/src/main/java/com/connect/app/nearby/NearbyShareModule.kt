package com.connect.app.nearby

import android.annotation.SuppressLint
import android.app.Activity
import android.content.ClipData
import android.content.Intent
import android.net.Uri
import android.os.Build
import android.os.ext.SdkExtensions
import android.provider.MediaStore
import android.provider.Settings
import com.facebook.react.bridge.BaseActivityEventListener
import com.facebook.react.bridge.LifecycleEventListener
import com.facebook.react.bridge.Promise
import com.facebook.react.bridge.ReactApplicationContext
import com.facebook.react.bridge.ReactContextBaseJavaModule
import com.facebook.react.bridge.ReactMethod
import com.facebook.react.bridge.ReadableArray
import com.facebook.react.bridge.ReadableMap
import com.facebook.react.bridge.UiThreadUtil
import com.facebook.react.modules.core.DeviceEventManagerModule
import org.json.JSONArray
import org.json.JSONObject
import java.util.concurrent.ConcurrentHashMap
import java.util.concurrent.Executors

/**
 * Connect Share on Android (src/lib/connectShare/native.ts). Events go to
 * JavaScript as one "ConnectNearbyShare" event whose payload is a JSON
 * string with a "type": peer, offer, accepted, progress, file, end,
 * nfcTicket, nfcTapped, nfcError.
 */
class NearbyShareModule(private val reactContext: ReactApplicationContext) :
  ReactContextBaseJavaModule(reactContext) {

  private val receiver = LanReceiver(reactContext.applicationContext)
  private val beacon = Beacon(reactContext.applicationContext)
  private val work = Executors.newCachedThreadPool { r -> Thread(r, "share-work").apply { isDaemon = true } }
  private val lanTargets = ConcurrentHashMap<String, Triple<String, Int, String>>()
  @Volatile private var readerWanted = false
  private var picking: Promise? = null

  private val lifecycle = object : LifecycleEventListener {
    override fun onHostResume() {
      if (readerWanted) reactContext.currentActivity?.let { NfcShare.enableReader(it) }
    }
    override fun onHostPause() {
      NfcShare.disableReader(reactContext.currentActivity)
    }
    override fun onHostDestroy() {
      NfcShare.disableReader(null)
    }
  }

  private val results = object : BaseActivityEventListener() {
    override fun onActivityResult(activity: Activity, requestCode: Int, resultCode: Int, data: Intent?) {
      if (requestCode != PICK_MEDIA && requestCode != PICK_FILES) return
      val promise = picking ?: return
      picking = null
      if (resultCode != Activity.RESULT_OK || data == null) return promise.resolve("[]")
      val uris = mutableListOf<Uri>()
      val clip: ClipData? = data.clipData
      if (clip != null) for (i in 0 until clip.itemCount) clip.getItemAt(i)?.uri?.let { uris.add(it) }
      else data.data?.let { uris.add(it) }
      work.execute {
        val out = JSONArray()
        for (uri in uris) {
          try {
            if (requestCode == PICK_FILES) {
              try {
                reactContext.contentResolver.takePersistableUriPermission(uri, Intent.FLAG_GRANT_READ_URI_PERMISSION)
              } catch (_: Exception) {}
            }
            out.put(describe(uri.toString()))
          } catch (_: Exception) {}
        }
        promise.resolve(out.toString())
      }
    }
  }

  init {
    ShareEvents.sink = { name, json -> emit(name, json) }
    Transfers.appContext = reactContext.applicationContext
    reactContext.addLifecycleEventListener(lifecycle)
    reactContext.addActivityEventListener(results)
  }

  override fun getName() = "ConnectNearbyShare"

  override fun invalidate() {
    reactContext.removeLifecycleEventListener(lifecycle)
    reactContext.removeActivityEventListener(results)
    NfcShare.ticket = null
    NfcShare.disableReader(null)
    beacon.stop()
    receiver.stop()
    Transfers.list().forEach { it.abort() }
    TransferService.setBusy(false)
    if (ShareEvents.sink != null) ShareEvents.sink = null
    super.invalidate()
  }

  private fun emit(name: String, json: String) {
    if (!reactContext.hasActiveReactInstance()) return
    val payload = try { JSONObject(json).put("type", name).toString() } catch (_: Exception) { return }
    reactContext.getJSModule(DeviceEventManagerModule.RCTDeviceEventEmitter::class.java).emit(EVENT, payload)
  }

  // ------------------------------------------------------------- about us

  private fun deviceName(): String {
    val resolver = reactContext.contentResolver
    val named = try {
      if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.N_MR1) Settings.Global.getString(resolver, Settings.Global.DEVICE_NAME) else null
    } catch (_: Exception) { null }
      ?: try { Settings.Secure.getString(resolver, "bluetooth_name") } catch (_: Exception) { null }
    val model = Build.MODEL.orEmpty()
    val maker = Build.MANUFACTURER.orEmpty().replaceFirstChar { it.uppercase() }
    val fallback = if (model.startsWith(maker, ignoreCase = true)) model else "$maker $model".trim()
    return (named?.takeIf { it.isNotBlank() } ?: fallback).take(40)
  }

  private fun networkJson(): JSONObject {
    val state = NetworkInfo.state(reactContext)
    return JSONObject().apply {
      put("type", state.type)
      put("ssid", state.ssid ?: JSONObject.NULL)
      put("wifiEnabled", state.wifiEnabled)
      put("hotspot", state.hotspotOn)
      put("internet", state.internet)
      put("ips", JSONArray().apply {
        state.addresses.forEach {
          put(JSONObject().put("ip", it.ip).put("prefix", it.prefix).put("iface", it.iface).put("hotspot", it.hotspot))
        }
      })
    }
  }

  @ReactMethod
  fun getInfo(promise: Promise) {
    work.execute {
      try {
        promise.resolve(JSONObject().apply {
          put("deviceName", deviceName())
          put("network", networkJson())
          put("nfc", NfcShare.state(reactContext))
          put("receiver", JSONObject().put("running", receiver.running).put("port", receiver.port))
          put("sdk", Build.VERSION.SDK_INT)
        }.toString())
      } catch (error: Exception) {
        promise.reject("share_info", error)
      }
    }
  }

  @ReactMethod
  fun getNetwork(promise: Promise) {
    work.execute {
      try { promise.resolve(networkJson().toString()) } catch (error: Exception) { promise.reject("share_network", error) }
    }
  }

  // ------------------------------------------------------------- receiving

  @ReactMethod
  fun startReceiver(card: ReadableMap, key: String, promise: Promise) {
    val json = JSONObject().apply {
      put("pid", card.getStringOrEmpty("pid"))
      put("name", card.getStringOrEmpty("name"))
      put("pic", card.getStringOrEmpty("pic"))
      put("device", card.getStringOrEmpty("device"))
    }
    work.execute {
      try { promise.resolve(receiver.start(json, key)) } catch (error: Exception) { promise.reject("share_receiver", error) }
    }
  }

  @ReactMethod
  fun stopReceiver() = receiver.stop()

  @ReactMethod
  fun answerOffer(tid: String, accept: Boolean, reason: String?, promise: Promise) =
    promise.resolve(receiver.answer(tid, accept, reason))

  /** payload null: stop announcing; listen: hear other phones. */
  @ReactMethod
  fun setBeacon(payload: ReadableMap?, listen: Boolean) {
    beacon.payload = payload?.let { map ->
      JSONObject().apply {
        put("pid", map.getStringOrEmpty("pid"))
        put("name", map.getStringOrEmpty("name").take(60))
        put("pic", map.getStringOrEmpty("pic").let { if (it.length > 400) "" else it })
        put("device", map.getStringOrEmpty("device"))
        put("platform", "android")
        put("port", if (map.hasKey("port")) map.getInt("port") else 0)
        put("k", map.getStringOrEmpty("key"))
      }
    }
    if (payload != null) beacon.startSending()
    if (listen) beacon.startListening()
    if (payload == null && !listen) beacon.stop()
  }

  // --------------------------------------------------------------- sending

  @ReactMethod
  fun probe(ips: ReadableArray, port: Int, key: String, timeoutMs: Int, promise: Promise) {
    val list = (0 until ips.size()).mapNotNull { ips.getString(it) }
    work.execute {
      val found = LanSender.probe(reactContext, list, port, key, timeoutMs.coerceIn(300, 8000))
      promise.resolve(found?.toString())
    }
  }

  private fun filesOf(options: ReadableMap, withSource: Boolean): List<TransferFile> {
    val array = options.getArray("files") ?: return emptyList()
    return (0 until array.size()).mapNotNull { i ->
      val file = array.getMap(i) ?: return@mapNotNull null
      val uri = if (withSource) file.getStringOrEmpty("uri").ifEmpty { return@mapNotNull null } else null
      var size = if (file.hasKey("size") && !file.isNull("size")) file.getDouble("size").toLong() else -1L
      if (withSource && uri != null && size < 0) size = FileStore.measure(reactContext, uri)
      TransferFile(
        FileStore.cleanName(file.getStringOrEmpty("name").ifEmpty { "file" }),
        size.coerceAtLeast(0L),
        file.getStringOrEmpty("mime").ifEmpty { "application/octet-stream" },
        uri,
      )
    }
  }

  @ReactMethod
  fun sendLan(options: ReadableMap, promise: Promise) {
    val tid = options.getStringOrEmpty("tid")
    if (!Transfers.validTid(tid) || Transfers.get(tid) != null) return promise.reject("share_tid", "Bad transfer id")
    val ip = options.getStringOrEmpty("ip")
    val port = if (options.hasKey("port")) options.getInt("port") else 0
    val key = options.getStringOrEmpty("key")
    val from = options.getMap("from")
    val fromJson = JSONObject().apply {
      put("pid", from?.getStringOrEmpty("pid") ?: "")
      put("name", from?.getStringOrEmpty("name") ?: "")
      put("pic", from?.getStringOrEmpty("pic") ?: "")
      put("device", from?.getStringOrEmpty("device") ?: deviceName())
    }
    val nfc = options.hasKey("nfc") && options.getBoolean("nfc")
    val peerName = options.getStringOrEmpty("peerName").ifEmpty { "someone" }
    work.execute {
      try {
        val files = filesOf(options, true)
        if (files.isEmpty()) return@execute promise.reject("share_files", "No files")
        val transfer = Transfer(tid, "send", "lan", files, peerName)
        Transfers.add(reactContext, transfer)
        lanTargets[tid] = Triple(ip, port, key)
        transfer.progress(true)
        val status = LanSender.send(reactContext, transfer, ip, port, key, fromJson, nfc)
        lanTargets.remove(tid)
        promise.resolve(status)
      } catch (error: Exception) {
        lanTargets.remove(tid)
        Transfers.get(tid)?.let { Transfers.end(it, "failed", error.message) }
        promise.resolve("failed")
      }
    }
  }

  @ReactMethod
  fun sendLive(options: ReadableMap, promise: Promise) = live(options, promise, "send")

  @ReactMethod
  fun receiveLive(options: ReadableMap, promise: Promise) = live(options, promise, "receive")

  private fun live(options: ReadableMap, promise: Promise, direction: String) {
    val tid = options.getStringOrEmpty("tid")
    if (!Transfers.validTid(tid) || Transfers.get(tid) != null) return promise.reject("share_tid", "Bad transfer id")
    val base = options.getStringOrEmpty("base")
    val token = options.getStringOrEmpty("token")
    val peerName = options.getStringOrEmpty("peerName").ifEmpty { "someone" }
    work.execute {
      try {
        val files = filesOf(options, direction == "send")
        if (files.isEmpty()) return@execute promise.reject("share_files", "No files")
        val transfer = Transfer(tid, direction, "live", files, peerName)
        Transfers.add(reactContext, transfer)
        val status = if (direction == "send") LiveRelay.send(reactContext, transfer, base, token)
          else LiveRelay.receive(reactContext, transfer, base, token)
        promise.resolve(status)
      } catch (error: Exception) {
        Transfers.get(tid)?.let { Transfers.end(it, "failed", error.message) }
        promise.resolve("failed")
      }
    }
  }

  @ReactMethod
  fun cancel(tid: String) {
    val transfer = Transfers.get(tid)
    if (transfer == null) {
      receiver.cancel(tid) // an offer still waiting for an answer
      return
    }
    if (transfer.direction == "send" && transfer.via == "lan" && transfer.token == null) {
      lanTargets[tid]?.let { (ip, port, key) -> LanSender.cancelOffer(reactContext, tid, ip, port, key) }
    }
    if (transfer.direction == "receive" && transfer.via == "lan") receiver.cancel(tid) else transfer.abort()
  }

  /** A share is waiting for the other phone: keep going off the screen. */
  @ReactMethod
  fun setBusy(busy: Boolean) = TransferService.setBusy(busy)

  @ReactMethod
  fun getTransfers(promise: Promise) =
    promise.resolve(JSONArray().apply { Transfers.list().forEach { put(it.toJson()) } }.toString())

  // ----------------------------------------------------------------- files

  private fun describe(uri: String): JSONObject {
    val file = FileStore.describe(reactContext, uri)
    return JSONObject().put("uri", file.uri).put("name", file.name).put("size", file.size).put("mime", file.mime)
  }

  @ReactMethod
  fun describeFiles(uris: ReadableArray, promise: Promise) {
    val list = (0 until uris.size()).mapNotNull { uris.getString(it) }
    work.execute {
      val out = JSONArray()
      for (uri in list) {
        try {
          val described = describe(uri)
          if (described.getLong("size") < 0) described.put("size", FileStore.measure(reactContext, uri))
          out.put(described)
        } catch (_: Exception) {}
      }
      promise.resolve(out.toString())
    }
  }

  @SuppressLint("NewApi", "InlinedApi")
  @ReactMethod
  fun pickFiles(kind: String, promise: Promise) {
    val activity = reactContext.currentActivity ?: return promise.reject("share_pick", "The app is not on screen")
    picking?.resolve("[]")
    picking = promise
    val photoPicker = Build.VERSION.SDK_INT >= 33 ||
      (Build.VERSION.SDK_INT >= 30 && SdkExtensions.getExtensionVersion(Build.VERSION_CODES.R) >= 2)
    val intent = when {
      kind == "media" && photoPicker -> Intent(MediaStore.ACTION_PICK_IMAGES)
        .putExtra(MediaStore.EXTRA_PICK_IMAGES_MAX, MediaStore.getPickImagesMaxLimit())
      kind == "media" -> Intent(Intent.ACTION_GET_CONTENT)
        .addCategory(Intent.CATEGORY_OPENABLE)
        .setType("*/*")
        .putExtra(Intent.EXTRA_MIME_TYPES, arrayOf("image/*", "video/*"))
        .putExtra(Intent.EXTRA_ALLOW_MULTIPLE, true)
      else -> Intent(Intent.ACTION_OPEN_DOCUMENT)
        .addCategory(Intent.CATEGORY_OPENABLE)
        .setType("*/*")
        .putExtra(Intent.EXTRA_ALLOW_MULTIPLE, true)
    }
    UiThreadUtil.runOnUiThread {
      try {
        activity.startActivityForResult(intent, if (kind == "media") PICK_MEDIA else PICK_FILES)
      } catch (error: Exception) {
        picking = null
        promise.reject("share_pick", error)
      }
    }
  }

  @ReactMethod
  fun thumbnail(uri: String, size: Int, promise: Promise) {
    work.execute { promise.resolve(FileStore.thumbnail(reactContext, uri, size.coerceIn(64, 512))) }
  }

  /** Ids and keys for JavaScript, which has no secure random source of its own. */
  @ReactMethod(isBlockingSynchronousMethod = true)
  fun randomText(length: Int): String = Transfers.token(length.coerceIn(1, 64))

  @ReactMethod
  fun openFile(uri: String, mime: String?, promise: Promise) {
    // Google Play: apps are installed from Play only, so a received app file
    // stays a file in Downloads (StoreFeatures.OPENS_APP_FILES).
    if (!com.connect.app.StoreFeatures.OPENS_APP_FILES && FileStore.isAppFile(reactContext, uri, mime)) {
      promise.resolve(false)
      return
    }
    UiThreadUtil.runOnUiThread {
      try {
        val intent = FileStore.openIntent(uri, mime)
        val activity = reactContext.currentActivity
        if (activity != null) activity.startActivity(intent) else reactContext.startActivity(intent)
        promise.resolve(true)
      } catch (_: Exception) {
        promise.resolve(false)
      }
    }
  }

  @ReactMethod
  fun openSettings(kind: String) {
    val candidates = when (kind) {
      "wifi" -> listOfNotNull(
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.Q) Intent(Settings.Panel.ACTION_WIFI) else null,
        Intent(Settings.ACTION_WIFI_SETTINGS),
      )
      "hotspot" -> listOf(
        Intent().setClassName("com.android.settings", "com.android.settings.TetherSettings"),
        Intent().setClassName("com.android.settings", "com.android.settings.Settings\$TetherSettingsActivity"),
        Intent(Settings.ACTION_WIRELESS_SETTINGS),
      )
      "nfc" -> listOfNotNull(
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.Q) Intent(Settings.Panel.ACTION_NFC) else null,
        Intent(Settings.ACTION_NFC_SETTINGS),
        Intent(Settings.ACTION_WIRELESS_SETTINGS),
      )
      "location" -> listOf(Intent(Settings.ACTION_LOCATION_SOURCE_SETTINGS))
      else -> listOf(Intent(Settings.ACTION_WIRELESS_SETTINGS))
    }
    UiThreadUtil.runOnUiThread {
      val activity = reactContext.currentActivity
      for (intent in candidates) {
        try {
          if (activity != null) activity.startActivity(intent)
          else reactContext.startActivity(intent.addFlags(Intent.FLAG_ACTIVITY_NEW_TASK))
          return@runOnUiThread
        } catch (_: Exception) {}
      }
    }
  }

  // ------------------------------------------------------------------- NFC

  @ReactMethod
  fun nfcState(promise: Promise) = promise.resolve(NfcShare.state(reactContext).toString())

  /** The ticket this phone hands out as a card; null stops answering. */
  @ReactMethod
  fun setNfcTicket(ticket: String?) {
    NfcShare.ticket = ticket?.toByteArray(Charsets.UTF_8)?.takeIf { it.size <= 4000 }
  }

  /** Reader mode while files are picked; hello is this phone's own short card. */
  @ReactMethod
  fun setNfcReader(enabled: Boolean, hello: String?, promise: Promise) {
    readerWanted = enabled
    NfcShare.hello = hello?.toByteArray(Charsets.UTF_8)
    UiThreadUtil.runOnUiThread {
      val activity = reactContext.currentActivity
      if (!enabled) {
        NfcShare.disableReader(activity)
        promise.resolve(false)
      } else {
        promise.resolve(activity != null && NfcShare.enableReader(activity))
      }
    }
  }

  @ReactMethod
  fun addListener(eventName: String) = Unit

  @ReactMethod
  fun removeListeners(count: Int) = Unit

  private fun ReadableMap.getStringOrEmpty(key: String): String =
    if (hasKey(key) && !isNull(key)) getString(key).orEmpty() else ""

  companion object {
    const val EVENT = "ConnectNearbyShare"
    private const val PICK_MEDIA = 47310
    private const val PICK_FILES = 47311
  }
}
