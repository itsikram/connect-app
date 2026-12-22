import CallKit
import ExpoModulesCore
import Foundation

// JavaScript's side of the iPhone's own incoming call screen (CallKit): full
// screen on the lock screen, a banner when the phone is in use. JavaScript
// reports a call that arrived over Connect's live connection; Answer and
// Decline come back as events. CallKit needs no special entitlement, so
// sideloaded builds can use it.
//
// The calls themselves are kept in ConnectCallCenter, which also shows calls
// that arrive as an Apple call push while the app is closed (ConnectVoipPush).
// JavaScript learns of those with the onPushedCall event and, for what happened
// before it had started, with pushedCalls().
//
// Calls are identified by Connect's call id (the channel name).
public final class ConnectCallKitModule: Module {
  public func definition() -> ModuleDefinition {
    Name("ConnectCallKit")

    Events("onAnswer", "onEnd", "onMute", "onReset", "onPushedCall", "onPushedCallTimeout", "onVoipToken")

    OnCreate { [weak self] in
      DispatchQueue.main.async { [weak self] in
        ConnectCallCenter.shared.emit = { [weak self] name, body in
          self?.sendEvent(name, body)
        }
        ConnectVoipPush.shared.onToken = { [weak self] token in
          self?.sendEvent("onVoipToken", ["token": token])
        }
      }
    }

    // CallKit may not be used in mainland China (App Store rule 5.0).
    Function("isSupported") { () -> Bool in
      Locale.current.region?.identifier != "CN"
    }

    AsyncFunction("reportIncomingCall") { (id: String, callerName: String, hasVideo: Bool, promise: Promise) in
      let center = ConnectCallCenter.shared
      if center.has(id) {
        promise.resolve(true)
        return
      }
      center.reportIncoming(id: id, callerName: callerName, hasVideo: hasVideo) { error in
        if let error {
          // For example: Do Not Disturb, or the caller is blocked.
          promise.reject("ERR_CALLKIT_REPORT", error.localizedDescription)
        } else {
          promise.resolve(true)
        }
      }
    }.runOnQueue(.main)

    // reason: "remote" (they hung up), "unanswered" (nobody answered in time),
    // "answeredElsewhere", "declinedElsewhere", "failed".
    AsyncFunction("endCall") { (id: String, reason: String) -> Bool in
      ConnectCallCenter.shared.end(id: id, reason: reason)
    }.runOnQueue(.main)

    AsyncFunction("reportConnected") { (id: String) -> Bool in
      ConnectCallCenter.shared.reportConnected(id: id)
    }.runOnQueue(.main)

    AsyncFunction("activeCallIds") { () -> [String] in
      ConnectCallCenter.shared.activeIds
    }.runOnQueue(.main)

    // ---- Apple call pushes (builds signed with a paid Apple Developer account)

    // True in a build that can receive Apple call pushes.
    Function("voipEnabled") { () -> Bool in
      ConnectVoipPush.enabled
    }

    // The iPhone's address for call pushes (hex), or "" while Apple has not given one.
    AsyncFunction("voipToken") { () -> String in
      ConnectVoipPush.shared.token ?? ""
    }.runOnQueue(.main)

    // Calls that arrived as a push: each has "id", "state" ("ringing",
    // "answered" or "declined") and what the push said about the caller.
    AsyncFunction("pushedCalls") { () -> [[String: Any]] in
      ConnectCallCenter.shared.takePushedCalls()
    }.runOnQueue(.main)

    // Nothing to undo when JavaScript reloads: the calls outlive it, and the
    // two event sinks above hold this module weakly.
  }
}
