import Foundation

/// The words on the widgets: the same as in the assistant itself
/// (src/components/AIAgentModal.tsx) and on Android (values/assistant_widget.xml).
struct AssistantWords {
  let hero: String
  let ask: String
  let talk: String
  let shortcuts: [Shortcut]

  /// Numbers are written with Bangla digits.
  let banglaDigits: Bool

  // The lists in the Connect AI widget.
  let tasks: String
  let updates: String
  let back: String
  let refresh: String
  let done: String
  let tasksNone: String
  let updatesNone: String

  // Where a widget cannot show its content.
  let loading: String
  let offline: String
  let signIn: String

  // Notes.
  let notes: String
  let notesNone: String
  let newNote: String
  let untitled: String

  // Health.
  let health: String
  let score: String
  let calories: String
  let water: String
  let addWater: String
  let ml: String
  let steps: String
  let sleep: String
  let hours: String
  let pressure: String
  let heart: String
  let bpm: String
  let healthPlan: String

  // Ludo.
  let ludo: String
  let ludoNone: String
  /// With {name} where the name goes.
  let invitedBy: String
  let invitation: String
  let join: String
  /// With {names} where the other players go.
  let playingWith: String
  let gameAlone: String
  let yourTurn: String
  let waiting: String
  let paused: String
  let notStarted: String
  let newGame: String

  // Music.
  let music: String
  let musicNone: String
  let play: String
  let pause: String
  let next: String
  let previous: String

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

  /// The line a widget shows where its content would be.
  func notice(_ notice: AssistantNotice) -> String {
    switch notice {
    case .signIn, .locked:
      return signIn
    case .offline:
      return offline
    case .loading:
      return loading
    }
  }

  func invited(by name: String) -> String {
    name.isEmpty ? invitation : invitedBy.replacingOccurrences(of: "{name}", with: name)
  }

  func game(with names: String) -> String {
    names.isEmpty ? gameAlone : playingWith.replacingOccurrences(of: "{names}", with: names)
  }

  /// A whole number, as 1,250 or ১,২৫০.
  func number(_ value: Double) -> String {
    guard value.isFinite else { return digits("0") }
    var text = String(Int(max(0, min(value, 99_999_999)).rounded()))
    var place = text.count - 3
    while place > 0 {
      text.insert(",", at: text.index(text.startIndex, offsetBy: place))
      place -= 3
    }
    return digits(text)
  }

  /// With one place after the point when it has one: 8 or 6.5.
  func decimal(_ value: Double) -> String {
    guard value.isFinite else { return digits("0") }
    let tenths = (max(0, min(value, 99_999)) * 10).rounded() / 10
    if tenths == tenths.rounded() { return number(tenths) }
    return digits(String(format: "%.1f", tenths))
  }

  /// The digits of `text` in the language of the words.
  func digits(_ text: String) -> String {
    guard banglaDigits else { return text }
    let glyphs: [Character] = ["০", "১", "২", "৩", "৪", "৫", "৬", "৭", "৮", "৯"]
    return String(text.map { character -> Character in
      guard character.isASCII, let value = character.wholeNumberValue, value >= 0, value <= 9 else {
        return character
      }
      return glyphs[value]
    })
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
    ],
    banglaDigits: false,
    tasks: "My tasks",
    updates: "What's new",
    back: "Back",
    refresh: "Load again",
    done: "Done",
    tasksNone: "No open tasks.",
    updatesNone: "Nothing new right now.",
    loading: "Loading…",
    offline: "Could not load. Check the internet and try again.",
    signIn: "Open Connect and sign in to see this here.",
    notes: "Notes",
    notesNone: "No notes yet.",
    newNote: "New note",
    untitled: "Untitled Note",
    health: "Health",
    score: "Score",
    calories: "Calories",
    water: "Water",
    addWater: "+250 ml",
    ml: "ml",
    steps: "Steps",
    sleep: "Sleep",
    hours: "h",
    pressure: "Blood pressure",
    heart: "Heart rate",
    bpm: "bpm",
    healthPlan: "Create my plan in Connect",
    ludo: "Ludo",
    ludoNone: "No games yet.",
    invitedBy: "{name} invited you",
    invitation: "Ludo invitation",
    join: "Join",
    playingWith: "With {names}",
    gameAlone: "Ludo game",
    yourTurn: "Your turn",
    waiting: "Waiting",
    paused: "Paused",
    notStarted: "Not started",
    newGame: "New game",
    music: "Music",
    musicNone: "Play something in Connect and it shows up here.",
    play: "Play",
    pause: "Pause",
    next: "Next",
    previous: "Previous"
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
    ],
    banglaDigits: true,
    tasks: "আমার কাজ",
    updates: "নতুন কী",
    back: "পেছনে",
    refresh: "আবার লোড করুন",
    done: "শেষ",
    tasksNone: "কোনো কাজ বাকি নেই।",
    updatesNone: "এখন নতুন কিছু নেই।",
    loading: "লোড হচ্ছে…",
    offline: "লোড করা যায়নি। ইন্টারনেট দেখে আবার চেষ্টা করুন।",
    signIn: "এখানে দেখতে Connect খুলে সাইন ইন করুন।",
    notes: "নোট",
    notesNone: "এখনো কোনো নোট নেই।",
    newNote: "নতুন নোট",
    untitled: "শিরোনামহীন নোট",
    health: "স্বাস্থ্য",
    score: "স্কোর",
    calories: "ক্যালরি",
    water: "পানি",
    addWater: "+২৫০ মিলি",
    ml: "মিলি",
    steps: "পদক্ষেপ",
    sleep: "ঘুম",
    hours: "ঘণ্টা",
    pressure: "রক্তচাপ",
    heart: "হার্ট রেট",
    bpm: "বিপিএম",
    healthPlan: "Connect-এ আমার প্ল্যান তৈরি করুন",
    ludo: "লুডু",
    ludoNone: "এখনো কোনো খেলা নেই।",
    invitedBy: "{name} আপনাকে ডেকেছেন",
    invitation: "লুডুর আমন্ত্রণ",
    join: "যোগ দিন",
    playingWith: "{names}-এর সাথে",
    gameAlone: "লুডু খেলা",
    yourTurn: "আপনার চাল",
    waiting: "অপেক্ষা",
    paused: "থামানো",
    notStarted: "শুরু হয়নি",
    newGame: "নতুন খেলা",
    music: "গান",
    musicNone: "Connect-এ কিছু চালান, এখানে দেখা যাবে।",
    play: "চালান",
    pause: "থামান",
    next: "পরেরটি",
    previous: "আগেরটি"
  )
}
