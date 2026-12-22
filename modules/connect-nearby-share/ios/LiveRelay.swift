import Foundation

/**
 * Live sharing through the Connect server (server: Routes/shareRoutes.js), the
 * same as LiveRelay.kt: the sender PUTs each file in 1 MiB chunks, the
 * receiver GETs them in order. The server keeps only a few chunks, so both
 * phones must be online at the same time.
 */
enum LiveRelay {
  private static let chunkSize = 1024 * 1024
  private static let maxRetries = 8

  private struct Closed: Error {}

  private static let session: URLSession = {
    let config = URLSessionConfiguration.default
    config.timeoutIntervalForRequest = 40
    config.timeoutIntervalForResource = 120
    config.requestCachePolicy = .reloadIgnoringLocalCacheData
    config.urlCache = nil
    config.waitsForConnectivity = false
    return URLSession(configuration: config)
  }()

  private static func url(_ base: String, _ tid: String, _ file: Int, _ seq: Int) -> URL? {
    var root = base
    while root.hasSuffix("/") { root.removeLast() }
    return URL(string: "\(root)/api/share/relay/\(tid)/\(file)/\(seq)")
  }

  /// One request, waited for on this (background) thread. Code -1: no answer.
  private static func request(_ transfer: Transfer, _ url: URL, method: String, token: String, body: Data?) -> (Int, Data?) {
    var request = URLRequest(url: url)
    request.httpMethod = method
    request.setValue(token, forHTTPHeaderField: "Authorization")
    request.setValue("*/*", forHTTPHeaderField: "Accept")
    if let body {
      request.setValue("application/octet-stream", forHTTPHeaderField: "Content-Type")
      request.httpBody = body
    }
    let done = DispatchSemaphore(value: 0)
    var code = -1
    var data: Data?
    let task = session.dataTask(with: request) { received, response, _ in
      code = (response as? HTTPURLResponse)?.statusCode ?? -1
      data = received
      done.signal()
    }
    transfer.setCurrent { task.cancel() }
    task.resume()
    done.wait()
    transfer.setCurrent(nil)
    return (code, data)
  }

  private static func backoff(_ attempt: Int) {
    Thread.sleep(forTimeInterval: min(8.0, 0.5 * Double(1 << min(attempt, 4))))
  }

  static func send(transfer: Transfer, base: String, token: String) -> String {
    transfer.state = "transferring"
    transfer.progress(force: true)
    do {
      for (index, file) in transfer.files.enumerated() {
        transfer.fileIndex = index
        file.done = 0
        if file.size == 0 { continue }
        guard let source = file.source, let input = try? FileStore.open(source) else {
          return end(transfer, "failed", "source")
        }
        defer { try? input.close() }
        var seq = 0
        while file.done < file.size {
          if transfer.cancelled { return end(transfer, "cancelled") }
          let chunk = try autoreleasepool { try input.read(upToCount: chunkSize) }
          guard let chunk, !chunk.isEmpty else { return end(transfer, "failed", "source") }
          guard let target = url(base, transfer.tid, index, seq) else { return end(transfer, "failed", "connection") }
          try put(transfer, target, token: token, body: chunk)
          file.done += Int64(chunk.count)
          seq += 1
          transfer.progress()
        }
      }
    } catch is Closed {
      return end(transfer, transfer.cancelled ? "cancelled" : "failed", transfer.cancelled ? nil : "closed")
    } catch {
      NSLog("[ConnectShare] live send failed: \(error)")
      return end(transfer, transfer.cancelled ? "cancelled" : "failed", "connection")
    }
    // Everything is on the server; the receiver says "done" over the socket.
    transfer.state = "uploaded"
    transfer.progress(force: true)
    return end(transfer, "done")
  }

  private static func put(_ transfer: Transfer, _ url: URL, token: String, body: Data) throws {
    var attempt = 0
    while true {
      if transfer.cancelled { throw Closed() }
      let (code, _) = request(transfer, url, method: "PUT", token: token, body: body)
      if transfer.cancelled { throw Closed() }
      switch code {
      case 200: return
      case 429: continue // the receiver is behind: the same chunk again at once
      case 400, 403, 409, 410: throw Closed()
      default:
        if attempt >= maxRetries { throw ShareError.io("relay \(code)") }
        backoff(attempt)
        attempt += 1
      }
    }
  }

  static func receive(transfer: Transfer, base: String, token: String) -> String {
    transfer.state = "transferring"
    transfer.progress(force: true)
    for (index, file) in transfer.files.enumerated() {
      transfer.fileIndex = index
      file.done = 0
      let saved: SavedFile
      do {
        saved = try FileStore.create(name: file.name, mime: file.mime)
      } catch {
        return end(transfer, "failed", "storage")
      }
      do {
        var seq = 0
        while file.done < file.size {
          if transfer.cancelled { throw Closed() }
          guard let target = url(base, transfer.tid, index, seq) else { throw Closed() }
          let chunk = try get(transfer, target, token: token)
          if chunk.isEmpty || file.done + Int64(chunk.count) > file.size { throw Closed() }
          try saved.write(chunk)
          file.done += Int64(chunk.count)
          seq += 1
          transfer.progress()
        }
      } catch {
        saved.discard()
        let status = transfer.cancelled || error is Closed ? "cancelled" : "failed"
        if status == "cancelled" && !transfer.cancelled { transfer.cancelledByPeer = true }
        return end(transfer, status, status == "failed" ? "connection" : nil)
      }
      saved.finish()
      let uri = saved.shareURL.absoluteString
      file.savedUri = uri
      ShareEvents.emit("file", [
        "tid": transfer.tid,
        "index": index,
        "uri": uri,
        "name": file.name,
        "mime": file.mime,
        "size": file.size,
      ])
      transfer.progress(force: true)
    }
    return end(transfer, "done")
  }

  private static func get(_ transfer: Transfer, _ url: URL, token: String) throws -> Data {
    var attempt = 0
    while true {
      if transfer.cancelled { throw Closed() }
      let (code, data) = request(transfer, url, method: "GET", token: token, body: nil)
      if transfer.cancelled { throw Closed() }
      switch code {
      case 200:
        if let data { return data }
        if attempt >= maxRetries { throw ShareError.io("relay empty") }
        backoff(attempt)
        attempt += 1
      case 204: continue // not there yet: ask again (the server waited already)
      case 400, 403, 409, 410: throw Closed()
      default:
        if attempt >= maxRetries { throw ShareError.io("relay \(code)") }
        backoff(attempt)
        attempt += 1
      }
    }
  }

  private static func end(_ transfer: Transfer, _ status: String, _ error: String? = nil) -> String {
    Transfers.end(transfer, status, error)
    return status
  }
}
