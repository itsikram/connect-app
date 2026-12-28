import ExpoModulesCore
import UIKit
import WidgetKit

// The app's side of the Connect AI, Notes, Health, Ludo and Music widgets
// (src/lib/assistantWidget.ts). What it tells them is kept in the App Group
// (AssistantStore.swift); a widget is drawn again only when it would look
// different.

public final class ConnectAssistantWidgetModule: Module {
  public func definition() -> ModuleDefinition {
    Name("ConnectAssistantWidget")

    Events("onLaunch", "onMusic")

    OnCreate {
      AssistantInbox.shared.listener = { [weak self] in
        self?.sendEvent("onLaunch")
      }
      AssistantMusicButtons.shared.listener = { [weak self] command in
        self?.sendEvent("onMusic", ["command": command])
      }
    }

    OnDestroy {
      AssistantInbox.shared.listener = nil
      AssistantMusicButtons.shared.listener = nil
    }

    /// The widget button that opened the app, or nil: "<kind>", "<kind>/<a>"
    /// or "<kind>/<a>/<b>". Each tap is given out once.
    AsyncFunction("takeLaunch") { () -> String? in
      AssistantInbox.shared.take()?.text
    }

    /// "bn" or "en".
    AsyncFunction("setLanguage") { (language: String) in
      if AssistantShared.setLanguage(language) {
        WidgetCenter.shared.reloadAllTimelines()
      }
    }

    /// {"token", "api", "userId"}, or "" when nobody is signed in.
    AsyncFunction("setSession") { (json: String) in
      if AssistantShared.setSession(json) {
        WidgetCenter.shared.reloadAllTimelines()
      }
    }

    /// App Lock is on: the widgets show nothing personal.
    AsyncFunction("setPrivate") { (on: Bool) in
      if AssistantShared.setPrivate(on) {
        WidgetCenter.shared.reloadAllTimelines()
      }
    }

    /// The newest blood pressure and heart rate, which only the phone has.
    AsyncFunction("setHealth") { (json: String) in
      if AssistantShared.setReadings(json) {
        WidgetCenter.shared.reloadTimelines(ofKind: AssistantKind.health)
      }
    }

    /// The state of the music player. May be called often: the widget is
    /// drawn again only when the song, the picture or the buttons changed.
    AsyncFunction("setMusic") { (json: String) in
      if AssistantShared.setMusic(json) {
        WidgetCenter.shared.reloadTimelines(ofKind: AssistantKind.music)
      }
    }

    /// Something changed in the app: every widget asks the server again.
    AsyncFunction("refresh") { () -> Void in
      AssistantShared.markStale()
      WidgetCenter.shared.reloadAllTimelines()
    }
  }
}

/// A tap on a widget, kept until the app can open what it asks for: React
/// Native may still be starting, or the app may be locked or signed out.
final class AssistantInbox: @unchecked Sendable {
  static let shared = AssistantInbox()

  /// Someone who unlocks or signs in later than this has moved on.
  private static let maxAge: TimeInterval = 5 * 60

  private let lock = NSLock()
  private var waiting: (link: AssistantLink, since: Date)?
  private var onLaunch: (() -> Void)?

  /// Told when a tap comes in while the app runs.
  var listener: (() -> Void)? {
    get { lock.withLock { onLaunch } }
    set { lock.withLock { onLaunch = newValue } }
  }

  func put(_ link: AssistantLink) {
    lock.withLock { waiting = (link, Date()) }
    listener?()
  }

  func take() -> AssistantLink? {
    let tap = lock.withLock { () -> (link: AssistantLink, since: Date)? in
      defer { waiting = nil }
      return waiting
    }
    guard let tap, Date().timeIntervalSince(tap.since) <= Self.maxAge else { return nil }
    return tap.link
  }
}

/// The buttons of the Music widget. A widget cannot play anything, so a press
/// comes in as a Darwin notification (AssistantStore.swift) and goes on to the
/// app's own player as the event "onMusic". The player then tells its new
/// state (setMusic), which draws the widget again.
final class AssistantMusicButtons: @unchecked Sendable {
  static let shared = AssistantMusicButtons()

  private let lock = NSLock()
  private var onCommand: ((String) -> Void)?

  /// Told which button was pressed: "toggle", "next" or "prev".
  var listener: ((String) -> Void)? {
    get { lock.withLock { onCommand } }
    set { lock.withLock { onCommand = newValue } }
  }

  /// Listens for as long as the app runs.
  private init() {
    let center = CFNotificationCenterGetDarwinNotifyCenter()
    for command in AssistantShared.musicCommands {
      CFNotificationCenterAddObserver(
        center,
        nil,
        { _, _, name, _, _ in
          guard let name else { return }
          AssistantMusicButtons.shared.received(name.rawValue as String)
        },
        AssistantShared.musicSignal(command) as CFString,
        nil,
        .deliverImmediately
      )
    }
  }

  private func received(_ signal: String) {
    guard let command = AssistantShared.musicCommands.first(where: { AssistantShared.musicSignal($0) == signal }) else {
      return
    }
    if pass(command) { return }
    // What the widget wrote down may arrive a moment after its notification.
    DispatchQueue.main.asyncAfter(deadline: .now() + 0.25) {
      _ = self.pass(command)
    }
  }

  /// false when nobody listens, and for a press that is old or answered: the
  /// widget then gets no answer and opens the player instead.
  private func pass(_ command: String) -> Bool {
    guard let listener, AssistantShared.hearMusic() else { return false }
    listener(command)
    return true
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
    guard let link = AssistantLink(url: url) else { return false }
    AssistantInbox.shared.put(link)
    return true
  }
}
