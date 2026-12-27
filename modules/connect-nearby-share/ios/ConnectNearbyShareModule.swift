import ExpoModulesCore
import QuickLook
import UIKit

/**
 * Connect Share on iPhone (src/lib/connectShare/native.ts): the same calls,
 * events and local-network protocol as the Android module
 * (android/.../nearby/NearbyShareModule.kt), so iPhones and Android phones
 * send to each other.
 *
 * Events go to JavaScript as one "ConnectNearbyShare" event whose payload is
 * a JSON string with a "type": offer, accepted, progress, file, end.
 *
 * Not on iPhone: NFC (iPhones cannot act as a tag for another phone) and the
 * Wi-Fi broadcast (iOS allows it only with a special Apple entitlement).
 * Nearby phones are found through the server instead.
 */
public class ConnectNearbyShareModule: Module {
  private let receiver = LanReceiver()
  private let work = DispatchQueue(label: "connect.share.work", qos: .userInitiated, attributes: .concurrent)
  private let targetsLock = NSLock()
  private var lanTargets: [String: (ip: String, port: Int, key: String)] = [:]
  @Guarded private var deviceName = "iPhone"
  private var preview: FilePreview?

  private static let noNfc: [String: Any] = ["supported": false, "enabled": false, "hce": false, "reader": false]

  public func definition() -> ModuleDefinition {
    Name("ConnectNearbyShare")

    Events("ConnectNearbyShare")

    OnCreate {
      NetworkInfo.start()
      ShareEvents.sink = { [weak self] name, data in
        var payload = data
        payload["type"] = name
        self?.sendEvent("ConnectNearbyShare", ["payload": Json.string(payload)])
      }
      DispatchQueue.main.async { [weak self] in
        let name = UIDevice.current.name.trimmingCharacters(in: .whitespaces)
        self?.deviceName = name.isEmpty ? "iPhone" : String(name.prefix(40))
      }
    }

    OnDestroy {
      ShareEvents.sink = nil
      self.receiver.stop()
      Transfers.list().forEach { $0.abort() }
      KeepRunning.setAppWork(false)
    }

    // ------------------------------------------------------------ about us

    AsyncFunction("getInfo") { (promise: Promise) in
      self.work.async {
        promise.resolve(Json.string([
          "deviceName": self.deviceName,
          "network": NetworkInfo.state(),
          "nfc": Self.noNfc,
          "receiver": ["running": self.receiver.running, "port": self.receiver.port] as [String: Any],
          "sdk": ProcessInfo.processInfo.operatingSystemVersion.majorVersion,
        ]))
      }
    }

    AsyncFunction("getNetwork") { (promise: Promise) in
      self.work.async {
        promise.resolve(Json.string(NetworkInfo.state()))
      }
    }

    // ------------------------------------------------------------- receiving

    AsyncFunction("startReceiver") { (card: [String: Any], key: String, promise: Promise) in
      self.work.async {
        var values: [String: String] = [:]
        for name in ["pid", "name", "pic", "device"] { values[name] = Json.str(card, name) }
        do {
          let port = try self.receiver.start(card: values, key: key)
          promise.resolve(port)
        } catch {
          promise.reject("share_receiver", "\(error)")
        }
      }
    }

    Function("stopReceiver") {
      self.receiver.stop()
    }

    AsyncFunction("answerOffer") { (tid: String, accept: Bool, reason: String?) -> Bool in
      self.receiver.answer(tid: tid, accept: accept, reason: reason)
    }

    // No broadcast beacon on iPhone (see above): the server lists nearby phones.
    Function("setBeacon") { (payload: [String: Any]?, listen: Bool) in
      _ = (payload, listen)
    }

    // --------------------------------------------------------------- sending

    AsyncFunction("probe") { (ips: [String], port: Int, key: String, timeoutMs: Int, promise: Promise) in
      self.work.async {
        let found = LanSender.probe(ips: ips, port: port, key: key, timeoutMs: min(8000, max(300, timeoutMs)))
        if let found {
          promise.resolve(Json.string(found))
        } else {
          promise.resolve()
        }
      }
    }

    AsyncFunction("sendLan") { (options: [String: Any], promise: Promise) in
      let tid = Json.str(options, "tid")
      if !Transfers.validTid(tid) || Transfers.get(tid) != nil {
        promise.reject("share_tid", "Bad transfer id")
        return
      }
      let ip = Json.str(options, "ip")
      let port = Json.int(options, "port")
      let key = Json.str(options, "key")
      let from = options["from"] as? [String: Any]
      let fromJson: [String: Any] = [
        "pid": Json.str(from, "pid"),
        "name": Json.str(from, "name"),
        "pic": Json.str(from, "pic"),
        "device": Json.str(from, "device", self.deviceName),
      ]
      let nfc = Json.bool(options, "nfc")
      let peer = Json.str(options, "peerName")
      self.work.async {
        let files = self.filesOf(options, withSource: true)
        if files.isEmpty {
          promise.reject("share_files", "No files")
          return
        }
        let transfer = Transfer(tid: tid, direction: "send", via: "lan", files: files, peerName: peer.isEmpty ? "someone" : peer)
        Transfers.add(transfer)
        self.setTarget(tid, (ip, port, key))
        transfer.progress(force: true)
        let status = LanSender.send(transfer: transfer, ip: ip, port: port, key: key, from: fromJson, nfc: nfc)
        self.setTarget(tid, nil)
        promise.resolve(status)
      }
    }

    AsyncFunction("sendLive") { (options: [String: Any], promise: Promise) in
      self.live(options, promise, direction: "send")
    }

    AsyncFunction("receiveLive") { (options: [String: Any], promise: Promise) in
      self.live(options, promise, direction: "receive")
    }

    Function("cancel") { (tid: String) in
      guard let transfer = Transfers.get(tid) else {
        self.receiver.cancel(tid: tid) // an offer still waiting for an answer
        return
      }
      if transfer.direction == "send" && transfer.via == "lan" && transfer.token == nil, let target = self.target(tid) {
        LanSender.cancelOffer(tid: tid, ip: target.ip, port: target.port, key: target.key)
      }
      if transfer.direction == "receive" && transfer.via == "lan" {
        self.receiver.cancel(tid: tid)
      } else {
        transfer.abort()
      }
    }

    // Downloads, uploads or a waiting share: ask iOS for time off the screen.
    Function("setBackgroundWork") { (active: Bool) in
      KeepRunning.setAppWork(active)
    }

    AsyncFunction("getTransfers") { () -> String in
      Json.string(Transfers.list().map { $0.toJson() })
    }

    // ----------------------------------------------------------------- files

    AsyncFunction("describeFiles") { (uris: [String], promise: Promise) in
      self.work.async {
        promise.resolve(Json.string(uris.compactMap { FileStore.describe($0) }))
      }
    }

    // Picking is done in JavaScript on iPhone (expo-image-picker, expo-document-picker).
    AsyncFunction("pickFiles") { (kind: String) -> String in
      _ = kind
      return "[]"
    }

    AsyncFunction("thumbnail") { (uri: String, size: Int, promise: Promise) in
      self.work.async {
        if let thumbnail = FileStore.thumbnail(uri, size: min(512, max(64, size))) {
          promise.resolve(thumbnail)
        } else {
          promise.resolve()
        }
      }
    }

    /// Ids and keys for JavaScript, which has no secure random source of its own.
    Function("randomText") { (length: Int) -> String in
      Transfers.token(min(64, max(1, length)))
    }

    AsyncFunction("openFile") { (uri: String, mime: String?, promise: Promise) in
      _ = mime
      DispatchQueue.main.async {
        guard let url = FileStore.url(uri), url.isFileURL, FileManager.default.fileExists(atPath: url.path),
          let presenter = self.appContext?.utilities?.currentViewController()
        else {
          promise.resolve(false)
          return
        }
        let preview = FilePreview(url: url)
        self.preview = preview
        let controller = QLPreviewController()
        controller.dataSource = preview
        presenter.present(controller, animated: true)
        promise.resolve(true)
      }
    }

    // iOS opens only the app's own page in Settings (Local Network, Photos);
    // Wi-Fi and Personal Hotspot cannot be opened from an app.
    Function("openSettings") { (kind: String) in
      _ = kind
      DispatchQueue.main.async {
        if let url = URL(string: UIApplication.openSettingsURLString) {
          UIApplication.shared.open(url)
        }
      }
    }

    // ------------------------------------------------------------------- NFC

    AsyncFunction("nfcState") { () -> String in
      Json.string(Self.noNfc)
    }

    Function("setNfcTicket") { (ticket: String?) in
      _ = ticket
    }

    AsyncFunction("setNfcReader") { (enabled: Bool, hello: String?) -> Bool in
      _ = (enabled, hello)
      return false
    }
  }

  // ---------------------------------------------------------------- helpers

  private func setTarget(_ tid: String, _ target: (String, Int, String)?) {
    targetsLock.lock()
    if let target {
      lanTargets[tid] = (ip: target.0, port: target.1, key: target.2)
    } else {
      lanTargets.removeValue(forKey: tid)
    }
    targetsLock.unlock()
  }

  private func target(_ tid: String) -> (ip: String, port: Int, key: String)? {
    targetsLock.lock()
    defer { targetsLock.unlock() }
    return lanTargets[tid]
  }

  private func filesOf(_ options: [String: Any], withSource: Bool) -> [TransferFile] {
    let list = options["files"] as? [[String: Any]] ?? []
    return list.compactMap { file in
      let uri = Json.str(file, "uri")
      if withSource && uri.isEmpty { return nil }
      var size = Json.int64(file, "size", -1)
      // Pickers sometimes leave the size out (0): never send a file as empty by mistake.
      if withSource && size <= 0 { size = FileStore.measure(uri) }
      let name = Json.str(file, "name")
      let mime = Json.str(file, "mime")
      return TransferFile(
        name: FileStore.cleanName(name.isEmpty ? "file" : name),
        size: max(0, size),
        mime: mime.isEmpty ? "application/octet-stream" : mime,
        source: withSource ? uri : nil
      )
    }
  }

  private func live(_ options: [String: Any], _ promise: Promise, direction: String) {
    let tid = Json.str(options, "tid")
    if !Transfers.validTid(tid) || Transfers.get(tid) != nil {
      promise.reject("share_tid", "Bad transfer id")
      return
    }
    let base = Json.str(options, "base")
    let token = Json.str(options, "token")
    let peer = Json.str(options, "peerName")
    work.async {
      let files = self.filesOf(options, withSource: direction == "send")
      if files.isEmpty {
        promise.reject("share_files", "No files")
        return
      }
      let transfer = Transfer(tid: tid, direction: direction, via: "live", files: files, peerName: peer.isEmpty ? "someone" : peer)
      Transfers.add(transfer)
      let status = direction == "send"
        ? LiveRelay.send(transfer: transfer, base: base, token: token)
        : LiveRelay.receive(transfer: transfer, base: base, token: token)
      promise.resolve(status)
    }
  }
}

/// Shows a received file in Quick Look, with its Share button (save to Files, open in another app).
final class FilePreview: NSObject, QLPreviewControllerDataSource {
  let url: URL

  init(url: URL) {
    self.url = url
  }

  func numberOfPreviewItems(in controller: QLPreviewController) -> Int {
    1
  }

  func previewController(_ controller: QLPreviewController, previewItemAt index: Int) -> QLPreviewItem {
    url as NSURL
  }
}
