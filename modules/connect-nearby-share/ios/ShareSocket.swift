import Darwin
import Foundation

enum ShareError: Error, CustomStringConvertible {
  case io(String)

  var description: String {
    switch self {
    case .io(let text): return text
    }
  }
}

/// A value read and written from several threads, like Kotlin's @Volatile.
@propertyWrapper
final class Guarded<Value> {
  private var value: Value
  private let lock = NSLock()

  init(wrappedValue: Value) {
    value = wrappedValue
  }

  var wrappedValue: Value {
    get {
      lock.lock()
      defer { lock.unlock() }
      return value
    }
    set {
      lock.lock()
      value = newValue
      lock.unlock()
    }
  }
}

/**
 * A blocking TCP socket, used from background threads only. Plain BSD
 * sockets on purpose: the other phone is an IP address on the Wi-Fi, the
 * requests never leave it, and the Android side speaks the same raw HTTP/1.1.
 */
final class ShareSocket {
  let fd: Int32
  let remoteIp: String
  private let lock = NSLock()
  private var shut = false
  private var closed = false

  init(fd: Int32, remoteIp: String = "") {
    self.fd = fd
    self.remoteIp = remoteIp
    var on: Int32 = 1
    setsockopt(fd, SOL_SOCKET, SO_NOSIGPIPE, &on, socklen_t(MemoryLayout<Int32>.size))
    setsockopt(fd, IPPROTO_TCP, TCP_NODELAY, &on, socklen_t(MemoryLayout<Int32>.size))
    var buffer: Int32 = 512 * 1024
    setsockopt(fd, SOL_SOCKET, SO_SNDBUF, &buffer, socklen_t(MemoryLayout<Int32>.size))
    setsockopt(fd, SOL_SOCKET, SO_RCVBUF, &buffer, socklen_t(MemoryLayout<Int32>.size))
  }

  deinit {
    close()
  }

  static func connect(ip: String, port: Int, timeoutMs: Int, readTimeoutMs: Int) throws -> ShareSocket {
    var address = sockaddr_in()
    address.sin_len = UInt8(MemoryLayout<sockaddr_in>.size)
    address.sin_family = sa_family_t(AF_INET)
    address.sin_port = in_port_t(UInt16(clamping: port).bigEndian)
    guard inet_pton(AF_INET, ip, &address.sin_addr) == 1 else { throw ShareError.io("Bad address") }

    let fd = socket(AF_INET, SOCK_STREAM, IPPROTO_TCP)
    if fd < 0 { throw ShareError.io("No socket") }
    let connection = ShareSocket(fd: fd, remoteIp: ip)

    // Connect without blocking, so a phone that is not there costs only the timeout.
    let flags = fcntl(fd, F_GETFL, 0)
    _ = fcntl(fd, F_SETFL, flags | O_NONBLOCK)
    let result = withUnsafePointer(to: &address) { pointer in
      pointer.withMemoryRebound(to: sockaddr.self, capacity: 1) {
        Darwin.connect(fd, $0, socklen_t(MemoryLayout<sockaddr_in>.size))
      }
    }
    if result != 0 {
      if errno != EINPROGRESS {
        connection.close()
        throw ShareError.io("Cannot connect")
      }
      var waiting = pollfd(fd: fd, events: Int16(POLLOUT), revents: 0)
      let ready = poll(&waiting, 1, Int32(max(1, timeoutMs)))
      if ready <= 0 {
        connection.close()
        throw ShareError.io("Timed out")
      }
      var failure: Int32 = 0
      var length = socklen_t(MemoryLayout<Int32>.size)
      getsockopt(fd, SOL_SOCKET, SO_ERROR, &failure, &length)
      if failure != 0 {
        connection.close()
        throw ShareError.io("Cannot connect")
      }
    }
    _ = fcntl(fd, F_SETFL, flags & ~O_NONBLOCK)
    connection.setTimeouts(readMs: readTimeoutMs, writeMs: max(readTimeoutMs, 30_000))
    return connection
  }

  func setTimeouts(readMs: Int, writeMs: Int) {
    var read = timeval(tv_sec: readMs / 1000, tv_usec: Int32((readMs % 1000) * 1000))
    setsockopt(fd, SOL_SOCKET, SO_RCVTIMEO, &read, socklen_t(MemoryLayout<timeval>.size))
    var write = timeval(tv_sec: writeMs / 1000, tv_usec: Int32((writeMs % 1000) * 1000))
    setsockopt(fd, SOL_SOCKET, SO_SNDTIMEO, &write, socklen_t(MemoryLayout<timeval>.size))
  }

  /// Bytes read, 0 when the other side closed.
  func read(_ buffer: UnsafeMutableRawPointer, _ count: Int) throws -> Int {
    while true {
      let n = recv(fd, buffer, count, 0)
      if n >= 0 { return n }
      if errno == EINTR { continue }
      throw ShareError.io(errno == EAGAIN ? "Timed out" : "Read failed")
    }
  }

  func write(_ buffer: UnsafeRawPointer, _ count: Int) throws {
    var sent = 0
    while sent < count {
      let n = send(fd, buffer + sent, count - sent, 0)
      if n < 0 {
        if errno == EINTR { continue }
        throw ShareError.io("Write failed")
      }
      sent += n
    }
  }

  func write(_ data: Data) throws {
    if data.isEmpty { return }
    try data.withUnsafeBytes { raw in
      guard let base = raw.baseAddress else { return }
      try write(base, raw.count)
    }
  }

  /// Wakes a thread blocked on this socket; the owner still closes it.
  func shutdownBoth() {
    lock.lock()
    defer { lock.unlock() }
    if shut || closed { return }
    shut = true
    shutdown(fd, SHUT_RDWR)
  }

  func close() {
    lock.lock()
    defer { lock.unlock() }
    if closed { return }
    closed = true
    if !shut { shutdown(fd, SHUT_RDWR) }
    Darwin.close(fd)
  }
}

/// Buffered reading on a ShareSocket: the head byte by byte, the body in blocks.
final class SocketReader {
  let socket: ShareSocket
  private var buffer = [UInt8](repeating: 0, count: 64 * 1024)
  private var start = 0
  private var end = 0

  init(_ socket: ShareSocket) {
    self.socket = socket
  }

  /// The next byte, or -1 at the end of the stream.
  func readByte() throws -> Int {
    if start >= end {
      let n = try buffer.withUnsafeMutableBytes { raw in
        try socket.read(raw.baseAddress!, raw.count)
      }
      if n <= 0 { return -1 }
      start = 0
      end = n
    }
    let byte = buffer[start]
    start += 1
    return Int(byte)
  }

  /// Up to max bytes; 0 at the end of the stream.
  func read(into target: UnsafeMutableRawPointer, max: Int) throws -> Int {
    if max <= 0 { return 0 }
    if start < end {
      let n = min(max, end - start)
      buffer.withUnsafeBytes { raw in
        _ = memcpy(target, raw.baseAddress! + start, n)
      }
      start += n
      return n
    }
    return try socket.read(target, max)
  }
}

enum Json {
  static func string(_ value: [String: Any]) -> String {
    encode(value)
  }

  static func string(_ value: [[String: Any]]) -> String {
    encode(value)
  }

  private static func encode(_ value: Any) -> String {
    guard JSONSerialization.isValidJSONObject(value),
      let data = try? JSONSerialization.data(withJSONObject: value, options: [])
    else { return "{}" }
    return String(data: data, encoding: .utf8) ?? "{}"
  }

  static func parse(_ text: String) -> [String: Any]? {
    guard let data = text.data(using: .utf8) else { return nil }
    return (try? JSONSerialization.jsonObject(with: data, options: [])) as? [String: Any]
  }

  static func str(_ map: [String: Any]?, _ key: String, _ fallback: String = "") -> String {
    guard let value = map?[key] else { return fallback }
    if let text = value as? String { return text }
    if value is NSNull { return fallback }
    return "\(value)"
  }

  static func int64(_ map: [String: Any]?, _ key: String, _ fallback: Int64 = 0) -> Int64 {
    guard let value = map?[key] else { return fallback }
    if let number = value as? NSNumber { return number.int64Value }
    if let text = value as? String, let number = Int64(text) { return number }
    return fallback
  }

  static func int(_ map: [String: Any]?, _ key: String, _ fallback: Int = 0) -> Int {
    Int(int64(map, key, Int64(fallback)))
  }

  static func bool(_ map: [String: Any]?, _ key: String) -> Bool {
    guard let value = map?[key] else { return false }
    if let flag = value as? Bool { return flag }
    if let number = value as? NSNumber { return number.boolValue }
    return false
  }
}
