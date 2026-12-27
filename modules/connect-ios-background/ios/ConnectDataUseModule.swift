import ExpoModulesCore
import Foundation
import Network
import UIKit

// Tells JavaScript when internet costs the person money, so the app uses less
// of it (src/lib/dataSaver.ts):
//   expensive    mobile data, or Wi-Fi from another phone's hotspot
//   constrained  "Low Data Mode" is on for this connection (iPhone Settings)
public final class ConnectDataUseModule: Module {
  private var monitor: NWPathMonitor?

  public func definition() -> ModuleDefinition {
    Name("ConnectDataUse")

    Events("onChange")

    OnCreate { [weak self] in
      let monitor = NWPathMonitor()
      monitor.pathUpdateHandler = { [weak self] path in
        self?.sendEvent("onChange", Self.describe(path))
      }
      monitor.start(queue: DispatchQueue(label: "connect.data-use"))
      self?.monitor = monitor
    }

    Function("getState") { [weak self] () -> [String: Any] in
      guard let path = self?.monitor?.currentPath else {
        return ["expensive": false, "constrained": false]
      }
      return Self.describe(path)
    }

    OnDestroy {
      self.monitor?.cancel()
      self.monitor = nil
    }
  }

  private static func describe(_ path: NWPath) -> [String: Any] {
    ["expensive": path.isExpensive, "constrained": path.isConstrained]
  }
}

// Room on the phone for pictures already downloaded. iOS gives an app only a
// few MB and never keeps a file larger than a twentieth of that, so the same
// photos were downloaded again and again. Our pictures may be kept for a year
// (their address changes when they do). iOS empties this by itself when the
// phone is short of space. Named in expo-module.config.json; it has to run
// before the first picture is asked for.
public class ConnectPictureCacheAppDelegate: ExpoAppDelegateSubscriber {
  public func application(
    _ application: UIApplication,
    didFinishLaunchingWithOptions launchOptions: [UIApplication.LaunchOptionsKey: Any]? = nil
  ) -> Bool {
    URLCache.shared = URLCache(
      memoryCapacity: 16 * 1024 * 1024,
      diskCapacity: 300 * 1024 * 1024
    )
    return true
  }
}
