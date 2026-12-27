import Foundation
import UIKit

/// Sends events to JavaScript (ConnectNearbyShareModule), like ShareEvents in Transfers.kt.
enum ShareEvents {
  private static let lock = NSLock()
  private static var current: ((String, [String: Any]) -> Void)?

  static var sink: ((String, [String: Any]) -> Void)? {
    get {
      lock.lock()
      defer { lock.unlock() }
      return current
    }
    set {
      lock.lock()
      current = newValue
      lock.unlock()
    }
  }

  static func emit(_ name: String, _ data: [String: Any]) {
    sink?(name, data)
  }
}

/// A file inside a transfer, with what has arrived or gone out so far.
final class TransferFile {
  let name: String
  let size: Int64
  let mime: String
  /// Where the file is read from when sending.
  let source: String?
  @Guarded var done: Int64 = 0
  @Guarded var savedUri: String? = nil
  private let takeLock = NSLock()
  private var taken = false

  /// True once: for the one upload that brings this file.
  func take() -> Bool {
    takeLock.lock()
    defer { takeLock.unlock() }
    if taken { return false }
    taken = true
    return true
  }

  init(name: String, size: Int64, mime: String, source: String?) {
    self.name = name
    self.size = size
    self.mime = mime
    self.source = source
  }
}

/// One transfer in either direction; the native side owns the bytes.
final class Transfer {
  let tid: String
  /// send or receive
  let direction: String
  /// lan or live
  let via: String
  let files: [TransferFile]
  let peerName: String
  let total: Int64
  @Guarded var cancelled = false
  @Guarded var cancelledByPeer = false
  @Guarded var state = "waiting"
  @Guarded var token: String? = nil
  @Guarded var fileIndex = 0
  @Guarded private var stopper: (() -> Void)? = nil
  private let speedLock = NSLock()
  private var samples: [(Double, Int64)] = []
  private var lastEmit: Double = 0

  init(tid: String, direction: String, via: String, files: [TransferFile], peerName: String) {
    self.tid = tid
    self.direction = direction
    self.via = via
    self.files = files
    self.peerName = peerName
    // Sizes come from the other phone: a plain + ends the app when it overflows.
    self.total = files.reduce(Int64(0)) { sum, file in
      let next = sum.addingReportingOverflow(max(0, file.size))
      return next.overflow ? Int64.max : next.partialValue
    }
  }

  var bytes: Int64 {
    files.reduce(0) { $0 + $1.done }
  }

  /// What stops the request in flight (a socket or a URL task), or nil.
  func setCurrent(_ stop: (() -> Void)?) {
    stopper = stop
    if let stop, cancelled { stop() }
  }

  func abort() {
    cancelled = true
    stopper?()
  }

  private static func now() -> Double {
    Date().timeIntervalSince1970 * 1000
  }

  func speed() -> Int64 {
    speedLock.lock()
    defer { speedLock.unlock() }
    let now = Transfer.now()
    let current = bytes
    samples.append((now, current))
    while samples.count > 2, let first = samples.first, now - first.0 > 3000 {
      samples.removeFirst()
    }
    guard let first = samples.first else { return 0 }
    let ms = now - first.0
    return ms < 300 ? 0 : Int64(Double(current - first.1) * 1000 / ms)
  }

  func progress(force: Bool = false) {
    let now = Transfer.now()
    speedLock.lock()
    if !force && now - lastEmit < 200 {
      speedLock.unlock()
      return
    }
    lastEmit = now
    speedLock.unlock()
    ShareEvents.emit("progress", [
      "tid": tid,
      "direction": direction,
      "bytes": bytes,
      "total": total,
      "file": fileIndex,
      "speed": speed(),
      "state": state,
    ])
  }

  func filesJson() -> [[String: Any]] {
    files.map { file -> [String: Any] in
      [
        "name": file.name,
        "size": file.size,
        "mime": file.mime,
        "done": file.done,
        "uri": (file.savedUri as Any?) ?? NSNull(),
      ]
    }
  }

  func toJson() -> [String: Any] {
    [
      "tid": tid,
      "direction": direction,
      "via": via,
      "state": state,
      "bytes": bytes,
      "total": total,
      "file": fileIndex,
      "peerName": peerName,
      "files": filesJson(),
    ]
  }
}

enum Transfers {
  private static let lock = NSLock()
  private static var all: [String: Transfer] = [:]

  static func get(_ tid: String) -> Transfer? {
    lock.lock()
    defer { lock.unlock() }
    return all[tid]
  }

  static func list() -> [Transfer] {
    lock.lock()
    defer { lock.unlock() }
    return Array(all.values)
  }

  static var isEmpty: Bool {
    lock.lock()
    defer { lock.unlock() }
    return all.isEmpty
  }

  static func add(_ transfer: Transfer) {
    lock.lock()
    all[transfer.tid] = transfer
    lock.unlock()
    KeepRunning.update()
  }

  /// status: done, failed, cancelled, declined, expired
  static func end(_ transfer: Transfer, _ status: String, _ error: String? = nil) {
    lock.lock()
    let removed = all.removeValue(forKey: transfer.tid)
    lock.unlock()
    if removed == nil { return }
    transfer.state = status
    var data: [String: Any] = [
      "tid": transfer.tid,
      "direction": transfer.direction,
      "status": status,
      "byPeer": transfer.cancelledByPeer,
      "bytes": transfer.bytes,
      "total": transfer.total,
      "files": transfer.filesJson(),
    ]
    if let error { data["error"] = error }
    ShareEvents.emit("end", data)
    KeepRunning.update()
  }

  private static let tokenChars = Array("ABCDEFGHJKLMNPQRSTUVWXYZabcdefghijkmnopqrstuvwxyz23456789")

  /// Random with the system's secure generator.
  static func token(_ length: Int = 24) -> String {
    var generator = SystemRandomNumberGenerator()
    return String((0..<length).map { _ in tokenChars.randomElement(using: &generator)! })
  }

  static func validTid(_ value: String) -> Bool {
    value.range(of: "^[A-Za-z0-9_-]{8,64}$", options: .regularExpression) != nil
  }
}

/**
 * Asks iOS for a little more time while files are going in or out and the
 * app is sent to the background (iOS gives about 30 seconds, not more).
 * The same for the app's other work: downloads, uploads and a share that
 * waits for the other phone (src/lib/backgroundWork.ts).
 */
enum KeepRunning {
  private static var task: UIBackgroundTaskIdentifier = .invalid
  /// Set from JavaScript. Touched on the main queue only.
  private static var appWork = false

  static func setAppWork(_ active: Bool) {
    DispatchQueue.main.async {
      KeepRunning.appWork = active
      KeepRunning.update()
    }
  }

  static func update() {
    DispatchQueue.main.async {
      if Transfers.isEmpty && !KeepRunning.appWork {
        KeepRunning.finish()
      } else if KeepRunning.task == .invalid {
        KeepRunning.task = UIApplication.shared.beginBackgroundTask(withName: "Connect Share") {
          KeepRunning.finish()
        }
      }
    }
  }

  private static func finish() {
    if task == .invalid { return }
    UIApplication.shared.endBackgroundTask(task)
    task = .invalid
  }
}
