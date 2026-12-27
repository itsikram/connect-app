import Darwin
import Foundation

/**
 * This iPhone's receiver on the local network, running while the Connect
 * Share screen is open (and while files are still coming in), like
 * LanReceiver.kt. See LanHttp for the requests.
 */
final class LanReceiver {
  @Guarded var card: [String: String] = [:]
  @Guarded var key = ""
  private let lock = NSLock()
  private var listenFd: Int32 = -1
  private var boundPort = 0
  private var wanted = false
  private var generation = 0
  private var pending: [String: PendingOffer] = [:]
  /// Open connections by address, so one phone cannot use up this one.
  private var connections: [String: Int] = [:]

  private final class PendingOffer {
    let address: String
    let answered = DispatchSemaphore(value: 0)
    @Guarded var accept = false
    @Guarded var reason: String? = nil

    init(address: String) {
      self.address = address
    }
  }

  private static let offerWaitSeconds = 80.0
  private static let maxConnections = 32
  private static let maxPerAddress = 8
  private static let maxOffers = 5
  private static let maxOffersPerAddress = 3
  private static let maxFileBytes: Int64 = 1 << 40

  var port: Int {
    lock.lock()
    defer { lock.unlock() }
    return wanted ? boundPort : 0
  }

  var running: Bool {
    lock.lock()
    defer { lock.unlock() }
    return wanted && listenFd >= 0
  }

  func start(card: [String: String], key: String) throws -> Int {
    self.card = card
    self.key = key
    lock.lock()
    if wanted && listenFd >= 0 {
      let port = boundPort
      lock.unlock()
      return port
    }
    guard let fd = Self.openListener(port: LanHttp.port) ?? Self.openListener(port: 0) else {
      lock.unlock()
      throw ShareError.io("No free port")
    }
    listenFd = fd
    boundPort = Self.localPort(fd)
    wanted = true
    generation += 1
    let gen = generation
    let port = boundPort
    lock.unlock()
    let thread = Thread { [weak self] in self?.acceptLoop(gen) }
    thread.name = "share-lan-accept"
    thread.start()
    DispatchQueue.global(qos: .utility).async { NetworkInfo.askForLocalNetwork() }
    return port
  }

  func stop() {
    lock.lock()
    wanted = false
    generation += 1
    if listenFd >= 0 {
      Darwin.close(listenFd)
      listenFd = -1
    }
    let offers = Array(pending.values)
    lock.unlock()
    // Offers still on screen can no longer be answered.
    for offer in offers {
      offer.reason = "closed"
      offer.answered.signal()
    }
  }

  /// JavaScript's answer to an offer.
  func answer(tid: String, accept: Bool, reason: String?) -> Bool {
    lock.lock()
    let offer = pending[tid]
    lock.unlock()
    guard let offer else { return false }
    offer.accept = accept
    offer.reason = reason
    offer.answered.signal()
    return true
  }

  // ------------------------------------------------------------- listening

  private static func openListener(port: Int) -> Int32? {
    let fd = socket(AF_INET, SOCK_STREAM, IPPROTO_TCP)
    if fd < 0 { return nil }
    var on: Int32 = 1
    setsockopt(fd, SOL_SOCKET, SO_REUSEADDR, &on, socklen_t(MemoryLayout<Int32>.size))
    var address = sockaddr_in()
    address.sin_len = UInt8(MemoryLayout<sockaddr_in>.size)
    address.sin_family = sa_family_t(AF_INET)
    address.sin_port = in_port_t(UInt16(clamping: port).bigEndian)
    address.sin_addr = in_addr(s_addr: 0)
    let bound = withUnsafePointer(to: &address) { pointer in
      pointer.withMemoryRebound(to: sockaddr.self, capacity: 1) {
        bind(fd, $0, socklen_t(MemoryLayout<sockaddr_in>.size))
      }
    }
    if bound != 0 || Darwin.listen(fd, 16) != 0 {
      Darwin.close(fd)
      return nil
    }
    return fd
  }

  private static func localPort(_ fd: Int32) -> Int {
    var address = sockaddr_in()
    var length = socklen_t(MemoryLayout<sockaddr_in>.size)
    let ok = withUnsafeMutablePointer(to: &address) { pointer in
      pointer.withMemoryRebound(to: sockaddr.self, capacity: 1) {
        getsockname(fd, $0, &length)
      }
    }
    return ok == 0 ? Int(UInt16(bigEndian: address.sin_port)) : 0
  }

  private func current(_ gen: Int) -> Int32? {
    lock.lock()
    defer { lock.unlock() }
    return wanted && generation == gen ? listenFd : nil
  }

  /// iOS takes a listening socket back while the app is in the background: listen again, on the same port.
  private func reopen(_ gen: Int) {
    lock.lock()
    defer { lock.unlock() }
    guard wanted, generation == gen else { return }
    if listenFd >= 0 { Darwin.close(listenFd) }
    listenFd = Self.openListener(port: boundPort) ?? -1
  }

  private func acceptLoop(_ gen: Int) {
    while true {
      guard let fd = current(gen) else { return }
      if fd < 0 {
        Thread.sleep(forTimeInterval: 1)
        reopen(gen)
        continue
      }
      var waiting = pollfd(fd: fd, events: Int16(POLLIN), revents: 0)
      let ready = poll(&waiting, 1, 1000)
      if ready == 0 { continue } // look at "wanted" again
      if ready < 0 {
        if errno == EINTR { continue }
        Thread.sleep(forTimeInterval: 0.5)
        reopen(gen)
        continue
      }
      if waiting.revents & Int16(POLLERR | POLLHUP | POLLNVAL) != 0 {
        Thread.sleep(forTimeInterval: 0.5)
        reopen(gen)
        continue
      }
      var address = sockaddr_in()
      var length = socklen_t(MemoryLayout<sockaddr_in>.size)
      let client = withUnsafeMutablePointer(to: &address) { pointer in
        pointer.withMemoryRebound(to: sockaddr.self, capacity: 1) {
          accept(fd, $0, &length)
        }
      }
      if client < 0 {
        if errno == EINTR || errno == EAGAIN || errno == ECONNABORTED { continue }
        Thread.sleep(forTimeInterval: 0.5)
        reopen(gen)
        continue
      }
      var inet = address.sin_addr
      var text = [CChar](repeating: 0, count: Int(INET_ADDRSTRLEN))
      let ip = inet_ntop(AF_INET, &inet, &text, socklen_t(INET_ADDRSTRLEN)) != nil ? String(cString: text) : ""
      let socket = ShareSocket(fd: client, remoteIp: ip)
      guard enter(ip) else {
        socket.close()
        continue
      }
      DispatchQueue.global(qos: .userInitiated).async { [weak self] in
        guard let self else {
          socket.close()
          return
        }
        self.handle(socket)
        self.leave(ip)
      }
    }
  }

  private func enter(_ address: String) -> Bool {
    lock.lock()
    defer { lock.unlock() }
    let mine = connections[address] ?? 0
    let all = connections.values.reduce(0, +)
    if mine >= Self.maxPerAddress || all >= Self.maxConnections { return false }
    connections[address] = mine + 1
    return true
  }

  private func leave(_ address: String) {
    lock.lock()
    defer { lock.unlock() }
    let left = (connections[address] ?? 1) - 1
    connections[address] = left > 0 ? left : nil
  }

  // -------------------------------------------------------------- requests

  private func handle(_ socket: ShareSocket) {
    defer { socket.close() }
    socket.setTimeouts(readMs: 10_000, writeMs: 30_000)
    let reader = SocketReader(socket)
    do {
      guard let head = try LanHttp.parseRequest(reader) else { return }
      socket.setTimeouts(readMs: 30_000, writeMs: 30_000)
      guard head.path.hasPrefix(LanHttp.prefix) else { return LanHttp.respond(socket, 404, "{}") }
      let route = String(head.path.dropFirst(LanHttp.prefix.count))
      switch (head.method, route) {
      case ("GET", "hello"): hello(head, socket)
      case ("POST", "offer"): try offer(head, socket, reader)
      case ("PUT", "file"): file(head, socket, reader)
      case ("GET", "state"): state(head, socket)
      case ("POST", "cancel"): cancel(head, socket)
      default: LanHttp.respond(socket, 404, "{}")
      }
    } catch {
      NSLog("[ConnectShare] request failed: \(error)")
    }
  }

  private func hello(_ head: LanHttp.Head, _ socket: ShareSocket) {
    var body: [String: Any] = ["app": LanHttp.app, "v": 1]
    let key = self.key
    if key.isEmpty || head.query["k"] != key { return LanHttp.respond(socket, 403, Json.string(body)) }
    let card = self.card
    for name in ["pid", "name", "pic", "device"] { body[name] = card[name] ?? "" }
    LanHttp.respond(socket, 200, Json.string(body))
  }

  private func offer(_ head: LanHttp.Head, _ socket: ShareSocket, _ reader: SocketReader) throws {
    guard let text = try LanHttp.readBody(reader, length: head.contentLength, max: 512 * 1024) else {
      return LanHttp.respond(socket, 413, "{}")
    }
    guard let body = Json.parse(text) else { return LanHttp.respond(socket, 400, "{}") }
    let key = self.key
    if key.isEmpty || Json.str(body, "k") != key {
      return LanHttp.respond(socket, 403, #"{"accept":false,"reason":"key"}"#)
    }
    let tid = Json.str(body, "tid")
    let from = body["from"] as? [String: Any] ?? [:]
    let rawFiles = body["files"] as? [[String: Any]] ?? []
    if rawFiles.isEmpty || rawFiles.count > 500 { return LanHttp.respond(socket, 400, "{}") }
    let files = rawFiles.map { file in
      TransferFile(
        name: FileStore.cleanName(Json.str(file, "name", "file")),
        size: max(0, Json.int64(file, "size", -1)),
        mime: String(Json.str(file, "mime", "application/octet-stream").prefix(120)),
        source: nil
      )
    }
    if files.contains(where: { $0.size > Self.maxFileBytes }) { return LanHttp.respond(socket, 400, "{}") }
    let offer = PendingOffer(address: socket.remoteIp)
    lock.lock()
    if !Transfers.validTid(tid) || pending[tid] != nil || Transfers.get(tid) != nil {
      lock.unlock()
      return LanHttp.respond(socket, 409, #"{"accept":false,"reason":"duplicate"}"#)
    }
    if pending.count >= Self.maxOffers
      || pending.values.filter({ $0.address == offer.address }).count >= Self.maxOffersPerAddress {
      lock.unlock()
      return LanHttp.respond(socket, 200, #"{"accept":false,"reason":"busy"}"#)
    }
    pending[tid] = offer
    lock.unlock()

    ShareEvents.emit("offer", [
      "tid": tid,
      "via": "lan",
      "nfc": Json.bool(body, "nfc"),
      "ip": socket.remoteIp,
      "from": [
        "profileId": String(Json.str(from, "pid").prefix(64)),
        "name": String(Json.str(from, "name").prefix(80)),
        "profilePic": String(Json.str(from, "pic").prefix(600)),
        "deviceName": String(Json.str(from, "device").prefix(48)),
      ],
      "files": files.map { file -> [String: Any] in ["name": file.name, "size": file.size, "mime": file.mime] },
      "total": files.reduce(Int64(0)) { $0 + $1.size },
    ])
    let answered = offer.answered.wait(timeout: .now() + Self.offerWaitSeconds) == .success
    lock.lock()
    pending.removeValue(forKey: tid)
    lock.unlock()
    if !answered || offer.reason == "closed" {
      ShareEvents.emit("end", ["tid": tid, "direction": "receive", "status": "expired"])
      return LanHttp.respond(socket, 200, #"{"accept":false,"reason":"timeout"}"#)
    }
    if offer.reason == "cancelled" {
      return LanHttp.respond(socket, 200, #"{"accept":false,"reason":"cancelled"}"#)
    }
    if !offer.accept {
      return LanHttp.respond(socket, 200, Json.string(["accept": false, "reason": offer.reason ?? "declined"]))
    }
    let name = Json.str(from, "name").trimmingCharacters(in: .whitespaces)
    let transfer = Transfer(tid: tid, direction: "receive", via: "lan", files: files, peerName: name.isEmpty ? "someone" : name)
    transfer.token = Transfers.token()
    transfer.state = "transferring"
    Transfers.add(transfer)
    transfer.progress(force: true)
    LanHttp.respond(socket, 200, Json.string(["accept": true, "token": transfer.token ?? ""]))
  }

  /// Only a transfer accepted here over the Wi-Fi, and only with the token handed out for it.
  private func mayTouch(_ transfer: Transfer, _ head: LanHttp.Head) -> Bool {
    guard transfer.direction == "receive", transfer.via == "lan", let token = transfer.token else { return false }
    return head.query["t"] == token
  }

  private func file(_ head: LanHttp.Head, _ socket: ShareSocket, _ reader: SocketReader) {
    guard let transfer = Transfers.get(head.query["tid"] ?? "") else { return LanHttp.respond(socket, 410, "{}") }
    if !mayTouch(transfer, head) { return LanHttp.respond(socket, 403, "{}") }
    if transfer.cancelled { return LanHttp.respond(socket, 410, "{}") }
    guard let index = Int(head.query["i"] ?? ""), transfer.files.indices.contains(index) else {
      return LanHttp.respond(socket, 400, "{}")
    }
    let entry = transfer.files[index]
    let length = head.contentLength
    if length != entry.size { return LanHttp.respond(socket, 400, #"{"error":"size"}"#) }
    // Each file once: again and again would fill the phone.
    if !entry.take() { return LanHttp.respond(socket, 409, "{}") }
    transfer.fileIndex = index
    transfer.setCurrent { socket.shutdownBoth() }
    let saved: SavedFile
    do {
      saved = try FileStore.create(name: entry.name, mime: entry.mime)
    } catch {
      LanHttp.respond(socket, 507, #"{"error":"storage"}"#)
      transfer.abort()
      Transfers.end(transfer, "failed", "storage")
      return
    }
    var remaining = length
    entry.done = 0
    let size = 256 * 1024
    let buffer = UnsafeMutableRawPointer.allocate(byteCount: size, alignment: 8)
    defer { buffer.deallocate() }
    do {
      while remaining > 0 {
        if transfer.cancelled { throw ShareError.io("cancelled") }
        let n = try reader.read(into: buffer, max: Int(min(Int64(size), remaining)))
        if n <= 0 { break }
        try saved.write(buffer, n)
        remaining -= Int64(n)
        entry.done += Int64(n)
        transfer.progress()
      }
    } catch {
      remaining = max(remaining, 1)
    }
    if remaining > 0 {
      saved.discard()
      entry.done = 0
      transfer.setCurrent(nil)
      // The sender either stopped (it says so with cancel) or the Wi-Fi went.
      Thread.sleep(forTimeInterval: 1.5)
      if Transfers.get(transfer.tid) != nil {
        if transfer.cancelled {
          Transfers.end(transfer, "cancelled")
        } else {
          Transfers.end(transfer, "failed", "connection")
        }
      }
      return
    }
    saved.finish()
    let uri = saved.shareURL.absoluteString
    entry.savedUri = uri
    ShareEvents.emit("file", [
      "tid": transfer.tid,
      "index": index,
      "uri": uri,
      "name": entry.name,
      "mime": entry.mime,
      "size": entry.size,
    ])
    LanHttp.respond(socket, 200, #"{"ok":true}"#)
    transfer.setCurrent(nil)
    transfer.progress(force: true)
    if transfer.files.allSatisfy({ $0.savedUri != nil }) { Transfers.end(transfer, "done") }
  }

  private func state(_ head: LanHttp.Head, _ socket: ShareSocket) {
    let tid = head.query["tid"] ?? ""
    let state: String
    if let transfer = Transfers.get(tid) {
      if !mayTouch(transfer, head) { return LanHttp.respond(socket, 403, "{}") }
      state = transfer.cancelled ? "cancelled" : transfer.state
    } else {
      state = "gone"
    }
    LanHttp.respond(socket, 200, Json.string(["state": state]))
  }

  private func cancel(_ head: LanHttp.Head, _ socket: ShareSocket) {
    let tid = head.query["tid"] ?? ""
    lock.lock()
    let offer = pending[tid]
    lock.unlock()
    let key = self.key
    if let offer, !key.isEmpty, head.query["k"] == key, offer.address == socket.remoteIp {
      offer.reason = "cancelled"
      offer.answered.signal()
      ShareEvents.emit("end", ["tid": tid, "direction": "receive", "status": "cancelled", "byPeer": true])
      return LanHttp.respond(socket, 200, #"{"ok":true}"#)
    }
    guard let transfer = Transfers.get(tid) else { return LanHttp.respond(socket, 200, #"{"ok":true}"#) }
    if !mayTouch(transfer, head) { return LanHttp.respond(socket, 403, "{}") }
    transfer.cancelledByPeer = true
    transfer.abort()
    LanHttp.respond(socket, 200, #"{"ok":true}"#)
    Transfers.end(transfer, "cancelled")
  }

  /// Our side stops a transfer: the sender sees the connection drop and asks state.
  func cancel(tid: String) {
    lock.lock()
    let offer = pending[tid]
    lock.unlock()
    if let offer {
      offer.reason = "declined"
      offer.answered.signal()
    }
    guard let transfer = Transfers.get(tid) else { return }
    transfer.abort()
    Transfers.end(transfer, "cancelled")
  }
}
