import Foundation
import Network

/// A yes/no shared by callbacks that all run on one queue.
final class VpnFlag {
  var value = false
}

protocol VpnLocalProxyListener: AnyObject {
  /// Another server took over.
  func vpnSwitched(_ upstream: VpnUpstream, remaining: Int)
  /// A dead server was dropped from the pool.
  func vpnDropped(_ upstream: VpnUpstream, remaining: Int)
  /// No server could carry a connection.
  func vpnExhausted()
  /// The proxy had to reopen on another port (after the app was suspended).
  func vpnPortChanged(_ port: UInt16)
}

/// A proxy on 127.0.0.1 that the browser's web view uses. Each connection
/// goes out through the current public proxy; when that one fails, the same
/// connection is retried through the next, so the page keeps loading while
/// servers come and go.
///
/// It fails closed: with no working server a connection is dropped, never
/// sent directly. Only HTTPS is carried, so a public proxy sees site names
/// but not page content.
///
/// The same rules as the Android app's LocalProxyServer.kt. All state lives
/// on `queue`; the public functions may be called from any thread.
final class VpnLocalProxy {
  fileprivate final class Entry {
    let upstream: VpnUpstream
    var fails = 0
    var workedAt: UInt64 = 0

    init(_ upstream: VpnUpstream) {
      self.upstream = upstream
    }

    func workedRecently() -> Bool {
      workedAt != 0 && DispatchTime.now().uptimeNanoseconds - workedAt < VpnLocalProxy.recentNanos
    }
  }

  fileprivate static let maxAttempts = 4
  fileprivate static let recentNanos: UInt64 = 45_000_000_000
  fileprivate static let switchAfterFails = 2
  fileprivate static let dropAfterFails = 4
  fileprivate static let clientTimeout: TimeInterval = 30
  fileprivate static let connectTimeout: TimeInterval = 5
  fileprivate static let replyTimeout: TimeInterval = 8
  fileprivate static let maxRequestHead = 16 * 1024
  fileprivate static let maxTlsRecord = 18 * 1024
  fileprivate static let bufferSize = 64 * 1024
  fileprivate static let tlsHandshake: UInt8 = 0x16
  fileprivate static let tlsAlert: UInt8 = 0x15

  let queue = DispatchQueue(label: "online.connect.vpn.proxy")
  weak var listener: VpnLocalProxyListener?

  private var pool: [Entry] = []
  private var current: Entry?
  private var server: NWListener?
  private var sessions: [ObjectIdentifier: Session] = [:]
  fileprivate var running = false
  private var port: UInt16 = 0

  // MARK: Control (any thread)

  /// Starts listening with these servers; answers with the port on 127.0.0.1.
  func start(_ upstreams: [VpnUpstream], completion: @escaping (Result<UInt16, Error>) -> Void) {
    queue.async {
      self.shutDown()
      self.pool = upstreams.map { Entry($0) }
      self.current = self.pool.first
      self.running = true
      self.listen(on: 0) { result in
        if case .failure = result { self.shutDown() }
        completion(result)
      }
    }
  }

  func stop(completion: (() -> Void)? = nil) {
    queue.async {
      self.shutDown()
      completion?()
    }
  }

  func add(_ upstreams: [VpnUpstream]) {
    queue.async {
      for upstream in upstreams where !self.pool.contains(where: { $0.upstream == upstream }) {
        self.pool.append(Entry(upstream))
      }
      if self.current == nil { self.current = self.pool.first }
    }
  }

  /// Drops the current server and moves to the next; nil when none is left.
  func next(completion: @escaping (VpnUpstream?) -> Void) {
    queue.async {
      // Open tunnels still run through the old server.
      let open = Array(self.sessions.values)
      if let current = self.current, let index = self.pool.firstIndex(where: { $0 === current }) {
        self.pool.remove(at: index)
      }
      self.current = self.pool.first
      open.forEach { $0.close() }
      completion(self.current?.upstream)
    }
  }

  func currentServer(completion: @escaping (VpnUpstream?) -> Void) {
    queue.async { completion(self.current?.upstream) }
  }

  /// The app came back to the front: iOS may have taken the listening socket
  /// away while the app was suspended. Reopens it when nothing answers.
  func checkListening() {
    queue.async {
      guard self.running, self.port != 0, let port = NWEndpoint.Port(rawValue: self.port) else { return }
      let probe = NWConnection(host: .ipv4(.loopback), port: port, using: .tcp)
      let done = VpnFlag()
      let finish: (Bool) -> Void = { alive in
        guard !done.value else { return }
        done.value = true
        probe.stateUpdateHandler = nil
        probe.cancel()
        if !alive { self.relisten() }
      }
      probe.stateUpdateHandler = { state in
        switch state {
        case .ready: finish(true)
        case .waiting, .failed: finish(false)
        default: break
        }
      }
      probe.start(queue: self.queue)
      self.queue.asyncAfter(deadline: .now() + 2) { finish(false) }
    }
  }

  // MARK: Listening (queue only)

  private func shutDown() {
    running = false
    port = 0
    server?.stateUpdateHandler = nil
    server?.newConnectionHandler = nil
    server?.cancel()
    server = nil
    Array(sessions.values).forEach { $0.close() }
    sessions.removeAll()
  }

  private func listen(on wanted: UInt16, completion: @escaping (Result<UInt16, Error>) -> Void) {
    let tcp = NWProtocolTCP.Options()
    tcp.noDelay = true
    let parameters = NWParameters(tls: nil, tcp: tcp)
    parameters.allowLocalEndpointReuse = true
    // This phone only: nothing else on the Wi-Fi can use the proxy.
    parameters.requiredLocalEndpoint = NWEndpoint.hostPort(
      host: .ipv4(.loopback), port: NWEndpoint.Port(rawValue: wanted) ?? .any)

    let made: NWListener
    do {
      made = try NWListener(using: parameters)
    } catch {
      completion(.failure(error))
      return
    }
    let answered = VpnFlag()
    made.stateUpdateHandler = { [weak self, weak made] state in
      guard let self, let made, self.server === made else { return }
      switch state {
      case .ready:
        guard !answered.value else { return }
        answered.value = true
        guard let port = made.port?.rawValue, port != 0 else {
          self.dropServer(made)
          completion(.failure(NWError.posix(.EADDRNOTAVAIL)))
          return
        }
        self.port = port
        completion(.success(port))
      case .waiting(let error), .failed(let error):
        self.dropServer(made)
        if answered.value {
          self.relisten()
        } else {
          answered.value = true
          completion(.failure(error))
        }
      default:
        break
      }
    }
    made.newConnectionHandler = { [weak self] connection in
      self?.accept(connection)
    }
    server = made
    made.start(queue: queue)
  }

  private func dropServer(_ made: NWListener) {
    made.stateUpdateHandler = nil
    made.newConnectionHandler = nil
    made.cancel()
    if server === made { server = nil }
  }

  /// Opens the listening socket again, on the same port when it is free.
  private func relisten() {
    guard running else { return }
    let old = port
    if let server { dropServer(server) }
    listen(on: old) { result in
      guard self.running, case .failure = result else { return }
      self.listen(on: 0) { result in
        guard self.running else { return }
        if case .success(let port) = result {
          self.listener?.vpnPortChanged(port)
        }
        // Still nothing: pages fail (never go direct) until the VPN restarts.
      }
    }
  }

  private func accept(_ connection: NWConnection) {
    guard running else {
      connection.cancel()
      return
    }
    let session = Session(owner: self, client: connection)
    sessions[ObjectIdentifier(session)] = session
    session.start()
  }

  fileprivate func release(_ session: Session) {
    sessions.removeValue(forKey: ObjectIdentifier(session))
  }

  // MARK: Servers (queue only)

  fileprivate func pick(excluding missed: [Entry]) -> Entry? {
    if let current, !missed.contains(where: { $0 === current }) { return current }
    return pool.first { entry in !missed.contains(where: { $0 === entry }) }
  }

  /// `entry` reached the site, so the misses before it were the servers'.
  fileprivate func reached(through entry: Entry, after missed: [Entry]) {
    missed.forEach { failed($0) }
    entry.fails = 0
    entry.workedAt = DispatchTime.now().uptimeNanoseconds
    // One miss on the current server is normal; repeated ones move on.
    if let active = current, active !== entry, active.fails >= VpnLocalProxy.switchAfterFails,
      pool.contains(where: { $0 === entry })
    {
      current = entry
      listener?.vpnSwitched(entry.upstream, remaining: pool.count)
    }
  }

  /// Nobody reached the site. If a server worked moments ago the site is
  /// down, not the servers; otherwise the servers (or this phone's network) are.
  fileprivate func nobodyReached(_ missed: [Entry]) {
    guard running, !missed.contains(where: { $0.workedRecently() }) else { return }
    missed.forEach { failed($0) }
    listener?.vpnExhausted()
  }

  private func failed(_ entry: Entry) {
    entry.fails += 1
    guard entry.fails >= VpnLocalProxy.dropAfterFails,
      let index = pool.firstIndex(where: { $0 === entry })
    else { return }
    pool.remove(at: index)
    var replacement: VpnUpstream?
    if current === entry {
      current = pool.first
      replacement = current?.upstream
    }
    listener?.vpnDropped(entry.upstream, remaining: pool.count)
    if let replacement { listener?.vpnSwitched(replacement, remaining: pool.count) }
  }

  // MARK: One connection from the web view

  fileprivate final class Session {
    private let owner: VpnLocalProxy
    private let client: NWConnection
    private var upstream: NWConnection?
    private var attempt: VpnTunnel?
    /// The server whose first answer is awaited.
    private var pending: Entry?
    private var missed: [Entry] = []
    private var buffer = Data()
    private var hello = Data()
    private var targetHost = ""
    private var targetPort: UInt16 = 0
    private var timer: DispatchWorkItem?
    private var closed = false

    init(owner: VpnLocalProxy, client: NWConnection) {
      self.owner = owner
      self.client = client
    }

    func start() {
      arm(VpnLocalProxy.clientTimeout) { [weak self] in self?.close() }
      // Holds the session until close() removes the handler.
      client.stateUpdateHandler = { state in
        switch state {
        case .failed, .cancelled: self.close()
        default: break
        }
      }
      client.start(queue: owner.queue)
      // The web view speaks SOCKS5 (VpnWebViews); HTTP CONNECT works too.
      need(1) {
        if self.buffer[self.buffer.startIndex] == 5 {
          self.readSocksGreeting()
        } else {
          self.readRequest()
        }
      }
    }

    func close() {
      guard !closed else { return }
      closed = true
      timer?.cancel()
      timer = nil
      attempt?.cancel()
      attempt = nil
      pending = nil
      client.stateUpdateHandler = nil
      client.cancel()
      upstream?.stateUpdateHandler = nil
      upstream?.cancel()
      upstream = nil
      owner.release(self)
    }

    private func arm(_ seconds: TimeInterval, _ expired: @escaping () -> Void) {
      timer?.cancel()
      let item = DispatchWorkItem(block: expired)
      timer = item
      owner.queue.asyncAfter(deadline: .now() + seconds, execute: item)
    }

    /// Reads more from the web view into `buffer`.
    private func fill(then next: @escaping () -> Void) {
      client.receive(minimumIncompleteLength: 1, maximumLength: VpnLocalProxy.bufferSize) {
        data, _, _, _ in
        guard !self.closed else { return }
        guard let data, !data.isEmpty else {
          // The web view closed the connection.
          self.close()
          return
        }
        self.buffer.append(data)
        next()
      }
    }

    private func need(_ count: Int, then next: @escaping () -> Void) {
      if buffer.count >= count {
        next()
      } else {
        fill { self.need(count, then: next) }
      }
    }

    private func take(_ count: Int) -> Data {
      let taken = Data(buffer.prefix(count))
      buffer = Data(buffer.dropFirst(count))
      return taken
    }

    private func readRequest() {
      guard let end = buffer.range(of: Data("\r\n\r\n".utf8)) else {
        if buffer.count > VpnLocalProxy.maxRequestHead {
          close()
        } else {
          fill { self.readRequest() }
        }
        return
      }
      let head = take(buffer.distance(from: buffer.startIndex, to: end.upperBound))
      guard let target = Session.parseConnect(head) else {
        refuse()
        return
      }
      targetHost = target.host
      targetPort = target.port
      // Answer first, then hold the browser's opening TLS message: it can be
      // sent again through another server as long as nothing has come back.
      client.send(
        content: Data("HTTP/1.1 200 OK\r\n\r\n".utf8),
        completion: .contentProcessed { error in
          guard !self.closed else { return }
          if error != nil {
            self.close()
          } else {
            self.readHello()
          }
        })
    }

    // MARK: SOCKS5 from the web view

    private func readSocksGreeting() {
      need(2) {
        let methods = Int(self.buffer[self.buffer.startIndex + 1])
        self.need(2 + methods) {
          let offered = [UInt8](self.take(2 + methods).dropFirst(2))
          // Only "no login", which is all a proxy on 127.0.0.1 needs.
          guard offered.contains(0) else {
            self.reply(Data([5, 0xff]))
            return
          }
          self.sendThen(Data([5, 0])) { self.readSocksRequest() }
        }
      }
    }

    private func readSocksRequest() {
      need(4) {
        let head = [UInt8](self.buffer.prefix(4))
        guard head[0] == 5, head[1] == 1 else {
          // Only CONNECT: no UDP, no listening.
          self.reply(Data([5, 7, 0, 1, 0, 0, 0, 0, 0, 0]))
          return
        }
        let finish: (String, Int) -> Void = { host, used in
          let rest = self.take(used)
          let portBytes = [UInt8](rest.suffix(2))
          let port = UInt16(portBytes[0]) << 8 | UInt16(portBytes[1])
          guard !host.isEmpty, port > 0 else {
            self.reply(Data([5, 1, 0, 1, 0, 0, 0, 0, 0, 0]))
            return
          }
          self.targetHost = host
          self.targetPort = port
          // Answer first, then hold the browser's opening TLS message (see readRequest).
          self.sendThen(Data([5, 0, 0, 1, 0, 0, 0, 0, 0, 0])) { self.readHello() }
        }
        switch head[3] {
        case 1:
          self.need(4 + 4 + 2) {
            let bytes = [UInt8](self.buffer.prefix(8)).suffix(4)
            finish(bytes.map { String($0) }.joined(separator: "."), 10)
          }
        case 3:
          self.need(5) {
            let length = Int(self.buffer[self.buffer.startIndex + 4])
            self.need(5 + length + 2) {
              let name = Data(self.buffer.dropFirst(5).prefix(length))
              let host = String(decoding: name, as: UTF8.self)
              let allowed = CharacterSet(
                charactersIn: "ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789.-_")
              finish(host.unicodeScalars.allSatisfy { allowed.contains($0) } ? host : "", 5 + length + 2)
            }
          }
        case 4:
          self.need(4 + 16 + 2) {
            let bytes = [UInt8](self.buffer.prefix(20)).suffix(16)
            let groups = stride(from: bytes.startIndex, to: bytes.endIndex, by: 2).map {
              String(UInt16(bytes[$0]) << 8 | UInt16(bytes[$0 + 1]), radix: 16)
            }
            finish(groups.joined(separator: ":"), 22)
          }
        default:
          self.reply(Data([5, 8, 0, 1, 0, 0, 0, 0, 0, 0]))
        }
      }
    }

    /// Sends `data` to the web view, then goes on.
    private func sendThen(_ data: Data, _ next: @escaping () -> Void) {
      client.send(
        content: data,
        completion: .contentProcessed { error in
          guard !self.closed else { return }
          if error != nil {
            self.close()
          } else {
            next()
          }
        })
    }

    /// Sends a last answer and closes.
    private func reply(_ data: Data) {
      client.send(content: data, completion: .contentProcessed { _ in self.close() })
    }

    /// A plain http:// page: only HTTPS is carried.
    private func refuse() {
      let body = "<!doctype html><meta name=viewport content=\"width=device-width\">"
        + "<body style=\"font:16px -apple-system,sans-serif;padding:24px\">"
        + "<h3>This site has no secure version</h3><p>Only https:// pages open with the VPN.</p>"
      let reply = "HTTP/1.1 403 Forbidden\r\nContent-Type: text/html; charset=utf-8\r\n"
        + "Content-Length: \(body.utf8.count)\r\nConnection: close\r\n\r\n" + body
      client.send(content: Data(reply.utf8), completion: .contentProcessed { _ in self.close() })
    }

    static func parseConnect(_ head: Data) -> (host: String, port: UInt16)? {
      guard let lineEnd = head.range(of: Data("\r\n".utf8)) else { return nil }
      let line = String(decoding: head[head.startIndex..<lineEnd.lowerBound], as: UTF8.self)
      let parts = line.split(separator: " ", omittingEmptySubsequences: false)
      guard parts.count == 3, parts[0] == "CONNECT",
        parts[2] == "HTTP/1.1" || parts[2] == "HTTP/1.0"
      else { return nil }
      let target = parts[1]
      guard let colon = target.lastIndex(of: ":") else { return nil }
      var host = String(target[target.startIndex..<colon])
      let portText = target[target.index(after: colon)...]
      guard !portText.isEmpty, portText.count <= 5, portText.allSatisfy({ $0.isASCII && $0.isNumber }),
        let port = UInt16(portText), port > 0
      else { return nil }
      if host.hasPrefix("[") && host.hasSuffix("]") {
        host = String(host.dropFirst().dropLast())
      } else if host.contains(":") {
        return nil
      }
      guard !host.isEmpty, !host.contains(where: { $0.isWhitespace }) else { return nil }
      return (host, port)
    }

    /// The browser's first TLS record. Anything else is not carried: a plain
    /// http:// page gets the explanation, other traffic is closed.
    private func readHello() {
      need(5) {
        let header = [UInt8](self.buffer.prefix(5))
        let length = (Int(header[3]) << 8) | Int(header[4])
        guard header[0] == VpnLocalProxy.tlsHandshake, length <= VpnLocalProxy.maxTlsRecord else {
          // "GET /", "POST ", "HEAD ": a web request without encryption.
          if header.allSatisfy({ ($0 >= 0x41 && $0 <= 0x5a) || $0 == 0x20 || $0 == 0x2f }) {
            self.refuse()
          } else {
            self.close()
          }
          return
        }
        self.need(5 + length) {
          self.hello = self.take(5 + length)
          self.timer?.cancel()
          self.timer = nil
          self.connect()
        }
      }
    }

    private func connect() {
      guard !closed else { return }
      guard owner.running else {
        close()
        return
      }
      guard missed.count < VpnLocalProxy.maxAttempts, let entry = owner.pick(excluding: missed) else {
        owner.nobodyReached(missed)
        close()
        return
      }
      attempt = VpnTunnel.open(
        upstream: entry.upstream, host: targetHost, port: targetPort,
        connectTimeout: VpnLocalProxy.connectTimeout, replyTimeout: VpnLocalProxy.replyTimeout,
        queue: owner.queue
      ) { link in
        self.attempt = nil
        guard !self.closed else {
          link?.connection.cancel()
          return
        }
        guard let link else {
          self.missed.append(entry)
          self.connect()
          return
        }
        self.awaitAnswer(link, through: entry)
      }
    }

    /// Sends the held TLS message and waits for the site's first answer.
    private func awaitAnswer(_ link: VpnTunnelLink, through entry: Entry) {
      let connection = link.connection
      upstream = connection
      pending = entry
      connection.stateUpdateHandler = { state in
        switch state {
        case .failed, .cancelled:
          if self.pending === entry {
            self.miss(entry)
          } else if self.upstream === connection {
            self.close()
          }
        default:
          break
        }
      }
      arm(VpnLocalProxy.replyTimeout) { [weak self] in self?.miss(entry) }
      guard link.leftover.isEmpty else {
        // The proxy spoke before the site could have.
        miss(entry)
        return
      }
      connection.send(
        content: hello,
        completion: .contentProcessed { error in
          if error != nil { self.miss(entry) }
        })
      connection.receive(minimumIncompleteLength: 1, maximumLength: VpnLocalProxy.bufferSize) {
        data, _, _, error in
        guard !self.closed, self.pending === entry else { return }
        guard let data, !data.isEmpty, error == nil else {
          self.miss(entry)
          return
        }
        self.answered(data, through: entry)
      }
    }

    private func miss(_ entry: Entry) {
      guard !closed, pending === entry else { return }
      pending = nil
      timer?.cancel()
      timer = nil
      upstream?.stateUpdateHandler = nil
      upstream?.cancel()
      upstream = nil
      missed.append(entry)
      connect()
    }

    private func answered(_ first: Data, through entry: Entry) {
      guard !closed, pending === entry, let connection = upstream else { return }
      // A proxy that answers with its own web page instead of the site.
      let kind = first[first.startIndex]
      guard kind == VpnLocalProxy.tlsHandshake || kind == VpnLocalProxy.tlsAlert else {
        miss(entry)
        return
      }
      pending = nil
      timer?.cancel()
      timer = nil
      owner.reached(through: entry, after: missed)
      client.send(
        content: first,
        completion: .contentProcessed { error in
          guard !self.closed else { return }
          if error != nil {
            self.close()
            return
          }
          self.pump(from: connection, to: self.client)
        })
      let early = buffer
      buffer = Data()
      if early.isEmpty {
        pump(from: client, to: connection)
      } else {
        connection.send(
          content: early,
          completion: .contentProcessed { error in
            guard !self.closed else { return }
            if error != nil {
              self.close()
            } else {
              self.pump(from: self.client, to: connection)
            }
          })
      }
    }

    /// Copies one way until either side ends; the next read waits for the
    /// write, so a slow side holds the fast one back.
    private func pump(from source: NWConnection, to sink: NWConnection) {
      source.receive(minimumIncompleteLength: 1, maximumLength: VpnLocalProxy.bufferSize) {
        data, _, isComplete, error in
        guard !self.closed else { return }
        let ended = isComplete || error != nil
        guard let data, !data.isEmpty else {
          if ended {
            self.close()
          } else {
            self.pump(from: source, to: sink)
          }
          return
        }
        sink.send(
          content: data,
          completion: .contentProcessed { sendError in
            guard !self.closed else { return }
            if sendError != nil || ended {
              self.close()
            } else {
              self.pump(from: source, to: sink)
            }
          })
      }
    }
  }
}
