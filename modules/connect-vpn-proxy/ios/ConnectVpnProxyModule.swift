import ExpoModulesCore
import Foundation

// VPN Browser on iPhone: sends the browser's page through free public
// proxies by way of VpnLocalProxy, with the same functions and events as the
// Android app (android/.../vpn/VpnProxyModule.kt). JS: src/lib/vpnProxy.ts.
// Unlike Android only the browser's own page uses the proxy (VpnWebViews).
//
// iOS lets an app set a proxy for a web view since iOS 17; on older iPhones
// isSupported() says no and the browser works without the VPN.
public final class ConnectVpnProxyModule: Module {
  private static let event = "onVpnProxyEvent"

  private let proxy = VpnLocalProxy()
  private let finder = VpnProxyFinder()
  private lazy var relay = Relay { [weak self] type, body in self?.emit(type, body) }

  // Main thread only.
  /// Goes up with every start and stop; an older start that ends later is dropped.
  private var epoch = 0

  public func definition() -> ModuleDefinition {
    Name("ConnectVpnProxy")

    Events(ConnectVpnProxyModule.event)

    OnCreate {
      self.relay.portChanged = { port in
        DispatchQueue.main.async { VpnWebViewStores.setPort(port) }
      }
      self.proxy.listener = self.relay
    }

    OnDestroy {
      self.finder.cancel()
      self.proxy.stop()
      DispatchQueue.main.async {
        self.epoch += 1
        VpnWebViewStores.setPort(nil)
      }
    }

    // iOS may take the proxy's listening socket while the app is suspended.
    OnAppEntersForeground {
      self.proxy.checkListening()
    }

    AsyncFunction("isSupported") { () -> Bool in
      VpnWebViewStores.supported
    }

    // Checks proxies ("http://host:port", "socks5://host:port") in order.
    // Sends "found" and "progress" events; resolves with how many passed.
    AsyncFunction("findServers") {
      (runId: Int, keys: [String], options: [String: Any], promise: Promise) in
      let want = (options["want"] as? NSNumber)?.intValue ?? 5
      self.finder.find(
        candidates: VpnUpstream.parse(all: keys),
        want: want,
        country: options["country"] as? String,
        avoid: options["avoid"] as? String,
        onFound: { [weak self] result in
          self?.emit(
            "found",
            [
              "runId": runId,
              "key": result.upstream.key,
              "ip": result.ip,
              "country": result.country,
              "ms": result.ms,
            ])
        },
        onProgress: { [weak self] checked in
          if checked % 10 == 0 {
            self?.emit("progress", ["runId": runId, "checked": checked])
          }
        },
        completion: { count in promise.resolve(count) })
    }

    // The Private Browser opens private pages without the VPN. Resolves once
    // the page opened next follows it.
    AsyncFunction("setDirectStores") { (direct: Bool, promise: Promise) in
      DispatchQueue.main.async {
        VpnWebViewStores.direct = direct
        promise.resolve()
      }
    }

    Function("cancelFind") {
      self.finder.cancel()
    }

    // Starts the local proxy with these servers; the page opened next uses it.
    AsyncFunction("start") { (keys: [String], promise: Promise) in
      let upstreams = VpnUpstream.parse(all: keys)
      guard VpnWebViewStores.supported else {
        promise.reject("vpn_unsupported", "The VPN needs iOS 17 or newer")
        return
      }
      guard !upstreams.isEmpty else {
        promise.reject("vpn_no_server", "No proxy server to use")
        return
      }
      DispatchQueue.main.async {
        self.epoch += 1
        let mine = self.epoch
        self.proxy.start(upstreams) { result in
          DispatchQueue.main.async {
            guard mine == self.epoch else {
              promise.reject("vpn_start_replaced", "Replaced by a later request")
              return
            }
            switch result {
            case .success(let port):
              // The page opens after this, in a store that gets this port.
              VpnWebViewStores.setPort(port)
              promise.resolve()
            case .failure(let error):
              self.proxy.stop()
              promise.reject("vpn_start_failed", "\(error)")
            }
          }
        }
      }
    }

    Function("addServers") { (keys: [String]) in
      self.proxy.add(VpnUpstream.parse(all: keys))
    }

    // Drops the current server; resolves with the next one or null.
    AsyncFunction("nextServer") { (promise: Promise) in
      self.proxy.next { upstream in promise.resolve(upstream?.key) }
    }

    // Web views go back to the normal connection.
    AsyncFunction("stop") { (promise: Promise) in
      self.finder.cancel()
      DispatchQueue.main.async {
        self.epoch += 1
        // The page is closed by now (src/lib/vpnProxy.ts); a store still
        // open would fail its loads rather than go direct.
        VpnWebViewStores.setPort(nil)
        self.proxy.stop { promise.resolve() }
      }
    }
  }

  private func emit(_ type: String, _ body: [String: Any]) {
    var event: [String: Any?] = ["type": type]
    for (key, value) in body { event[key] = .some(value) }
    sendEvent(ConnectVpnProxyModule.event, event)
  }

  /// The proxy's news, passed on as events.
  private final class Relay: VpnLocalProxyListener {
    private let emit: (String, [String: Any]) -> Void
    var portChanged: ((UInt16) -> Void)?

    init(emit: @escaping (String, [String: Any]) -> Void) {
      self.emit = emit
    }

    func vpnSwitched(_ upstream: VpnUpstream, remaining: Int) {
      emit("switched", ["key": upstream.key, "remaining": remaining])
    }

    func vpnDropped(_ upstream: VpnUpstream, remaining: Int) {
      emit("dropped", ["key": upstream.key, "remaining": remaining])
    }

    func vpnExhausted() {
      emit("exhausted", [:])
    }

    func vpnPortChanged(_ port: UInt16) {
      portChanged?(port)
    }
  }
}
