import Foundation

/// The words on the widgets: the same as in the assistant itself
/// (src/components/AIAgentModal.tsx) and on Android (values/assistant_widget.xml).
struct AssistantWords {
  let hero: String
  let ask: String
  let talk: String
  let shortcuts: [Shortcut]

  struct Shortcut: Identifiable {
    let launch: AssistantLaunch
    let icon: String
    let short: String
    let long: String

    var id: String { launch.rawValue }
  }

  /// In the language chosen in Connect (Settings > Display and sound > Voice
  /// language). The phone's own when the app has not told us: it was not opened
  /// yet, or it was signed without an App Group.
  static func current() -> AssistantWords {
    let language = AssistantShared.language ?? Locale.preferredLanguages.first ?? "en"
    return language.hasPrefix("bn") ? bangla : english
  }

  static let english = AssistantWords(
    hero: "What can I do for you?",
    ask: "Ask Connect AI",
    talk: "Tap to talk",
    shortcuts: [
      Shortcut(launch: .message, icon: "message", short: "Message", long: "Message someone"),
      Shortcut(launch: .call, icon: "call", short: "Call", long: "Call someone"),
      Shortcut(launch: .updates, icon: "updates", short: "What's new", long: "What's new for me?"),
      Shortcut(launch: .tasks, icon: "tasks", short: "My tasks", long: "Show my open tasks"),
    ]
  )

  static let bangla = AssistantWords(
    hero: "কী করতে পারি?",
    ask: "কিছু জিজ্ঞেস করুন",
    talk: "কথা বলুন",
    shortcuts: [
      Shortcut(launch: .message, icon: "message", short: "মেসেজ", long: "কাউকে মেসেজ পাঠান"),
      Shortcut(launch: .call, icon: "call", short: "কল", long: "কাউকে কল করুন"),
      Shortcut(launch: .updates, icon: "updates", short: "নতুন কী", long: "আমার জন্য নতুন কী আছে?"),
      Shortcut(launch: .tasks, icon: "tasks", short: "আমার কাজ", long: "আমার বাকি কাজগুলো দেখান"),
    ]
  )
}
