import Foundation
import Network

/// A proxy that passed the check, with where its traffic comes out.
struct VpnProbeResult {
  let upstream: VpnUpstream
  let ip: String
  let country: String
  let ms: Int
}

extension VpnUpstream {
  /// This server as a proxy setting of the system's own network code.
  @available(iOS 17.0, macOS 14.0, *)
  func proxyConfiguration() -> ProxyConfiguration {
    let endpoint = NWEndpoint.hostPort(
      host: NWEndpoint.Host(host), port: NWEndpoint.Port(rawValue: port) ?? .any)
    var configuration =
      type == "socks5"
      ? ProxyConfiguration(socksv5Proxy: endpoint)
      : ProxyConfiguration(httpCONNECTProxy: endpoint, tlsOptions: nil)
    // Never around the proxy.
    configuration.allowFailover = false
    return configuration
  }
}

/// Checks one proxy the way the browser will use it: Google must open through
/// it with its real certificate (many public proxies swap in their own to
/// read the traffic; the system refuses those), then Cloudflare says where
/// the traffic exits.
final class VpnProbe {
  private let upstream: VpnUpstream
  private let queue: DispatchQueue
  private var session: URLSession?
  private var completion: ((VpnProbeResult?) -> Void)?
  private var deadline: DispatchWorkItem?

  /// `completion` runs once on `queue`, unless the check is cancelled first.
  static func run(
    _ upstream: VpnUpstream,
    timeout: TimeInterval,
    queue: DispatchQueue,
    completion: @escaping (VpnProbeResult?) -> Void
  ) -> VpnProbe {
    let probe = VpnProbe(upstream: upstream, queue: queue, completion: completion)
    probe.start(timeout: timeout)
    return probe
  }

  private init(
    upstream: VpnUpstream, queue: DispatchQueue, completion: @escaping (VpnProbeResult?) -> Void
  ) {
    self.upstream = upstream
    self.queue = queue
    self.completion = completion
  }

  private func start(timeout: TimeInterval) {
    guard #available(iOS 17.0, macOS 14.0, *) else {
      queue.async { self.finish(nil) }
      return
    }
    let configuration = URLSessionConfiguration.ephemeral
    configuration.proxyConfigurations = [upstream.proxyConfiguration()]
    configuration.timeoutIntervalForRequest = timeout
    configuration.timeoutIntervalForResource = timeout
    configuration.requestCachePolicy = .reloadIgnoringLocalCacheData
    configuration.urlCache = nil
    configuration.httpCookieStorage = nil
    configuration.httpShouldSetCookies = false
    configuration.waitsForConnectivity = false
    session = URLSession(configuration: configuration)

    // The request timeouts restart with every byte: a proxy that drips one
    // at a time is stopped by this.
    let item = DispatchWorkItem { [weak self] in self?.finish(nil) }
    deadline = item
    queue.asyncAfter(deadline: .now() + timeout, execute: item)

    get("https://www.google.com/generate_204") { status, _ in
      guard status == 204 else {
        self.finish(nil)
        return
      }
      let startedAt = DispatchTime.now().uptimeNanoseconds
      self.get("https://www.cloudflare.com/cdn-cgi/trace") { status, body in
        let ms = Int((DispatchTime.now().uptimeNanoseconds - startedAt) / 1_000_000)
        guard status == 200, let ip = VpnProbe.value("ip", in: body),
          let country = VpnProbe.value("loc", in: body), VpnProbe.isCountry(country)
        else {
          self.finish(nil)
          return
        }
        self.finish(VpnProbeResult(upstream: self.upstream, ip: ip, country: country, ms: ms))
      }
    }
  }

  func cancel() {
    guard completion != nil else { return }
    completion = nil
    end()
  }

  private func finish(_ result: VpnProbeResult?) {
    guard let done = completion else { return }
    completion = nil
    end()
    done(result)
  }

  private func end() {
    deadline?.cancel()
    deadline = nil
    session?.invalidateAndCancel()
    session = nil
  }

  private func get(_ address: String, then next: @escaping (Int, String) -> Void) {
    guard let session, let url = URL(string: address) else {
      finish(nil)
      return
    }
    var request = URLRequest(url: url)
    request.cachePolicy = .reloadIgnoringLocalCacheData
    let task = session.dataTask(with: request) { data, response, error in
      self.queue.async {
        guard self.completion != nil else { return }
        guard error == nil, let http = response as? HTTPURLResponse else {
          self.finish(nil)
          return
        }
        next(http.statusCode, String(decoding: (data ?? Data()).prefix(16 * 1024), as: UTF8.self))
      }
    }
    task.resume()
  }

  /// "ip=203.0.113.9" on a line of its own gives "203.0.113.9".
  static func value(_ name: String, in trace: String) -> String? {
    for line in trace.split(whereSeparator: { $0.isNewline }) where line.hasPrefix(name + "=") {
      let value = line.dropFirst(name.count + 1).trimmingCharacters(in: .whitespaces)
      return value.isEmpty ? nil : value
    }
    return nil
  }

  static func isCountry(_ code: String) -> Bool {
    code.count == 2 && code.allSatisfy { $0.isASCII && ($0.isUppercase || $0.isNumber) }
  }
}

/// Checks many public proxies at once; only a few in a hundred work.
final class VpnProxyFinder {
  static let concurrency = 40
  static let timeout: TimeInterval = 8

  private let queue = DispatchQueue(label: "online.connect.vpn.find")
  private var search: Search?

  /// Ends the current search; checks already under way are ignored.
  func cancel() {
    queue.async {
      self.search?.finish()
      self.search = nil
    }
  }

  /// `completion` gets how many passed, once `want` did or every candidate
  /// was checked. `country` keeps only servers that exit there, `avoid` skips
  /// servers that exit in that country. Callbacks run on the finder's queue.
  func find(
    candidates: [VpnUpstream],
    want: Int,
    country: String?,
    avoid: String?,
    onFound: @escaping (VpnProbeResult) -> Void,
    onProgress: @escaping (Int) -> Void,
    completion: @escaping (Int) -> Void
  ) {
    queue.async {
      // A new search replaces the one before it.
      self.search?.finish()
      let search = Search(
        queue: self.queue, candidates: candidates, want: want, country: country, avoid: avoid,
        onFound: onFound, onProgress: onProgress, completion: completion)
      self.search = search
      search.fill()
    }
  }

  private final class Search {
    private let queue: DispatchQueue
    private let candidates: [VpnUpstream]
    private let want: Int
    private let country: String?
    private let avoid: String?
    private let onFound: (VpnProbeResult) -> Void
    private let onProgress: (Int) -> Void
    private let completion: (Int) -> Void
    private var nextIndex = 0
    private var checked = 0
    private var found = 0
    private var nextToken = 0
    private var probes: [Int: VpnProbe] = [:]
    private var finished = false

    init(
      queue: DispatchQueue, candidates: [VpnUpstream], want: Int, country: String?, avoid: String?,
      onFound: @escaping (VpnProbeResult) -> Void, onProgress: @escaping (Int) -> Void,
      completion: @escaping (Int) -> Void
    ) {
      self.queue = queue
      self.candidates = candidates
      self.want = want
      self.country = country
      self.avoid = avoid
      self.onFound = onFound
      self.onProgress = onProgress
      self.completion = completion
    }

    func fill() {
      while !finished, found < want, probes.count < VpnProxyFinder.concurrency,
        nextIndex < candidates.count
      {
        let candidate = candidates[nextIndex]
        nextIndex += 1
        let token = nextToken
        nextToken += 1
        probes[token] = VpnProbe.run(candidate, timeout: VpnProxyFinder.timeout, queue: queue) {
          result in
          self.probes.removeValue(forKey: token)
          self.checkedOne(result)
        }
      }
      if probes.isEmpty { finish() }
    }

    private func checkedOne(_ result: VpnProbeResult?) {
      guard !finished else { return }
      checked += 1
      onProgress(checked)
      if let result, country == nil || result.country == country,
        avoid == nil || result.country != avoid
      {
        found += 1
        if found <= want { onFound(result) }
      }
      // Once enough are found, do not wait for the slow checks still running.
      if found >= want {
        finish()
      } else {
        fill()
      }
    }

    func finish() {
      guard !finished else { return }
      finished = true
      probes.values.forEach { $0.cancel() }
      probes.removeAll()
      completion(min(found, want))
    }
  }
}
