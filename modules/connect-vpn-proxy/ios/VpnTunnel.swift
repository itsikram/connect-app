import Foundation
import Network

/// One proxy server, written as "http://host:port" or "socks5://host:port".
struct VpnUpstream: Hashable {
  let type: String
  let host: String
  let port: UInt16

  var key: String { "\(type)://\(host):\(port)" }

  static func parse(_ key: String) -> VpnUpstream? {
    let text = key.trimmingCharacters(in: .whitespacesAndNewlines)
    let type: String
    if text.hasPrefix("http://") {
      type = "http"
    } else if text.hasPrefix("socks5://") {
      type = "socks5"
    } else {
      return nil
    }
    let rest = text.dropFirst(type.count + 3)
    guard let colon = rest.lastIndex(of: ":") else { return nil }
    let host = String(rest[rest.startIndex..<colon])
    let portText = rest[rest.index(after: colon)...]
    let allowed = CharacterSet(charactersIn: "ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789.-")
    guard !host.isEmpty, host.unicodeScalars.allSatisfy({ allowed.contains($0) }) else { return nil }
    guard !portText.isEmpty, portText.count <= 5, portText.allSatisfy({ $0.isASCII && $0.isNumber }),
      let port = UInt16(portText), port > 0
    else { return nil }
    return VpnUpstream(type: type, host: host, port: port)
  }

  static func parse(all keys: [String]) -> [VpnUpstream] {
    keys.compactMap { parse($0) }
  }
}

/// A connection that reached its target through a public proxy, with any
/// bytes that arrived together with the proxy's answer.
struct VpnTunnelLink {
  let connection: NWConnection
  let leftover: Data
}

/// Asks a public proxy for a connection to a target. The target's name goes
/// to the proxy as text, so it is never looked up from this device.
///
/// Everything happens on `queue`; `completion` is called once, unless the
/// tunnel is cancelled first.
final class VpnTunnel {
  private static let maxReplyHead = 8 * 1024

  private let upstream: VpnUpstream
  private let host: String
  private let port: UInt16
  private let replyTimeout: TimeInterval
  private let queue: DispatchQueue
  private let connection: NWConnection
  private var completion: ((VpnTunnelLink?) -> Void)?
  private var timer: DispatchWorkItem?
  private var head = Data()

  @discardableResult
  static func open(
    upstream: VpnUpstream,
    host: String,
    port: UInt16,
    connectTimeout: TimeInterval,
    replyTimeout: TimeInterval,
    queue: DispatchQueue,
    completion: @escaping (VpnTunnelLink?) -> Void
  ) -> VpnTunnel {
    let tunnel = VpnTunnel(
      upstream: upstream, host: host, port: port,
      replyTimeout: replyTimeout, queue: queue, completion: completion)
    tunnel.start(connectTimeout: connectTimeout)
    return tunnel
  }

  private init(
    upstream: VpnUpstream,
    host: String,
    port: UInt16,
    replyTimeout: TimeInterval,
    queue: DispatchQueue,
    completion: @escaping (VpnTunnelLink?) -> Void
  ) {
    self.upstream = upstream
    self.host = host
    self.port = port
    self.replyTimeout = replyTimeout
    self.queue = queue
    self.completion = completion

    let tcp = NWProtocolTCP.Options()
    tcp.noDelay = true
    // A proxy that went away is noticed while a page sits open.
    tcp.enableKeepalive = true
    tcp.keepaliveIdle = 30
    tcp.keepaliveInterval = 10
    tcp.keepaliveCount = 4
    let parameters = NWParameters(tls: nil, tcp: tcp)
    // Straight to the proxy, whatever proxy the phone itself is set to use.
    parameters.preferNoProxies = true
    connection = NWConnection(
      host: NWEndpoint.Host(upstream.host),
      port: NWEndpoint.Port(rawValue: upstream.port) ?? .any,
      using: parameters)
  }

  private func start(connectTimeout: TimeInterval) {
    arm(connectTimeout)
    // Holds this tunnel until it ends (finish and cancel remove the handler).
    connection.stateUpdateHandler = { state in
      guard self.completion != nil else { return }
      switch state {
      case .ready:
        self.arm(self.replyTimeout)
        if self.upstream.type == "socks5" {
          self.socks5()
        } else {
          self.httpConnect()
        }
      case .waiting, .failed, .cancelled:
        // "waiting" is a refused or unreachable proxy: do not wait for it.
        self.finish(nil)
      default:
        break
      }
    }
    connection.start(queue: queue)
  }

  /// Gives up without calling `completion`.
  func cancel() {
    guard completion != nil else { return }
    completion = nil
    timer?.cancel()
    timer = nil
    connection.stateUpdateHandler = nil
    connection.cancel()
  }

  private func arm(_ seconds: TimeInterval) {
    timer?.cancel()
    let item = DispatchWorkItem { [weak self] in self?.finish(nil) }
    timer = item
    queue.asyncAfter(deadline: .now() + seconds, execute: item)
  }

  private func finish(_ link: VpnTunnelLink?) {
    guard let done = completion else { return }
    completion = nil
    timer?.cancel()
    timer = nil
    connection.stateUpdateHandler = nil
    if link == nil { connection.cancel() }
    done(link)
  }

  private func send(_ data: Data, then next: @escaping () -> Void) {
    connection.send(
      content: data,
      completion: .contentProcessed { [weak self] error in
        guard let self, self.completion != nil else { return }
        if error != nil {
          self.finish(nil)
        } else {
          next()
        }
      })
  }

  private func read(_ count: Int, then next: @escaping (Data) -> Void) {
    connection.receive(minimumIncompleteLength: count, maximumLength: count) {
      [weak self] data, _, _, error in
      guard let self, self.completion != nil else { return }
      guard let data, data.count == count, error == nil else {
        self.finish(nil)
        return
      }
      next(data)
    }
  }

  // MARK: HTTP CONNECT

  private func httpConnect() {
    let target = host.contains(":") ? "[\(host)]:\(port)" : "\(host):\(port)"
    let request = "CONNECT \(target) HTTP/1.1\r\nHost: \(target)\r\n\r\n"
    send(Data(request.utf8)) { [weak self] in self?.readHead() }
  }

  private func readHead() {
    connection.receive(minimumIncompleteLength: 1, maximumLength: 4096) {
      [weak self] data, _, _, error in
      guard let self, self.completion != nil else { return }
      guard let data, !data.isEmpty, error == nil else {
        self.finish(nil)
        return
      }
      self.head.append(data)
      guard let end = self.head.range(of: Data("\r\n\r\n".utf8)) else {
        if self.head.count > VpnTunnel.maxReplyHead {
          self.finish(nil)
        } else {
          self.readHead()
        }
        return
      }
      guard VpnTunnel.accepted([UInt8](self.head.prefix(13))) else {
        self.finish(nil)
        return
      }
      let leftover = Data(self.head[end.upperBound...])
      self.finish(VpnTunnelLink(connection: self.connection, leftover: leftover))
    }
  }

  /// "HTTP/1.1 200 Connection established", from the reply's first 13 bytes.
  static func accepted(_ start: [UInt8]) -> Bool {
    guard start.count >= 12 else { return false }
    let status = Array(start[0..<12])
    guard status == Array("HTTP/1.1 200".utf8) || status == Array("HTTP/1.0 200".utf8) else {
      return false
    }
    // Not "2000" or the like.
    return start.count == 12 || start[12] == 0x20 || start[12] == 0x0d
  }

  // MARK: SOCKS5

  private func socks5() {
    let name = Array(host.utf8)
    guard name.count <= 255 else {
      finish(nil)
      return
    }
    send(Data([5, 1, 0])) { [weak self] in
      self?.read(2) { greeting in
        guard let self else { return }
        // Anything but "no login needed" cannot be used.
        guard greeting[greeting.startIndex] == 5, greeting[greeting.startIndex + 1] == 0 else {
          self.finish(nil)
          return
        }
        var request = Data([5, 1, 0, 3, UInt8(name.count)])
        request.append(contentsOf: name)
        request.append(UInt8(self.port >> 8))
        request.append(UInt8(self.port & 0xff))
        self.send(request) { [weak self] in self?.readSocksReply() }
      }
    }
  }

  private func readSocksReply() {
    read(4) { [weak self] reply in
      guard let self else { return }
      guard reply[reply.startIndex + 1] == 0 else {
        self.finish(nil)
        return
      }
      let done: (Data) -> Void = { [weak self] _ in
        guard let self else { return }
        self.finish(VpnTunnelLink(connection: self.connection, leftover: Data()))
      }
      switch reply[reply.startIndex + 3] {
      case 1: self.read(4 + 2, then: done)
      case 4: self.read(16 + 2, then: done)
      case 3:
        self.read(1) { [weak self] length in
          self?.read(Int(length[length.startIndex]) + 2, then: done)
        }
      default: self.finish(nil)
      }
    }
  }
}
