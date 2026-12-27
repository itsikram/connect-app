import ConnectShareInbox
import Foundation

// What the app and its widgets both know. The app compiles this file with the
// module; plugins/withAssistantWidget.js puts a copy in the widget extension,
// next to ConnectShareHandoff.swift itself instead of importing its module.
// Keep it free of anything only one of them has.

/// What a widget button asks for. A link never carries text for the assistant:
/// any website can open connect:// links, so what each of these says is in the
/// app itself (src/lib/assistantWidget.ts).
enum AssistantLaunch: String {
  case ask, voice, message, call, updates, tasks

  private static let scheme = "connect"
  private static let host = "assistant"

  var url: URL { URL(string: "\(Self.scheme)://\(Self.host)/\(rawValue)")! }

  init?(url: URL) {
    guard url.scheme?.lowercased() == Self.scheme, url.host?.lowercased() == Self.host else { return nil }
    self.init(rawValue: url.lastPathComponent)
  }
}

/// The one thing the app tells the widgets, through the App Group. Sideloading
/// tools rename the group or leave it out (ConnectShareHandoff.swift): without
/// it the widgets use the phone's language.
enum AssistantShared {
  private static let appGroup = "group.com.connect.app"
  private static let languageKey = "connect.assistant.language"

  private static var defaults: UserDefaults? {
    ConnectShareHandoff.groups(configured: appGroup).first.flatMap { UserDefaults(suiteName: $0) }
  }

  /// "bn" or "en"; nil until the app was opened once.
  static var language: String? { defaults?.string(forKey: languageKey) }

  /// true when it is another one than before.
  static func setLanguage(_ language: String) -> Bool {
    guard let defaults, defaults.string(forKey: languageKey) != language else { return false }
    defaults.set(language, forKey: languageKey)
    return true
  }
}
