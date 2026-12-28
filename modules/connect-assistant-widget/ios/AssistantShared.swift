import ConnectShareInbox
import Foundation

// What the app and its widgets both know. The app compiles this file with the
// module; plugins/withAssistantWidget.js puts a copy in the widget extension,
// next to ConnectShareHandoff.swift itself instead of importing its module.
// Keep it free of anything only one of them has. AssistantStore.swift, which
// is shared the same way, holds what the two tell each other.

/// What a widget button asks for. A link never carries text for the assistant:
/// any website can open connect:// links, so what each of these says is in the
/// app itself (src/lib/assistantWidget.ts).
enum AssistantLaunch: String {
  case ask, voice, message, call, updates, tasks, notes, note, health, ludo, music

  var url: URL { AssistantLink(self).url }
}

/// A launch with what it is about: a note, or a game and a seat. As a link:
/// connect://assistant/<launch>[/<part>[/<part>]]
struct AssistantLink {
  let launch: AssistantLaunch
  let parts: [String]

  private static let scheme = "connect"
  private static let host = "assistant"
  private static let maxParts = 2

  init(_ launch: AssistantLaunch) {
    self.launch = launch
    self.parts = []
  }

  /// nil when there are too many parts, or one is not a plain id or word.
  init?(_ launch: AssistantLaunch, _ parts: [String]) {
    guard parts.count <= Self.maxParts, parts.allSatisfy(Self.isPart) else { return nil }
    self.launch = launch
    self.parts = parts
  }

  /// nil for any other link, and for one with a part that is not allowed: the
  /// whole launch is dropped then.
  init?(url: URL) {
    guard url.scheme?.lowercased() == Self.scheme, url.host?.lowercased() == Self.host else { return nil }
    let path = url.pathComponents.filter { $0 != "/" }
    guard let first = path.first, let launch = AssistantLaunch(rawValue: first) else { return nil }
    self.init(launch, Array(path.dropFirst()))
  }

  /// "ludo/<game>/<seat>": what the app's JavaScript gets from takeLaunch().
  var text: String { ([launch.rawValue] + parts).joined(separator: "/") }

  var url: URL { URL(string: "\(Self.scheme)://\(Self.host)/\(text)")! }

  /// The link of a button. Without its parts when one of them may not travel:
  /// the app then opens the screen itself.
  static func to(_ launch: AssistantLaunch, _ parts: String...) -> URL {
    (AssistantLink(launch, parts) ?? AssistantLink(launch)).url
  }

  /// A note or game id, or a fixed word such as "plan": never free text.
  /// The same as ^[A-Za-z0-9_-]{1,64}$ in the app and on Android.
  static func isPart(_ part: String) -> Bool {
    let scalars = part.unicodeScalars
    guard scalars.count >= 1, scalars.count <= 64 else { return false }
    return scalars.allSatisfy { scalar in
      switch scalar {
      case "a"..."z", "A"..."Z", "0"..."9", "_", "-":
        return true
      default:
        return false
      }
    }
  }
}

/// Where the app and the widgets meet: the App Group. Sideloading tools rename
/// the group or leave it out (ConnectShareHandoff.swift): without it the
/// widgets use the phone's language and only open the app.
enum AssistantShared {
  private static let appGroup = "group.com.connect.app"
  private static let languageKey = "connect.assistant.language"

  private static let lock = NSLock()
  private static var looked = false
  private static var opened: (group: String, defaults: UserDefaults)?

  /// Looked up once: the name is read from the signing profile on the disk,
  /// and how the app was signed does not change while it runs.
  private static var store: (group: String, defaults: UserDefaults)? {
    lock.lock()
    defer { lock.unlock() }
    if looked { return opened }
    looked = true
    if let group = ConnectShareHandoff.groups(configured: appGroup).first,
      let shared = UserDefaults(suiteName: group) {
      opened = (group: group, defaults: shared)
    }
    return opened
  }

  /// nil when the app was signed without an App Group.
  static var defaults: UserDefaults? { store?.defaults }

  /// The group's own folder, for a file both may read.
  static var folder: URL? {
    guard let group = store?.group else { return nil }
    return FileManager.default.containerURL(forSecurityApplicationGroupIdentifier: group)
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
