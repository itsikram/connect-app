import Darwin
import Foundation
import Network

/// One local IPv4 address another phone on the same Wi-Fi or hotspot can reach.
struct LocalAddress {
  let ip: String
  let prefix: Int
  let iface: String
  let hotspot: Bool
}

/**
 * The iPhone's network, like NetworkInfo.kt. en0 is Wi-Fi, bridge100 is the
 * Personal Hotspot; mobile data (pdp_ip), VPN (utun, ipsec) and AirDrop's
 * awdl are left out. iOS does not tell apps the Wi-Fi's name without extra
 * permissions, so ssid stays null.
 */
enum NetworkInfo {
  private static let monitor = NWPathMonitor()
  private static let queue = DispatchQueue(label: "connect.share.path")
  private static let lock = NSLock()
  private static var path: NWPath?
  private static var started = false

  static func start() {
    lock.lock()
    defer { lock.unlock() }
    if started { return }
    started = true
    monitor.pathUpdateHandler = { update in
      NetworkInfo.lock.lock()
      NetworkInfo.path = update
      NetworkInfo.lock.unlock()
    }
    monitor.start(queue: queue)
  }

  private static let skipped = ["pdp_ip", "utun", "ipsec", "lo", "awdl", "llw", "anpi", "ap", "gif", "stf", "ppp", "XHC"]

  static func addresses() -> [LocalAddress] {
    var out: [LocalAddress] = []
    var list: UnsafeMutablePointer<ifaddrs>?
    guard getifaddrs(&list) == 0, let first = list else { return out }
    defer { freeifaddrs(list) }
    var cursor: UnsafeMutablePointer<ifaddrs>? = first
    while let entry = cursor {
      cursor = entry.pointee.ifa_next
      let flags = Int32(bitPattern: entry.pointee.ifa_flags)
      guard (flags & IFF_UP) != 0, (flags & IFF_LOOPBACK) == 0,
        let address = entry.pointee.ifa_addr, address.pointee.sa_family == UInt8(AF_INET)
      else { continue }
      let name = String(cString: entry.pointee.ifa_name)
      if skipped.contains(where: { name.hasPrefix($0) }) { continue }
      var inet = address.withMemoryRebound(to: sockaddr_in.self, capacity: 1) { $0.pointee.sin_addr }
      var text = [CChar](repeating: 0, count: Int(INET_ADDRSTRLEN))
      guard inet_ntop(AF_INET, &inet, &text, socklen_t(INET_ADDRSTRLEN)) != nil else { continue }
      let ip = String(cString: text)
      guard isSiteLocal(ip) else { continue }
      var prefix = 24
      if let mask = entry.pointee.ifa_netmask {
        let bits = mask.withMemoryRebound(to: sockaddr_in.self, capacity: 1) { $0.pointee.sin_addr.s_addr }.nonzeroBitCount
        if (8...30).contains(bits) { prefix = bits }
      }
      out.append(LocalAddress(ip: ip, prefix: prefix, iface: name, hotspot: name.hasPrefix("bridge")))
    }
    // Wi-Fi first, then the hotspot, then the rest.
    return out.sorted { rank($0) < rank($1) }
  }

  private static func rank(_ address: LocalAddress) -> Int {
    address.iface == "en0" ? 0 : address.hotspot ? 1 : 2
  }

  private static func isSiteLocal(_ ip: String) -> Bool {
    let parts = ip.split(separator: ".").compactMap { Int($0) }
    guard parts.count == 4 else { return false }
    if parts[0] == 10 { return true }
    if parts[0] == 172 && (16...31).contains(parts[1]) { return true }
    return parts[0] == 192 && parts[1] == 168
  }

  static func state() -> [String: Any] {
    let addresses = addresses()
    lock.lock()
    let current = path
    lock.unlock()
    let onWifi = current?.usesInterfaceType(.wifi) ?? false
    let onWired = current?.usesInterfaceType(.wiredEthernet) ?? false
    let onCellular = current?.usesInterfaceType(.cellular) ?? false
    let internet = current?.status == .satisfied
    let hotspot = addresses.contains { $0.hotspot }
    let wlan = addresses.contains { $0.iface == "en0" }
    let type: String
    if onWifi || wlan {
      type = "wifi"
    } else if hotspot {
      type = "hotspot"
    } else if onWired || addresses.contains(where: { $0.iface.hasPrefix("en") }) {
      type = "ethernet"
    } else if onCellular {
      type = "cellular"
    } else {
      type = "none"
    }
    return [
      "type": type,
      "ssid": NSNull(),
      // iOS does not say whether Wi-Fi is switched on; on a Wi-Fi it is.
      "wifiEnabled": true,
      "hotspot": hotspot,
      "internet": internet,
      "ips": addresses.map { address -> [String: Any] in
        ["ip": address.ip, "prefix": address.prefix, "iface": address.iface, "hotspot": address.hotspot]
      },
    ]
  }

  /**
   * iOS asks "Allow Connect to find devices on your local network?" the first
   * time the app sends something on it, and until then drops what other
   * phones send to it. One tiny unicast packet to the router brings the
   * question up as soon as the screen opens, not after a missed share.
   */
  static func askForLocalNetwork() {
    guard let mine = addresses().first else { return }
    var parts = mine.ip.split(separator: ".").map(String.init)
    guard parts.count == 4 else { return }
    parts[3] = parts[3] == "1" ? "2" : "1"
    let target = parts.joined(separator: ".")
    let fd = socket(AF_INET, SOCK_DGRAM, IPPROTO_UDP)
    guard fd >= 0 else { return }
    defer { Darwin.close(fd) }
    var address = sockaddr_in()
    address.sin_len = UInt8(MemoryLayout<sockaddr_in>.size)
    address.sin_family = sa_family_t(AF_INET)
    address.sin_port = in_port_t(UInt16(53318).bigEndian)
    guard inet_pton(AF_INET, target, &address.sin_addr) == 1 else { return }
    let bytes: [UInt8] = [0x7b, 0x7d] // "{}": beacons that are not ours are ignored
    _ = withUnsafePointer(to: &address) { pointer in
      pointer.withMemoryRebound(to: sockaddr.self, capacity: 1) {
        sendto(fd, bytes, bytes.count, 0, $0, socklen_t(MemoryLayout<sockaddr_in>.size))
      }
    }
  }
}
