import ExpoModulesCore
import UIKit
import WidgetKit

// The app's side of the Connect AI widgets (src/lib/assistantWidget.ts).

public final class ConnectAssistantWidgetModule: Module {
  public func definition() -> ModuleDefinition {
    Name("ConnectAssistantWidget")

    Events("onLaunch")

    OnCreate {
      AssistantInbox.shared.listener = { [weak self] in
        self?.sendEvent("onLaunch")
      }
    }

    OnDestroy {
      AssistantInbox.shared.listener = nil
    }

    /// The widget button that opened the app, or nil. Each tap is given out once.
    AsyncFunction("takeLaunch") { () -> String? in
      AssistantInbox.shared.take()?.rawValue
    }

    /// "bn" or "en".
    AsyncFunction("setLanguage") { (language: String) in
      if AssistantShared.setLanguage(language) {
        WidgetCenter.shared.reloadAllTimelines()
      }
    }
  }
}

/// A tap on a widget, kept until the app can open the assistant: React Native
/// may still be starting, or the app may be locked or signed out.
final class AssistantInbox: @unchecked Sendable {
  static let shared = AssistantInbox()

  /// Someone who unlocks or signs in later than this has moved on.
  private static let maxAge: TimeInterval = 5 * 60

  private let lock = NSLock()
  private var waiting: (launch: AssistantLaunch, since: Date)?
  private var onLaunch: (() -> Void)?

  /// Told when a tap comes in while the app runs.
  var listener: (() -> Void)? {
    get { lock.withLock { onLaunch } }
    set { lock.withLock { onLaunch = newValue } }
  }

  func put(_ launch: AssistantLaunch) {
    lock.withLock { waiting = (launch, Date()) }
    listener?()
  }

  func take() -> AssistantLaunch? {
    let tap = lock.withLock { () -> (launch: AssistantLaunch, since: Date)? in
      defer { waiting = nil }
      return waiting
    }
    guard let tap, Date().timeIntervalSince(tap.since) <= Self.maxAge else { return nil }
    return tap.launch
  }
}

/// Named in expo-module.config.json, so Expo's app delegate passes every link on,
/// also the one that started the app.
public class ConnectAssistantAppDelegate: ExpoAppDelegateSubscriber {
  public func application(
    _ app: UIApplication,
    open url: URL,
    options: [UIApplication.OpenURLOptionsKey: Any] = [:]
  ) -> Bool {
    guard let launch = AssistantLaunch(url: url) else { return false }
    AssistantInbox.shared.put(launch)
    return true
  }
}
