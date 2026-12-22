import Foundation

/// Sending to another phone's receiver, and finding out whether it can be reached (LanSender.kt).
enum LanSender {
  /**
   * Tries every address at once; gives the first that answers as Connect
   * Share with this key, or nil: the phones are not on the same network.
   */
  static func probe(ips: [String], port: Int, key: String, timeoutMs: Int) -> [String: Any]? {
    var seen = Set<String>()
    let unique = ips.filter { seen.insert($0).inserted }
    if unique.isEmpty || port <= 0 { return nil }
    let lock = NSLock()
    var found: [String: Any]?
    var left = unique.count
    let finished = DispatchSemaphore(value: 0)
    for ip in unique {
      DispatchQueue.global(qos: .userInitiated).async {
        var hit: [String: Any]?
        if let response = try? LanHttp.call(
          ip: ip, port: port, method: "GET", pathAndQuery: "hello?k=\(LanHttp.encode(key))", json: nil,
          connectTimeoutMs: timeoutMs, readTimeoutMs: timeoutMs
        ), response.code == 200, var body = Json.parse(response.body), Json.str(body, "app") == LanHttp.app {
          body["ip"] = ip
          hit = body
        }
        lock.lock()
        if found == nil, let hit { found = hit }
        left -= 1
        let done = found != nil || left == 0
        lock.unlock()
        if done { finished.signal() }
      }
    }
    _ = finished.wait(timeout: .now() + .milliseconds(timeoutMs + 500))
    lock.lock()
    defer { lock.unlock() }
    return found
  }

  /**
   * Offers the files, waits for the other phone to accept, then sends them
   * one after the other. Returns the end status; progress goes out as events.
   */
  static func send(transfer: Transfer, ip: String, port: Int, key: String, from: [String: Any], nfc: Bool) -> String {
    let offer: [String: Any] = [
      "k": key,
      "tid": transfer.tid,
      "from": from,
      "nfc": nfc,
      "total": transfer.total,
      "files": transfer.files.map { file -> [String: Any] in ["name": file.name, "size": file.size, "mime": file.mime] },
    ]
    let answer: LanHttp.Response
    do {
      answer = try LanHttp.call(
        ip: ip, port: port, method: "POST", pathAndQuery: "offer", json: Json.string(offer),
        connectTimeoutMs: 4000, readTimeoutMs: 90_000,
        onSocket: { socket in
          if let socket {
            transfer.setCurrent { socket.shutdownBoth() }
          } else {
            transfer.setCurrent(nil)
          }
        }
      )
    } catch {
      if transfer.cancelled { return finish(transfer, "cancelled") }
      NSLog("[ConnectShare] offer failed: \(error)")
      return finish(transfer, "failed", "unreachable")
    }
    let body = Json.parse(answer.body) ?? [:]
    if transfer.cancelled { return finish(transfer, "cancelled") }
    if answer.code != 200 || !Json.bool(body, "accept") {
      let reason = Json.str(body, "reason", answer.code == 403 ? "key" : "declined")
      switch reason {
      case "timeout": return finish(transfer, "expired")
      case "busy": return finish(transfer, "declined", "busy")
      case "key": return finish(transfer, "failed", "key")
      case "cancelled": return finish(transfer, "cancelled")
      default: return finish(transfer, "declined", reason)
      }
    }
    let token = Json.str(body, "token")
    transfer.token = token
    transfer.state = "transferring"
    ShareEvents.emit("accepted", ["tid": transfer.tid])
    transfer.progress(force: true)

    for (index, file) in transfer.files.enumerated() {
      if transfer.cancelled { return stop(transfer, ip: ip, port: port) }
      transfer.fileIndex = index
      var ok = false
      do {
        ok = try upload(transfer, index: index, file: file, ip: ip, port: port, token: token)
      } catch {
        NSLog("[ConnectShare] upload failed: \(error)")
      }
      transfer.setCurrent(nil)
      if !ok {
        if transfer.cancelled { return stop(transfer, ip: ip, port: port) }
        // Did the receiver stop it, or did the connection go?
        var state = ""
        if let response = try? LanHttp.call(
          ip: ip, port: port, method: "GET", pathAndQuery: "state?tid=\(transfer.tid)&t=\(token)", json: nil,
          connectTimeoutMs: 2500, readTimeoutMs: 2500
        ) {
          state = Json.str(Json.parse(response.body), "state")
        }
        if state == "cancelled" || state == "gone" {
          transfer.cancelledByPeer = true
          return finish(transfer, "cancelled")
        }
        return finish(transfer, "failed", "connection")
      }
      transfer.progress(force: true)
    }
    return finish(transfer, "done")
  }

  private static func upload(_ transfer: Transfer, index: Int, file: TransferFile, ip: String, port: Int, token: String) throws -> Bool {
    guard let source = file.source else { return false }
    file.done = 0
    let socket = try ShareSocket.connect(ip: ip, port: port, timeoutMs: 4000, readTimeoutMs: 60_000)
    defer { socket.close() }
    transfer.setCurrent { socket.shutdownBoth() }
    let head = "PUT \(LanHttp.prefix)file?tid=\(transfer.tid)&i=\(index)&t=\(token) HTTP/1.1\r\nHost: \(ip):\(port)\r\n" +
      "Content-Type: application/octet-stream\r\nContent-Length: \(file.size)\r\nConnection: close\r\n\r\n"
    try socket.write(Data(head.utf8))
    let input = try FileStore.open(source)
    defer { try? input.close() }
    var remaining = file.size
    while remaining > 0 {
      if transfer.cancelled { return false }
      let chunk = try autoreleasepool { try input.read(upToCount: Int(min(Int64(256 * 1024), remaining))) }
      guard let chunk, !chunk.isEmpty else { throw ShareError.io("File got shorter") }
      try socket.write(chunk)
      remaining -= Int64(chunk.count)
      file.done += Int64(chunk.count)
      transfer.progress()
    }
    let response = try LanHttp.readResponse(SocketReader(socket))
    return response.code == 200
  }

  private static func stop(_ transfer: Transfer, ip: String, port: Int) -> String {
    let token = transfer.token
    DispatchQueue.global(qos: .utility).async {
      let query = token.map { "t=\($0)" } ?? "k="
      _ = try? LanHttp.call(
        ip: ip, port: port, method: "POST", pathAndQuery: "cancel?tid=\(transfer.tid)&\(query)", json: nil,
        connectTimeoutMs: 2000, readTimeoutMs: 2000
      )
    }
    return finish(transfer, "cancelled")
  }

  /// Before the offer is answered there is no token yet: cancel with the key.
  static func cancelOffer(tid: String, ip: String, port: Int, key: String) {
    DispatchQueue.global(qos: .utility).async {
      _ = try? LanHttp.call(
        ip: ip, port: port, method: "POST", pathAndQuery: "cancel?tid=\(tid)&k=\(LanHttp.encode(key))", json: nil,
        connectTimeoutMs: 2000, readTimeoutMs: 2000
      )
    }
  }

  private static func finish(_ transfer: Transfer, _ status: String, _ error: String? = nil) -> String {
    Transfers.end(transfer, status, error)
    return status
  }
}
