import Darwin
import Foundation

/// One Ludo connection on the local network: lines in, lines out.
final class LudoLanConn {
  enum Room {
    case ok, closed, full
  }

  let id: String
  let socket: ShareSocket
  let accepted: Bool
  /// Lines go out one after the other here, and at the very end the reader closes the socket here.
  let queue: DispatchQueue
  /// Held while one of this connection's events goes out, so none follows its close.
  let gate = NSLock()
  private let lock = NSLock()
  private var ended = false
  private var closing = false
  /// Bytes given to send() that are not written yet.
  private var waiting = 0

  init(id: String, socket: ShareSocket, accepted: Bool) {
    self.id = id
    self.socket = socket
    self.accepted = accepted
    queue = DispatchQueue(label: "connect.ludo.lan.write", qos: .userInitiated)
  }

  var isEnded: Bool {
    lock.lock()
    defer { lock.unlock() }
    return ended
  }

  /// True the first time only.
  func end() -> Bool {
    lock.lock()
    defer { lock.unlock() }
    if ended { return false }
    ended = true
    return true
  }

  func reserve(_ bytes: Int) -> Room {
    lock.lock()
    defer { lock.unlock() }
    if ended || closing { return .closed }
    if waiting + bytes > LudoLanHub.maxWaiting { return .full }
    waiting += bytes
    return .ok
  }

  func release(_ bytes: Int) {
    lock.lock()
    waiting -= bytes
    lock.unlock()
  }

  /// No more lines are taken; true when some are still waiting to go out.
  func startClosing() -> Bool {
    lock.lock()
    defer { lock.unlock() }
    closing = true
    return waiting > 0
  }
}

/**
 * Ludo between phones on the same Wi-Fi or hotspot, with no internet: a small
 * TCP server and client that pass lines of text (UTF-8, one message per line,
 * ending in "\n"), like LudoLanHub.kt on Android, so iPhones and Android
 * phones play together. What the lines mean is JavaScript's business
 * (src/lib/ludo/lan).
 *
 * Events, each with a "type":
 *   open  {conn, ip}    the server accepted a connection
 *   line  {conn, text}  one received line, without its line end
 *   close {conn}        once per connection, whatever ended it
 * A connection's events keep that order: open, its lines, then close.
 */
final class LudoLanHub {
  static let maxWaiting = 4 * 1024 * 1024
  private static let maxLine = 512 * 1024
  private static let maxReply = 16 * 1024
  /// Players, plus the phones that are only looking for a game.
  private static let maxAccepted = 64
  private static let portTries = 10
  private static let scanSockets = 48
  private static let closeWaitSeconds = 1.0
  private static let writeTimeoutMs = 20_000

  /// Where events go (ConnectLudoLanModule).
  @Guarded var sink: (([String: Any]) -> Void)? = nil

  private let lock = NSLock()
  private var conns: [String: LudoLanConn] = [:]
  private var listenFd: Int32 = -1
  private var boundPort = 0
  private var wanted = false
  private var generation = 0
  private var dead = false
  private let probes = DispatchSemaphore(value: LudoLanHub.scanSockets)

  /// What the threads of one scan share.
  private final class ScanState {
    let lock = NSLock()
    var next = 0
    var found: [[String: Any]] = []
  }

  // ---------------------------------------------------------------- server

  /// The port now listening: the wanted one, or one of the next nine when it is taken.
  func listen(port: Int) throws -> Int {
    lock.lock()
    defer { lock.unlock() }
    if dead { throw ShareError.io("Closed") }
    // Also while iOS has taken the socket back for a moment: the accept loop opens that port again.
    if wanted { return boundPort }
    let first = min(65535, max(0, port))
    var fd: Int32 = -1
    var candidate = first
    while fd < 0 && candidate < first + Self.portTries && candidate <= 65535 {
      fd = Self.openListener(port: candidate) ?? -1
      candidate += 1
    }
    if fd < 0 { throw ShareError.io("No free port") }
    listenFd = fd
    boundPort = Self.localPort(fd)
    wanted = true
    generation += 1
    let gen = generation
    let thread = Thread { [weak self] in self?.acceptLoop(gen) }
    thread.name = "ludo-lan-accept"
    thread.start()
    // The "find devices on your local network" question, before the first player tries to join.
    DispatchQueue.global(qos: .utility).async { NetworkInfo.askForLocalNetwork() }
    return boundPort
  }

  /// Stops the server and closes the connections it accepted (not the ones made with connect).
  func stopListening() {
    lock.lock()
    wanted = false
    generation += 1
    if listenFd >= 0 {
      Darwin.close(listenFd)
      listenFd = -1
    }
    let accepted = conns.values.filter { $0.accepted }
    lock.unlock()
    for conn in accepted { closeSoon(conn) }
  }

  private static func openListener(port: Int) -> Int32? {
    let fd = Darwin.socket(AF_INET, SOCK_STREAM, IPPROTO_TCP)
    if fd < 0 { return nil }
    var on: Int32 = 1
    Darwin.setsockopt(fd, SOL_SOCKET, SO_REUSEADDR, &on, socklen_t(MemoryLayout<Int32>.size))
    Darwin.setsockopt(fd, SOL_SOCKET, SO_NOSIGPIPE, &on, socklen_t(MemoryLayout<Int32>.size))
    var address = sockaddr_in()
    address.sin_len = UInt8(MemoryLayout<sockaddr_in>.size)
    address.sin_family = sa_family_t(AF_INET)
    address.sin_port = in_port_t(UInt16(clamping: port).bigEndian)
    address.sin_addr = in_addr(s_addr: 0) // every interface: Wi-Fi and this phone's own hotspot
    let bound = withUnsafePointer(to: &address) { pointer in
      pointer.withMemoryRebound(to: sockaddr.self, capacity: 1) {
        Darwin.bind(fd, $0, socklen_t(MemoryLayout<sockaddr_in>.size))
      }
    }
    if bound != 0 || Darwin.listen(fd, 32) != 0 {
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
        Darwin.getsockname(fd, $0, &length)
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
      let ready = Darwin.poll(&waiting, 1, 1000)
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
      // stopListening() may have closed the socket while this thread waited.
      guard current(gen) == fd else { continue }
      var address = sockaddr_in()
      var length = socklen_t(MemoryLayout<sockaddr_in>.size)
      let client = withUnsafeMutablePointer(to: &address) { pointer in
        pointer.withMemoryRebound(to: sockaddr.self, capacity: 1) {
          Darwin.accept(fd, $0, &length)
        }
      }
      if client < 0 {
        if errno == EINTR || errno == EAGAIN || errno == ECONNABORTED { continue }
        Thread.sleep(forTimeInterval: 0.5)
        reopen(gen)
        continue
      }
      var inet = address.sin_addr
      var name = [CChar](repeating: 0, count: Int(INET_ADDRSTRLEN))
      let ip = Darwin.inet_ntop(AF_INET, &inet, &name, socklen_t(INET_ADDRSTRLEN)) != nil ? String(cString: name) : ""
      let conn = LudoLanConn(id: Transfers.token(10), socket: ShareSocket(fd: client, remoteIp: ip), accepted: true)
      Self.tune(conn.socket)
      conn.gate.lock()
      let added = add(conn, gen: gen)
      if added { tell(["type": "open", "conn": conn.id, "ip": ip]) }
      conn.gate.unlock()
      if added {
        startReader(conn)
      } else {
        _ = conn.end()
        conn.socket.close()
      }
    }
  }

  // ----------------------------------------------------------- connections

  /// Blocks until connected, or throws when the phone is not there in time.
  /// opened gets the connection id before any of its lines go out.
  func connect(ip: String, port: Int, timeoutMs: Int, opened: (String) -> Void) throws {
    if isDead { throw ShareError.io("Closed") }
    if port < 1 || port > 65535 { throw ShareError.io("Bad address") }
    let socket = try ShareSocket.connect(ip: ip, port: port, timeoutMs: min(30_000, max(100, timeoutMs)), readTimeoutMs: 0)
    Self.tune(socket)
    let conn = LudoLanConn(id: Transfers.token(10), socket: socket, accepted: false)
    if !add(conn, gen: nil) {
      _ = conn.end()
      socket.close()
      throw ShareError.io("Closed")
    }
    opened(conn.id)
    startReader(conn)
  }

  /// Queues one line; done(true) once it is written. Never blocks the caller.
  /// A failed write closes the connection.
  func send(_ id: String, _ text: String, done: @escaping (Bool) -> Void) {
    guard let conn = find(id) else {
      done(false)
      return
    }
    var data = Data(text.utf8)
    data.append(0x0a)
    let line = data
    let count = line.count
    switch conn.reserve(count) {
    case .closed:
      done(false)
      return
    case .full:
      // The other phone stopped reading a long time ago.
      drop(conn)
      done(false)
      return
    case .ok:
      break
    }
    conn.queue.async {
      var ok = false
      if !conn.isEnded {
        do {
          try conn.socket.write(line)
          ok = true
        } catch {
          ok = false
        }
      }
      conn.release(count)
      if !ok { self.drop(conn) }
      done(ok)
    }
  }

  func close(_ id: String) {
    if let conn = find(id) { closeSoon(conn) }
  }

  /// The app is going away: everything closes at once.
  func shutdown() {
    lock.lock()
    dead = true
    wanted = false
    generation += 1
    if listenFd >= 0 {
      Darwin.close(listenFd)
      listenFd = -1
    }
    let all = Array(conns.values)
    lock.unlock()
    for conn in all { drop(conn) }
  }

  private var isDead: Bool {
    lock.lock()
    defer { lock.unlock() }
    return dead
  }

  private func find(_ id: String) -> LudoLanConn? {
    lock.lock()
    defer { lock.unlock() }
    return conns[id]
  }

  /// Accepted connections count only while their server is still the one listening.
  private func add(_ conn: LudoLanConn, gen: Int?) -> Bool {
    lock.lock()
    defer { lock.unlock() }
    if dead || conns[conn.id] != nil { return false }
    if let gen {
      if !wanted || generation != gen { return false }
      let accepted = conns.values.filter { $0.accepted }
      if accepted.count >= Self.maxAccepted { return false }
    }
    conns[conn.id] = conn
    return true
  }

  private static func tune(_ socket: ShareSocket) {
    var on: Int32 = 1
    Darwin.setsockopt(socket.fd, SOL_SOCKET, SO_KEEPALIVE, &on, socklen_t(MemoryLayout<Int32>.size))
    // No read timeout: JavaScript sends its own heartbeats and closes what went quiet.
    socket.setTimeouts(readMs: 0, writeMs: writeTimeoutMs)
  }

  private func startReader(_ conn: LudoLanConn) {
    let thread = Thread { self.readLoop(conn) }
    thread.name = "ludo-lan-read"
    thread.start()
  }

  private func readLoop(_ conn: LudoLanConn) {
    let size = 16 * 1024
    let buffer = UnsafeMutableRawPointer.allocate(byteCount: size, alignment: 8)
    defer { buffer.deallocate() }
    var line = [UInt8]()
    var reading = true
    while reading && !conn.isEnded {
      var n = 0
      do {
        n = try conn.socket.read(buffer, size)
      } catch {
        n = 0
      }
      if n <= 0 { break }
      let bytes = UnsafeRawBufferPointer(start: UnsafeRawPointer(buffer), count: n)
      var from = 0
      var index = 0
      while index < n {
        if bytes[index] == 0x0a {
          line.append(contentsOf: bytes[from..<index])
          from = index + 1
          if line.count > Self.maxLine {
            reading = false
            break
          }
          let received = Self.text(line)
          line.removeAll(keepingCapacity: true)
          conn.gate.lock()
          if !conn.isEnded { tell(["type": "line", "conn": conn.id, "text": received]) }
          conn.gate.unlock()
        }
        index += 1
      }
      if reading && from < n { line.append(contentsOf: bytes[from..<n]) }
      if line.count > Self.maxLine { reading = false }
    }
    drop(conn)
    // After the last write: no line may go to a descriptor that is someone else's by then.
    conn.queue.async { conn.socket.close() }
  }

  /// close() and stopListening(): what was already given to send() still goes
  /// out first ("bye", then close), but never for longer than a second.
  private func closeSoon(_ conn: LudoLanConn) {
    if !conn.startClosing() {
      drop(conn)
      return
    }
    conn.queue.async { self.drop(conn) }
    DispatchQueue.global(qos: .utility).asyncAfter(deadline: .now() + Self.closeWaitSeconds) { self.drop(conn) }
  }

  /// The one place a connection ends; says "close" exactly once.
  private func drop(_ conn: LudoLanConn) {
    if !conn.end() { return }
    lock.lock()
    if conns[conn.id] === conn { conns.removeValue(forKey: conn.id) }
    lock.unlock()
    // Wakes the reader and a write that is stuck; the reader closes the socket.
    conn.socket.shutdownBoth()
    conn.gate.lock()
    tell(["type": "close", "conn": conn.id])
    conn.gate.unlock()
  }

  private func tell(_ event: [String: Any]) {
    // A reader thread lives as long as its connection: free what each event made right away.
    autoreleasepool {
      if let sink = self.sink { sink(event) }
    }
  }

  // ------------------------------------------------------------------ scan

  /// Says hello to every address and collects the one-line answers as a JSON
  /// list of {ip, reply}. Blocks until all are done. These sockets are not
  /// connections: no events, and they are closed right away.
  func scan(ips: [String], port: Int, hello: String, timeoutMs: Int) -> String {
    var seen = Set<String>()
    let unique = ips.filter { Self.isIpv4($0) && seen.insert($0).inserted }
    if isDead || unique.isEmpty || port < 1 || port > 65535 { return "[]" }
    let timeout = min(10_000, max(100, timeoutMs))
    var data = Data(hello.utf8)
    data.append(0x0a)
    let request = data
    let state = ScanState()
    let finished = DispatchGroup()
    let probes = self.probes
    let workers = min(Self.scanSockets, unique.count)
    for _ in 0..<workers {
      finished.enter()
      let thread = Thread {
        while true {
          state.lock.lock()
          let index = state.next
          state.next += 1
          state.lock.unlock()
          if index >= unique.count { break }
          let ip = unique[index]
          probes.wait() // 48 sockets at most, also with two scans at once
          let reply = LudoLanHub.ask(ip: ip, port: port, request: request, timeoutMs: timeout)
          probes.signal()
          if let reply {
            state.lock.lock()
            state.found.append(["ip": ip, "reply": reply])
            state.lock.unlock()
          }
        }
        finished.leave()
      }
      thread.name = "ludo-lan-scan"
      thread.start()
    }
    // Connecting and reading each take the timeout at most.
    let rounds = (unique.count + workers - 1) / workers
    _ = finished.wait(timeout: .now() + .milliseconds(rounds * (2 * timeout + 200) + 1000))
    state.lock.lock()
    let found = state.found
    state.lock.unlock()
    return found.isEmpty ? "[]" : Json.string(found)
  }

  /// The first line the other side sends after our hello, when all of it comes within the timeout.
  private static func ask(ip: String, port: Int, request: Data, timeoutMs: Int) -> String? {
    guard let socket = try? ShareSocket.connect(ip: ip, port: port, timeoutMs: timeoutMs, readTimeoutMs: timeoutMs) else {
      return nil
    }
    defer { socket.close() }
    do {
      socket.setTimeouts(readMs: timeoutMs, writeMs: timeoutMs)
      try socket.write(request)
      let deadline = Date().addingTimeInterval(Double(timeoutMs) / 1000)
      var line = [UInt8]()
      var chunk = [UInt8](repeating: 0, count: 2048)
      while true {
        let left = Int(deadline.timeIntervalSinceNow * 1000)
        if left <= 0 { return nil }
        socket.setTimeouts(readMs: left, writeMs: timeoutMs)
        let n = try chunk.withUnsafeMutableBytes { raw in
          try socket.read(raw.baseAddress!, raw.count)
        }
        if n <= 0 { return nil }
        let end = chunk[0..<n].firstIndex(of: 0x0a)
        line.append(contentsOf: chunk[0..<(end ?? n)])
        if line.count > maxReply { return nil }
        if end != nil { return text(line) }
      }
    } catch {
      return nil
    }
  }

  /// Addresses are numbers only, like 192.168.1.20.
  private static func isIpv4(_ ip: String) -> Bool {
    let parts = ip.split(separator: ".", omittingEmptySubsequences: false)
    if parts.count != 4 { return false }
    for part in parts {
      guard part.count >= 1, part.count <= 3, let number = Int(part), number >= 0, number <= 255 else { return false }
    }
    return true
  }

  /// The line as text, without the "\r" of a "\r\n" ending.
  private static func text(_ bytes: [UInt8]) -> String {
    if bytes.last == 0x0d { return String(decoding: bytes.dropLast(), as: UTF8.self) }
    return String(decoding: bytes, as: UTF8.self)
  }
}
