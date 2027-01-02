import Foundation
import Network
import WebKit

/// Gives the VPN Browser's web view the local proxy (iOS 17 and newer).
///
/// With the VPN on, the browser screen opens its page with its own private
/// website store (react-native-webview's `incognito`). react-native-webview
/// hands each new private store to `prepare(_:)` before the first load
/// (plugins/withVpnWebViewStore.js), so no page or connection can exist
/// outside the proxy. Other web views of the app use the shared store and are
/// never touched. A store of its own is needed because iOS does not move
/// connections that are already open when a store's proxy changes (WebKit
/// bug 316948).
///
/// The proxy is set as SOCKS5: on iOS 17 an HTTP CONNECT proxy is skipped for
/// plain http:// pages (Apple bug r. 126265139), a SOCKS5 proxy is not.
///
/// Main thread only.
@objc(ConnectVpnWebViewStores)
public final class VpnWebViewStores: NSObject {
  /// Nothing listens here: a store made while the VPN is not running fails
  /// its loads instead of going direct.
  static let closedPort: UInt16 = 9
  /// Where the local proxy listens; `closedPort` while it does not.
  private(set) static var port: UInt16 = closedPort
  /// On while the Private Browser is in front: its private stores browse
  /// directly and never get the proxy.
  static var direct = false
  private static let stores = NSHashTable<WKWebsiteDataStore>.weakObjects()

  static var supported: Bool {
    if #available(iOS 17.0, macOS 14.0, *) { return true }
    return false
  }

  /// Called by react-native-webview for each new private store.
  @objc(prepare:)
  public static func prepare(_ store: WKWebsiteDataStore) {
    if direct { return }
    stores.add(store)
    apply(to: store)
  }

  /// The local proxy listens on `port` (nil: it stopped). Stores already
  /// handed out follow it.
  static func setPort(_ newPort: UInt16?) {
    port = newPort ?? closedPort
    stores.allObjects.forEach { apply(to: $0) }
  }

  /// How many stores have the proxy (for the checks).
  static var preparedCount: Int { stores.allObjects.count }

  private static func apply(to store: WKWebsiteDataStore) {
    guard #available(iOS 17.0, macOS 14.0, *), let endpointPort = NWEndpoint.Port(rawValue: port)
    else { return }
    var configuration = ProxyConfiguration(
      socksv5Proxy: NWEndpoint.hostPort(host: .ipv4(.loopback), port: endpointPort))
    // Never around the proxy.
    configuration.allowFailover = false
    store.proxyConfigurations = [configuration]
  }
}
