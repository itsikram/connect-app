import ExpoModulesCore
import Foundation
import PushKit
import UIKit

// Apple call pushes (PushKit "VoIP" pushes): the only way iOS lets a call ring
// on an iPhone after the app was closed. iOS starts the app in the background
// for each one, and the app must show a call with CallKit right away
// (ConnectCallCenter.reportPushed), or iOS closes it and in time stops
// delivering these pushes.
//
// This needs the push entitlement, which only a paid Apple Developer account
// can sign. A build for that has "voip" among the background modes of its
// Info.plist (app.json); a build for Sideloadly has not (app.config.js), and
// then nothing here starts.
final class ConnectVoipPush: NSObject, PKPushRegistryDelegate {
  static let shared = ConnectVoipPush()

  /// The address Apple gave this iPhone for call pushes, as hex. Main queue.
  private(set) var token: String?
  /// Told when the address changes ("" when Apple took it back).
  var onToken: ((String) -> Void)?

  private var registry: PKPushRegistry?

  static var enabled: Bool {
    let modes = Bundle.main.object(forInfoDictionaryKey: "UIBackgroundModes") as? [String] ?? []
    return modes.contains("voip")
  }

  /// Must run while the app launches: a push that started the app is handed
  /// over as soon as the registry exists.
  func start() {
    guard Self.enabled, registry == nil else { return }
    let newRegistry = PKPushRegistry(queue: DispatchQueue.main)
    newRegistry.delegate = self
    newRegistry.desiredPushTypes = [.voIP]
    registry = newRegistry
  }

  func pushRegistry(_ registry: PKPushRegistry, didUpdate pushCredentials: PKPushCredentials, for type: PKPushType) {
    guard type == .voIP else { return }
    let hex = pushCredentials.token.map { String(format: "%02x", $0) }.joined()
    token = hex
    onToken?(hex)
  }

  func pushRegistry(_ registry: PKPushRegistry, didInvalidatePushTokenFor type: PKPushType) {
    guard type == .voIP else { return }
    token = nil
    onToken?("")
  }

  func pushRegistry(
    _ registry: PKPushRegistry,
    didReceiveIncomingPushWith payload: PKPushPayload,
    for type: PKPushType,
    completion: @escaping () -> Void
  ) {
    guard type == .voIP else {
      completion()
      return
    }
    ConnectCallCenter.shared.reportPushed(payload.dictionaryPayload, completion: completion)
  }
}

// Starts listening for call pushes when the app launches, also when iOS
// launched it in the background for such a push. Named in
// expo-module.config.json, so Expo's app delegate calls it.
public class ConnectVoipAppDelegate: ExpoAppDelegateSubscriber {
  public func application(
    _ application: UIApplication,
    didFinishLaunchingWithOptions launchOptions: [UIApplication.LaunchOptionsKey: Any]? = nil
  ) -> Bool {
    ConnectVoipPush.shared.start()
    return true
  }
}
