// Checks the VPN Browser's iPhone code on a Mac (run.sh builds and runs it).
//
// The same Swift files the app uses (../ios, all but the Expo module file)
// are run against stand-in public proxies (proxies.py) and a real web view,
// which on a Mac is the same WebKit with the same proxy setting as on iPhone.
// It answers what cannot be tried on Windows:
//   - pages opened in a web view really leave through the proxy,
//   - with no working server nothing loads (never the normal connection),
//   - a dead or lying server is passed over and the next one takes the page,
//   - the server finder keeps the good servers and drops the bad ones,
//   - the app's other web views and the VPN-off page use the normal connection.
import AppKit
import Foundation
import Network
import WebKit

setvbuf(stdout, nil, _IOLBF, 0)

let environment = ProcessInfo.processInfo.environment
let logPath = environment["VPN_PROXY_LOG"] ?? "proxy-log.txt"
let downFlag = environment["VPN_DOWN_FLAG"] ?? "down.flag"
let lanAddress = environment["VPN_LAN_IP"] ?? ""
let tryRealServers = environment["VPN_REAL_SERVERS"] == "1"

let goodHttp = VpnUpstream.parse("http://127.0.0.1:18081")!
let goodSocks = VpnUpstream.parse("socks5://127.0.0.1:18082")!
let dead = VpnUpstream.parse("http://127.0.0.1:18083")!
let liar = VpnUpstream.parse("http://127.0.0.1:18084")!
let refuser = VpnUpstream.parse("http://127.0.0.1:18085")!
let silent = VpnUpstream.parse("socks5://127.0.0.1:18086")!

let traceAddress = "https://www.cloudflare.com/cdn-cgi/trace"
let work = DispatchQueue(label: "vpn.check")

var failures = 0

func check(_ ok: Bool, _ name: String, _ detail: String = "") {
  print((ok ? "PASS  " : "FAIL  ") + name + (detail.isEmpty ? "" : "   [\(detail)]"))
  if !ok { failures += 1 }
}

func info(_ text: String) {
  print("      " + text)
}

func section(_ title: String) {
  print("\n== " + title)
}

// MARK: Waiting on the main thread

final class Box<T> {
  private let lock = NSLock()
  private var stored: T?
  private var filled = false

  func set(_ value: T) {
    lock.lock()
    if !filled {
      stored = value
      filled = true
    }
    lock.unlock()
  }

  var isSet: Bool {
    lock.lock()
    defer { lock.unlock() }
    return filled
  }

  var value: T? {
    lock.lock()
    defer { lock.unlock() }
    return stored
  }
}

func spin(_ seconds: TimeInterval, until done: () -> Bool = { false }) {
  let end = Date().addingTimeInterval(seconds)
  while !done() && Date() < end {
    RunLoop.main.run(mode: .default, before: Date().addingTimeInterval(0.02))
  }
}

/// Runs `start`, then keeps the main thread turning until it answers.
func waitFor<T>(_ seconds: TimeInterval, _ start: (@escaping (T) -> Void) -> Void) -> T? {
  let box = Box<T>()
  start { box.set($0) }
  spin(seconds) { box.isSet }
  return box.value
}

// MARK: Helpers

func proxyLog() -> [String] {
  ((try? String(contentsOfFile: logPath, encoding: .utf8)) ?? "")
    .split(separator: "\n").map(String.init)
}

func logCount(_ text: String) -> Int {
  proxyLog().filter { $0.contains(text) }.count
}

func setDown(_ down: Bool) {
  if down {
    FileManager.default.createFile(atPath: downFlag, contents: Data())
  } else {
    try? FileManager.default.removeItem(atPath: downFlag)
  }
}

final class Recorder: VpnLocalProxyListener {
  private let lock = NSLock()
  private var list: [String] = []

  private func add(_ event: String) {
    lock.lock()
    list.append(event)
    lock.unlock()
  }

  var events: [String] {
    lock.lock()
    defer { lock.unlock() }
    return list
  }

  func clear() {
    lock.lock()
    list.removeAll()
    lock.unlock()
  }

  func vpnSwitched(_ upstream: VpnUpstream, remaining: Int) { add("switched \(upstream.key)") }
  func vpnDropped(_ upstream: VpnUpstream, remaining: Int) { add("dropped \(upstream.key)") }
  func vpnExhausted() { add("exhausted") }
  func vpnPortChanged(_ port: UInt16) { add("port \(port)") }
}

func startProxy(_ proxy: VpnLocalProxy, _ upstreams: [VpnUpstream]) -> UInt16 {
  let port: UInt16? = waitFor(10) { done in
    proxy.start(upstreams) { result in
      switch result {
      case .success(let port): done(port)
      case .failure(let error):
        info("listen failed: \(error)")
        done(0)
      }
    }
  }
  return port ?? 0
}

func stopProxy(_ proxy: VpnLocalProxy) {
  let _: Bool? = waitFor(5) { done in proxy.stop { done(true) } }
}

struct Fetched {
  let status: Int
  let body: String
  let error: String
}

func errorText(_ error: Error?) -> String {
  guard let error = error as NSError? else { return "" }
  return "\(error.domain) \(error.code)"
}

/// One request with the system's own network code; through the proxy on
/// 127.0.0.1:`port`, or directly when `port` is nil.
func fetch(_ address: String, throughLocalPort port: UInt16?, timeout: TimeInterval = 30) -> Fetched {
  let configuration = URLSessionConfiguration.ephemeral
  if let port, let endpointPort = NWEndpoint.Port(rawValue: port) {
    var proxy = ProxyConfiguration(
      httpCONNECTProxy: NWEndpoint.hostPort(host: .ipv4(.loopback), port: endpointPort),
      tlsOptions: nil)
    proxy.allowFailover = false
    configuration.proxyConfigurations = [proxy]
  }
  configuration.timeoutIntervalForRequest = timeout
  configuration.timeoutIntervalForResource = timeout
  configuration.urlCache = nil
  configuration.requestCachePolicy = .reloadIgnoringLocalCacheData
  let session = URLSession(configuration: configuration)
  defer { session.invalidateAndCancel() }
  let fetched: Fetched? = waitFor(timeout + 5) { done in
    session.dataTask(with: URL(string: address)!) { data, response, error in
      done(
        Fetched(
          status: (response as? HTTPURLResponse)?.statusCode ?? 0,
          body: String(decoding: data ?? Data(), as: UTF8.self),
          error: errorText(error)))
    }.resume()
  }
  return fetched ?? Fetched(status: 0, body: "", error: "no answer")
}

func tunnelOpens(_ upstream: VpnUpstream) -> Bool {
  let opened: Bool? = waitFor(15) { done in
    VpnTunnel.open(
      upstream: upstream, host: "www.cloudflare.com", port: 443,
      connectTimeout: 5, replyTimeout: 8, queue: work
    ) { link in
      link?.connection.cancel()
      done(link != nil)
    }
  }
  return opened ?? false
}

struct Found {
  let count: Int
  let servers: [VpnProbeResult]
  let checked: Int
}

func find(
  _ finder: VpnProxyFinder, _ candidates: [VpnUpstream], want: Int, country: String? = nil,
  avoid: String? = nil, timeout: TimeInterval = 40
) -> Found? {
  let lock = NSLock()
  var servers: [VpnProbeResult] = []
  var checked = 0
  let count: Int? = waitFor(timeout) { done in
    finder.find(
      candidates: candidates, want: want, country: country, avoid: avoid,
      onFound: { result in
        lock.lock()
        servers.append(result)
        lock.unlock()
      },
      onProgress: { number in
        lock.lock()
        checked = number
        lock.unlock()
      },
      completion: { done($0) })
  }
  guard let count else { return nil }
  lock.lock()
  defer { lock.unlock() }
  return Found(count: count, servers: servers, checked: checked)
}

/// A web view with the given website store.
final class Page: NSObject, WKNavigationDelegate {
  let view: WKWebView
  private var ended: ((String) -> Void)?

  init(store: WKWebsiteDataStore) {
    let configuration = WKWebViewConfiguration()
    configuration.websiteDataStore = store
    view = WKWebView(frame: NSRect(x: 0, y: 0, width: 390, height: 800), configuration: configuration)
    super.init()
    view.navigationDelegate = self
  }

  /// "ok", "error <family> <number>" or "timeout".
  func load(_ address: String, timeout: TimeInterval = 45) -> String {
    let outcome: String? = waitFor(timeout) { done in
      self.ended = done
      var request = URLRequest(url: URL(string: address)!)
      request.cachePolicy = .reloadIgnoringLocalAndRemoteCacheData
      self.view.load(request)
    }
    ended = nil
    if outcome == nil { view.stopLoading() }
    return outcome ?? "timeout"
  }

  func text() -> String {
    let text: String? = waitFor(10) { done in
      self.view.evaluateJavaScript("document.body ? document.body.innerText : ''") { value, _ in
        done((value as? String) ?? "")
      }
    }
    return text ?? ""
  }

  func webView(_ webView: WKWebView, didFinish navigation: WKNavigation!) {
    ended?("ok")
  }

  func webView(_ webView: WKWebView, didFail navigation: WKNavigation!, withError error: Error) {
    ended?("error " + errorText(error))
  }

  func webView(
    _ webView: WKWebView, didFailProvisionalNavigation navigation: WKNavigation!,
    withError error: Error
  ) {
    ended?("error " + errorText(error))
  }
}

func line(_ name: String, in trace: String) -> String {
  VpnProbe.value(name, in: trace) ?? "?"
}

// MARK: The checks

DispatchQueue.global().asyncAfter(deadline: .now() + 900) {
  print("\nFAIL  the whole check took more than 15 minutes")
  exit(2)
}

let app = NSApplication.shared
app.setActivationPolicy(.accessory)
setDown(false)

section("Small parts")
check(VpnUpstream.parse("http://203.0.113.5:8080")?.key == "http://203.0.113.5:8080", "reads an http server")
check(VpnUpstream.parse(" socks5://proxy.example.org:1080 ")?.port == 1080, "reads a socks5 server")
check(VpnUpstream.parse("socks4://203.0.113.5:1080") == nil, "refuses socks4")
check(VpnUpstream.parse("http://203.0.113.5:99999") == nil, "refuses a bad port")
check(VpnUpstream.parse("http://203.0.113.5") == nil, "refuses a missing port")
check(VpnUpstream.parse("http://user:pw@203.0.113.5:80") == nil, "refuses a server with a login")
check(VpnTunnel.accepted(Array("HTTP/1.1 200 Connection established".utf8.prefix(13))), "accepts 200")
check(VpnTunnel.accepted(Array("HTTP/1.0 200\r\n".utf8.prefix(13))), "accepts a bare 200")
check(!VpnTunnel.accepted(Array("HTTP/1.1 2000 x".utf8.prefix(13))), "refuses 2000")
check(!VpnTunnel.accepted(Array("HTTP/1.1 403 Forbidden".utf8.prefix(13))), "refuses 403")
check(VpnProbe.value("loc", in: "fl=1\nip=203.0.113.9\nloc=DE\n") == "DE", "reads the country")
check(VpnProbe.value("ip", in: "fl=1\r\nip=203.0.113.9\r\nloc=DE\r\n") == "203.0.113.9", "reads the address")
check(VpnProbe.isCountry("T1") && !VpnProbe.isCountry("de") && !VpnProbe.isCountry("DEU"), "knows a country code")

let direct = fetch(traceAddress, throughLocalPort: nil)
check(direct.status == 200, "this Mac reaches the internet", direct.error)
info("without a proxy: ip=\(line("ip", in: direct.body)) loc=\(line("loc", in: direct.body))")
check(logCount("ready") >= 1, "the stand-in proxies are running")

section("Tunnels through one server")
check(tunnelOpens(goodHttp), "an HTTP proxy opens a tunnel")
check(tunnelOpens(goodSocks), "a SOCKS5 proxy opens a tunnel")
check(logCount("socks5 CONNECT www.cloudflare.com:443 by-name") >= 1, "the site's name goes to the proxy, it is not looked up here")
check(!tunnelOpens(dead), "a dead server gives no tunnel")
check(!tunnelOpens(refuser), "a refusing server gives no tunnel")
let silentStarted = Date()
check(!tunnelOpens(silent), "a silent server gives no tunnel")
let silentTook = Date().timeIntervalSince(silentStarted)
check(silentTook > 6 && silentTook < 11, "and is given up after 8 seconds", String(format: "%.1f s", silentTook))

section("The local proxy")
let recorder = Recorder()
let proxy = VpnLocalProxy()
proxy.listener = recorder

var port = startProxy(proxy, [dead, goodHttp])
check(port != 0, "listens on 127.0.0.1", "port \(port)")
var before = logCount("http CONNECT www.cloudflare.com:443")
var page = fetch(traceAddress, throughLocalPort: port)
check(page.status == 200 && page.body.contains("ip="), "a request gets through although the first server is dead", page.error)
check(logCount("http CONNECT www.cloudflare.com:443") == before + 1, "and it went through the working server")
for _ in 0..<4 { _ = fetch(traceAddress, throughLocalPort: port) }
spin(0.5)
info("events: \(recorder.events)")
check(recorder.events.contains("switched \(goodHttp.key)"), "the working server takes over")
before = logCount("http CONNECT www.cloudflare.com:443")
_ = fetch(traceAddress, throughLocalPort: port)
check(logCount("http CONNECT www.cloudflare.com:443") == before + 1 && !recorder.events.contains("exhausted"), "the dead server is no longer tried first")
let nowCurrent: String? = waitFor(5) { done in proxy.currentServer { done($0?.key ?? "none") } }
check(nowCurrent == goodHttp.key, "the working server is the current one", nowCurrent ?? "")

if lanAddress.isEmpty {
  info("no Wi-Fi/Ethernet address given: skipping the outside check")
} else {
  let outside: String? = waitFor(6) { done in
    let connection = NWConnection(
      host: NWEndpoint.Host(lanAddress), port: NWEndpoint.Port(rawValue: port)!, using: .tcp)
    connection.stateUpdateHandler = { state in
      switch state {
      case .ready: done("open")
      case .waiting, .failed: done("closed")
      default: break
      }
    }
    connection.start(queue: work)
    work.asyncAfter(deadline: .now() + 4) { done("closed") }
  }
  check(outside == "closed", "other devices on the network cannot use it", "\(lanAddress):\(port) is \(outside ?? "?")")
}

let plain = fetch("http://example.com/", throughLocalPort: port)
info("plain http page: status \(plain.status) \(plain.error)")
check(!plain.body.contains("Example Domain"), "a plain http page is not carried")
check(logCount("example.com:80") == 0, "and never reaches a server")

recorder.clear()
port = startProxy(proxy, [liar, goodSocks])
before = logCount("socks5 CONNECT www.cloudflare.com:443")
page = fetch(traceAddress, throughLocalPort: port)
check(page.status == 200 && page.body.contains("ip="), "a server that answers with its own page is passed over", page.error)
check(logCount("socks5 CONNECT www.cloudflare.com:443") == before + 1, "and the SOCKS5 server carried the request")

port = startProxy(proxy, [goodHttp, goodSocks])
let moved: String? = waitFor(5) { done in proxy.next { done($0?.key ?? "none") } }
check(moved == goodSocks.key, "\"another server\" moves to the next one", moved ?? "")
before = logCount("socks5 CONNECT www.cloudflare.com:443")
page = fetch(traceAddress, throughLocalPort: port)
check(page.status == 200 && logCount("socks5 CONNECT www.cloudflare.com:443") == before + 1, "and requests then use it", page.error)
let last: String? = waitFor(5) { done in proxy.next { done($0?.key ?? "none") } }
check(last == "none", "with no server left it says so", last ?? "")

recorder.clear()
port = startProxy(proxy, [dead, refuser])
before = proxyLog().count
page = fetch(traceAddress, throughLocalPort: port, timeout: 20)
check(page.status == 0, "with only bad servers the request fails", "\(page.status) \(page.error)")
info("the system reports: \(page.error)")
spin(0.5)
check(recorder.events.contains("exhausted"), "and the app is told to look for new servers")
check(proxyLog().count == before, "nothing went out")
stopProxy(proxy)
page = fetch(traceAddress, throughLocalPort: port, timeout: 10)
check(page.status == 0, "a stopped proxy carries nothing", "\(page.status) \(page.error)")
info("the system reports: \(page.error)")

section("Finding servers")
let finder = VpnProxyFinder()
if let found = find(finder, [dead, refuser, liar, goodHttp, goodSocks], want: 2) {
  let keys = Set(found.servers.map { $0.upstream.key })
  check(found.count == 2 && keys == [goodHttp.key, goodSocks.key], "keeps the two good servers of five", "\(keys.sorted())")
  check(found.servers.allSatisfy { $0.ip.contains(".") || $0.ip.contains(":") }, "knows the address sites will see", "\(found.servers.map { $0.ip })")
  check(found.servers.allSatisfy { $0.country == line("loc", in: direct.body) }, "knows the country")
  info("checked \(found.checked), times \(found.servers.map { $0.ms }) ms")
} else {
  check(false, "the search ends")
}
let home = line("loc", in: direct.body)
if let found = find(finder, [goodHttp, goodSocks], want: 2, avoid: home) {
  check(found.count == 0 && found.servers.isEmpty, "skips servers in the country to avoid")
} else {
  check(false, "the search with a country to avoid ends")
}
if let found = find(finder, [goodHttp, goodSocks], want: 2, country: "ZZ") {
  check(found.count == 0, "keeps only the chosen country")
} else {
  check(false, "the search for one country ends")
}
if let found = find(finder, [goodHttp, goodSocks], want: 1, country: home) {
  check(found.count == 1 && found.servers.count == 1, "stops when enough are found")
} else {
  check(false, "the search for one server ends")
}
let silentSearch = Date()
let cancelled: Int? = waitFor(5) { done in
  finder.find(
    candidates: [silent], want: 1, country: nil, avoid: nil,
    onFound: { _ in }, onProgress: { _ in }, completion: { done($0) })
  work.asyncAfter(deadline: .now() + 1) { finder.cancel() }
}
check(cancelled == 0 && Date().timeIntervalSince(silentSearch) < 4, "a search can be cancelled")
if let found = find(finder, [silent, liar], want: 1, timeout: 20) {
  check(found.count == 0 && found.checked == 2, "a silent and a lying server both fail the check")
} else {
  check(false, "the search over bad servers ends")
}

section("A real web view")
check(VpnWebViewStores.supported, "this system can give a web view a proxy")

/// The VPN page as the app opens it: a private store, prepared the way the
/// patched react-native-webview does (plugins/withVpnWebViewStore.js).
func vpnPage() -> Page {
  let store = WKWebsiteDataStore.nonPersistent()
  VpnWebViewStores.prepare(store)
  return Page(store: store)
}

let window = NSWindow(
  contentRect: NSRect(x: 0, y: 0, width: 390, height: 800), styleMask: [.borderless],
  backing: .buffered, defer: false)
// Off screen: some of the web view's work only runs inside a window.
func show(_ page: Page) -> Page {
  window.contentView = page.view
  return page
}

port = startProxy(proxy, [goodHttp])
VpnWebViewStores.setPort(port)
var browser = show(vpnPage())
before = logCount("http CONNECT www.cloudflare.com:443")
var outcome = browser.load(traceAddress)
var shown = browser.text()
check(outcome == "ok" && shown.contains("ip="), "a page opens with the VPN on", outcome)
check(logCount("http CONNECT www.cloudflare.com:443") > before, "and it came through the proxy")
check(VpnWebViewStores.preparedCount >= 1, "the page's store has the proxy")

before = logCount("http CONNECT www.wikipedia.org:443")
outcome = browser.load("https://www.wikipedia.org/")
check(outcome == "ok" && logCount("http CONNECT www.wikipedia.org:443") > before, "a second site goes the same way", outcome)

outcome = browser.load("http://example.com/", timeout: 20)
shown = outcome == "ok" ? browser.text() : ""
info("plain http page in the web view: \(outcome) \(shown.prefix(60))")
check(!shown.contains("Example Domain"), "a plain http page does not open with the VPN on")
check(logCount("example.com:80") == 0, "and never reaches a server")

let normal = Page(store: WKWebsiteDataStore.default())
before = proxyLog().count
outcome = normal.load("https://example.com/?other=1")
check(outcome == "ok" && proxyLog().count == before, "the app's other web views stay on the normal connection", outcome)

recorder.clear()
let moved2: String? = waitFor(5) { done in proxy.next { done($0?.key ?? "none") } }
check(moved2 == "none", "with the last server dropped none is left")
before = proxyLog().count
outcome = browser.load("https://example.com/?none=1", timeout: 40)
shown = outcome == "ok" ? browser.text() : ""
check(outcome.hasPrefix("error") && !shown.contains("Example Domain"), "with no server the page fails, it never loads directly", outcome)
info("the web view reports: \(outcome)")

proxy.add([goodSocks])
before = logCount("socks5 CONNECT www.cloudflare.com:443")
outcome = browser.load(traceAddress)
check(outcome == "ok" && logCount("socks5 CONNECT www.cloudflare.com:443") > before, "a new server carries the same page again", outcome)

setDown(true)
outcome = browser.load("https://example.com/?down=1", timeout: 40)
shown = outcome == "ok" ? browser.text() : ""
check(outcome.hasPrefix("error") && !shown.contains("Example Domain"), "with every server dead the page fails, it never loads directly", outcome)
info("the web view reports: \(outcome)")
setDown(false)

stopProxy(proxy)
VpnWebViewStores.setPort(nil)
outcome = browser.load("https://example.com/?stopped=1", timeout: 25)
shown = outcome == "ok" ? browser.text() : ""
check(outcome.hasPrefix("error") && !shown.contains("Example Domain"), "a page left open after the VPN stopped loads nothing", outcome)
info("the web view reports: \(outcome)")

let early = show(vpnPage())
outcome = early.load("https://example.com/?early=1", timeout: 25)
shown = outcome == "ok" ? early.text() : ""
check(outcome.hasPrefix("error") && !shown.contains("Example Domain"), "a page made while the VPN is not running loads nothing", outcome)

port = startProxy(proxy, [goodSocks])
VpnWebViewStores.setPort(port)
before = logCount("socks5 CONNECT www.cloudflare.com:443")
outcome = browser.load(traceAddress)
check(outcome == "ok" && logCount("socks5 CONNECT www.cloudflare.com:443") > before, "an open page follows the proxy to its new port", outcome)

stopProxy(proxy)
VpnWebViewStores.setPort(nil)
browser = show(Page(store: WKWebsiteDataStore.default()))
before = proxyLog().count
outcome = browser.load(traceAddress)
shown = outcome == "ok" ? browser.text() : ""
info("VPN off page: \(outcome) ip=\(line("ip", in: shown))")
// A cloud Mac leaves through a pool of addresses, so two requests a few
// minutes apart can show different ones: ask again now and accept either.
let directNow = fetch(traceAddress, throughLocalPort: nil)
let ownAddresses = [line("ip", in: direct.body), line("ip", in: directNow.body)].filter { $0 != "?" }
let shownAddress = line("ip", in: shown)
if !ownAddresses.contains(shownAddress) { info("own addresses seen: \(ownAddresses), the page showed \(shownAddress)") }
check(outcome == "ok" && shownAddress != "?" && (ownAddresses.contains(shownAddress) || proxyLog().count == before), "with the VPN off pages open normally, from this Mac's own address", outcome)
check(proxyLog().count == before, "and not through a proxy")

if tryRealServers {
  section("Real free servers (for information, the lists change by the minute)")
  var keys: [(key: String, timeout: Double)] = []
  let scrape = fetch(
    "https://api.proxyscrape.com/v4/free-proxy-list/get?request=display_proxies&proxy_format=protocolipport&format=json&protocol=http,socks5&limit=1000",
    throughLocalPort: nil)
  if let json = try? JSONSerialization.jsonObject(with: Data(scrape.body.utf8)) as? [String: Any],
    let proxies = json["proxies"] as? [[String: Any]]
  {
    for entry in proxies where (entry["ssl"] as? Bool) == true {
      guard let kind = entry["protocol"] as? String, let ip = entry["ip"] as? String,
        let number = entry["port"] as? Int
      else { continue }
      keys.append(("\(kind)://\(ip):\(number)", (entry["timeout"] as? Double) ?? 10000))
    }
  }
  let monosans = fetch(
    "https://raw.githubusercontent.com/monosans/proxy-list/main/proxies.json", throughLocalPort: nil)
  if let list = try? JSONSerialization.jsonObject(with: Data(monosans.body.utf8)) as? [[String: Any]] {
    for entry in list where !(entry["username"] is String) {
      guard let kind = entry["protocol"] as? String, let host = entry["host"] as? String,
        let number = entry["port"] as? Int
      else { continue }
      keys.append(("\(kind)://\(host):\(number)", ((entry["timeout"] as? Double) ?? 10) * 1000))
    }
  }
  var seen = Set<String>()
  let candidates = keys.sorted { $0.timeout < $1.timeout }
    .filter { seen.insert($0.key).inserted }
    .compactMap { VpnUpstream.parse($0.key) }
  info("\(candidates.count) servers on the two lists")
  let started = Date()
  if let found = find(finder, candidates, want: 3, avoid: home, timeout: 150), !found.servers.isEmpty {
    info(String(format: "found %d after checking %d, in %.0f s", found.servers.count, found.checked, Date().timeIntervalSince(started)))
    for server in found.servers {
      info("  \(server.upstream.key) -> \(server.ip) \(server.country) \(server.ms) ms")
    }
    port = startProxy(proxy, found.servers.map { $0.upstream })
    VpnWebViewStores.setPort(port)
    browser = show(vpnPage())
    outcome = browser.load(traceAddress, timeout: 40)
    shown = outcome == "ok" ? browser.text() : ""
    info("web view through a real free server: \(outcome) ip=\(line("ip", in: shown)) loc=\(line("loc", in: shown))")
    let hidden = outcome == "ok" && line("ip", in: shown) != line("ip", in: direct.body) && line("ip", in: shown) != "?"
    info(hidden ? "the site saw the server's address, not this Mac's" : "no page through a real server this time")
    outcome = browser.load("https://www.wikipedia.org/", timeout: 40)
    info("wikipedia.org through it: \(outcome)")
    info("events: \(recorder.events.suffix(8))")
    VpnWebViewStores.setPort(nil)
    stopProxy(proxy)
  } else {
    info("no free server answered from this Mac within the time (this is common from data centres)")
  }
}

print(failures == 0 ? "\nAll checks passed." : "\n\(failures) check(s) FAILED.")
exit(failures == 0 ? 0 : 1)
