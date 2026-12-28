import SwiftUI
import UIKit
import WidgetKit

// Connect's widgets for the iPhone's Home Screen: Connect AI (also on the Lock
// Screen and in StandBy), Talk, Notes, Health, Ludo and Music.
//
// They show the person's own things without the app: each asks the server
// itself, with the session the app saved in the App Group, and keeps the last
// answer (AssistantData.swift). Since iOS 17 their buttons run code too
// (AssistantIntents.swift); before that a tap can only open the app. Typing
// and talking always open the app: a widget has no text field and no
// microphone.
//
// A Home Screen is seen by others. Nobody signed in, or no App Group: a line
// that says to open Connect. App Lock on: the widget's name and icon only.
//
// plugins/withAssistantWidget.js puts this folder, and AssistantShared.swift,
// AssistantStore.swift and ConnectShareHandoff.swift from the app's modules,
// in an extension of its own. Android has the same widgets:
// android/.../assistant/AssistantWidgets.kt.

@main
struct ConnectAssistantWidgets: WidgetBundle {
  var body: some Widget {
    AskWidget()
    TalkWidget()
    NotesWidget()
    ConnectMoreWidgets().body
  }
}

/// Older Xcode takes at most five widgets in one list. A second list, put in
/// the first, has no such limit.
struct ConnectMoreWidgets: WidgetBundle {
  var body: some Widget {
    HealthWidget()
    LudoWidget()
    MusicWidget()
  }
}

/// A widget that shows the person's own things is made again every half
/// hour, never sooner. Also signed out or locked, when it asks the server
/// nothing: the app says so itself when that changes (setSession, setPrivate),
/// but what it just wrote may reach the widget a moment after its call, and
/// the widget must not keep the old line for good then.
private func halfHourPolicy() -> TimelineReloadPolicy {
  .after(Date().addingTimeInterval(AssistantData.reloadAfter))
}

// MARK: - Connect AI

/// Medium and large: the ask field and shortcuts, or the tasks or the
/// notifications in their place. On the Lock Screen: one line.
struct AskWidget: Widget {
  var body: some WidgetConfiguration {
    StaticConfiguration(kind: AssistantKind.ask, provider: AskProvider()) { entry in
      AskView(entry: entry)
    }
    .configurationDisplayName("Connect AI")
    .description("Ask anything, or start with a shortcut.")
    .supportedFamilies([.systemMedium, .systemLarge, .accessoryRectangular, .accessoryInline])
    .withoutSystemMargins()
  }
}

struct AssistantEntry: TimelineEntry {
  let date: Date
  let words: AssistantWords
  /// AssistantShared.home: the shortcuts. Or the list that is shown in their
  /// place: AssistantShared.tasks or .updates.
  var mode = AssistantShared.home
  var page: AssistantPage?
  /// Why the list has no lines.
  var notice: AssistantNotice?
  /// "My tasks" and "What's new" open their list in the widget itself: since
  /// iOS 17, for someone who is signed in, without App Lock.
  var lists = false

  /// From what is kept. `problem`: why the server did not answer just now.
  static func made(for family: WidgetFamily, problem: AssistantNotice? = nil) -> AssistantEntry {
    var entry = AssistantEntry(date: Date(), words: AssistantWords.current())
    guard hasLists(family), case .open(let session) = AssistantData.access else { return entry }
    entry.lists = true
    let mode = AssistantShared.mode(of: AssistantKind.ask)
    guard mode != AssistantShared.home else { return entry }
    entry.mode = mode
    let kept: AssistantPage? = AssistantData.read(mode, session: session)
    entry.page = kept
    if kept == nil {
      entry.notice = problem ?? .loading
    }
    return entry
  }

  /// Only the Home Screen sizes, and only where a button can run code.
  static func hasLists(_ family: WidgetFamily) -> Bool {
    guard family == .systemMedium || family == .systemLarge else { return false }
    if #available(iOS 17.0, *) {
      return true
    }
    return false
  }
}

struct AskProvider: TimelineProvider {
  func placeholder(in context: Context) -> AssistantEntry {
    AssistantEntry.made(for: context.family)
  }

  func getSnapshot(in context: Context, completion: @escaping (AssistantEntry) -> Void) {
    completion(AssistantEntry.made(for: context.family))
  }

  func getTimeline(in context: Context, completion: @escaping (Timeline<AssistantEntry>) -> Void) {
    let family = context.family
    // Without lists it holds nothing personal and never changes by itself:
    // the app asks for a new drawing when the language changes.
    guard AssistantEntry.hasLists(family) else {
      completion(Timeline(entries: [AssistantEntry.made(for: family)], policy: .never))
      return
    }
    Task {
      var problem: AssistantNotice?
      let mode = AssistantEntry.made(for: family).mode
      if mode != AssistantShared.home {
        problem = await AssistantData.refresh(mode)
      }
      let entry = AssistantEntry.made(for: family, problem: problem)
      completion(Timeline(entries: [entry], policy: halfHourPolicy()))
    }
  }
}

// MARK: - Talk

/// Small, and round on the Lock Screen: starts listening at once.
struct TalkWidget: Widget {
  var body: some WidgetConfiguration {
    StaticConfiguration(kind: AssistantKind.talk, provider: TalkProvider()) { entry in
      TalkView(words: entry.words)
    }
    .configurationDisplayName("Talk to Connect AI")
    .description("Starts listening right away, in Bangla or English.")
    .supportedFamilies([.systemSmall, .accessoryCircular])
  }
}

struct TalkEntry: TimelineEntry {
  let date: Date
  let words: AssistantWords
}

/// Nothing personal, so nothing to load: only the language changes, and then
/// the app asks for a new drawing (ConnectAssistantWidgetModule.swift).
struct TalkProvider: TimelineProvider {
  func placeholder(in context: Context) -> TalkEntry { now() }

  func getSnapshot(in context: Context, completion: @escaping (TalkEntry) -> Void) {
    completion(now())
  }

  func getTimeline(in context: Context, completion: @escaping (Timeline<TalkEntry>) -> Void) {
    completion(Timeline(entries: [now()], policy: .never))
  }

  private func now() -> TalkEntry {
    TalkEntry(date: Date(), words: AssistantWords.current())
  }
}

// MARK: - Notes

struct NotesWidget: Widget {
  var body: some WidgetConfiguration {
    StaticConfiguration(kind: AssistantKind.notes, provider: NotesProvider()) { entry in
      NotesView(entry: entry)
    }
    .configurationDisplayName("Notes")
    .description("Your newest notes, and a new one in one tap.")
    .supportedFamilies([.systemSmall, .systemMedium, .systemLarge])
    .withoutSystemMargins()
  }
}

struct NotesEntry: TimelineEntry {
  let date: Date
  let words: AssistantWords
  var notes: [AssistantNote] = []
  var notice: AssistantNotice?

  /// From what is kept. `problem`: why the server did not answer just now.
  static func made(problem: AssistantNotice? = nil) -> NotesEntry {
    var entry = NotesEntry(date: Date(), words: AssistantWords.current())
    switch AssistantData.access {
    case .signedOut:
      entry.notice = .signIn
    case .locked:
      entry.notice = .locked
    case .open(let session):
      let kept: [AssistantNote]? = AssistantData.read(AssistantShared.notes, session: session)
      if let kept {
        entry.notes = kept
      } else {
        entry.notice = problem ?? .loading
      }
    }
    return entry
  }
}

struct NotesProvider: TimelineProvider {
  func placeholder(in context: Context) -> NotesEntry {
    NotesEntry.made()
  }

  func getSnapshot(in context: Context, completion: @escaping (NotesEntry) -> Void) {
    completion(NotesEntry.made())
  }

  func getTimeline(in context: Context, completion: @escaping (Timeline<NotesEntry>) -> Void) {
    Task {
      let problem = await AssistantData.refresh(AssistantShared.notes)
      let entry = NotesEntry.made(problem: problem)
      completion(Timeline(entries: [entry], policy: halfHourPolicy()))
    }
  }
}

// MARK: - Health

struct HealthWidget: Widget {
  var body: some WidgetConfiguration {
    StaticConfiguration(kind: AssistantKind.health, provider: HealthProvider()) { entry in
      HealthView(entry: entry)
    }
    .configurationDisplayName("Health")
    .description("Today's score, calories, water, steps and sleep. Add a glass of water without opening Connect.")
    .supportedFamilies([.systemSmall, .systemMedium])
    .withoutSystemMargins()
  }
}

struct HealthEntry: TimelineEntry {
  let date: Date
  let words: AssistantWords
  var health: AssistantHealth?
  /// Blood pressure and heart rate: from the phone, not from the server.
  var readings: AssistantReadings?
  var notice: AssistantNotice?

  /// From what is kept. `problem`: why the server did not answer just now.
  static func made(problem: AssistantNotice? = nil) -> HealthEntry {
    var entry = HealthEntry(date: Date(), words: AssistantWords.current())
    switch AssistantData.access {
    case .signedOut:
      entry.notice = .signIn
    case .locked:
      entry.notice = .locked
    case .open(let session):
      entry.readings = AssistantShared.readings(of: session.userId)
      let kept: AssistantHealth? = AssistantData.read(AssistantShared.health, session: session)
      entry.health = kept
      if kept == nil {
        entry.notice = problem ?? .loading
      }
    }
    return entry
  }
}

struct HealthProvider: TimelineProvider {
  func placeholder(in context: Context) -> HealthEntry {
    HealthEntry.made()
  }

  func getSnapshot(in context: Context, completion: @escaping (HealthEntry) -> Void) {
    completion(HealthEntry.made())
  }

  func getTimeline(in context: Context, completion: @escaping (Timeline<HealthEntry>) -> Void) {
    Task {
      let problem = await AssistantData.refresh(AssistantShared.health)
      let entry = HealthEntry.made(problem: problem)
      completion(Timeline(entries: [entry], policy: halfHourPolicy()))
    }
  }
}

// MARK: - Ludo

struct LudoWidget: Widget {
  var body: some WidgetConfiguration {
    StaticConfiguration(kind: AssistantKind.ludo, provider: LudoProvider()) { entry in
      LudoView(entry: entry)
    }
    .configurationDisplayName("Ludo")
    .description("Your games and invitations. See when it is your turn.")
    .supportedFamilies([.systemSmall, .systemMedium, .systemLarge])
    .withoutSystemMargins()
  }
}

struct LudoEntry: TimelineEntry {
  let date: Date
  let words: AssistantWords
  var ludo: AssistantLudo?
  var notice: AssistantNotice?

  /// From what is kept. `problem`: why the server did not answer just now.
  static func made(problem: AssistantNotice? = nil) -> LudoEntry {
    var entry = LudoEntry(date: Date(), words: AssistantWords.current())
    switch AssistantData.access {
    case .signedOut:
      entry.notice = .signIn
    case .locked:
      entry.notice = .locked
    case .open(let session):
      let kept: AssistantLudo? = AssistantData.read(AssistantShared.ludo, session: session)
      entry.ludo = kept
      if kept == nil {
        entry.notice = problem ?? .loading
      }
    }
    return entry
  }
}

struct LudoProvider: TimelineProvider {
  func placeholder(in context: Context) -> LudoEntry {
    LudoEntry.made()
  }

  func getSnapshot(in context: Context, completion: @escaping (LudoEntry) -> Void) {
    completion(LudoEntry.made())
  }

  func getTimeline(in context: Context, completion: @escaping (Timeline<LudoEntry>) -> Void) {
    Task {
      let problem = await AssistantData.refresh(AssistantShared.ludo)
      let entry = LudoEntry.made(problem: problem)
      completion(Timeline(entries: [entry], policy: halfHourPolicy()))
    }
  }
}

// MARK: - Music

struct MusicWidget: Widget {
  var body: some WidgetConfiguration {
    StaticConfiguration(kind: AssistantKind.music, provider: MusicProvider()) { entry in
      MusicView(entry: entry)
    }
    .configurationDisplayName("Music")
    .description("Play, pause and skip your Connect music from the Home Screen.")
    .supportedFamilies([.systemSmall, .systemMedium])
    .withoutSystemMargins()
  }
}

struct MusicEntry: TimelineEntry {
  let date: Date
  let words: AssistantWords
  /// nil: the app has no player right now.
  var music: AssistantMusic?
  /// A small copy of the song's picture; nil: the music icon.
  var cover: UIImage?
  var notice: AssistantNotice?

  /// What the app last told: nothing is asked of the server.
  static func made() -> MusicEntry {
    var entry = MusicEntry(date: Date(), words: AssistantWords.current())
    switch AssistantData.access {
    case .signedOut:
      entry.notice = .signIn
    case .locked:
      entry.notice = .locked
    case .open:
      entry.music = AssistantShared.music
    }
    return entry
  }
}

struct MusicProvider: TimelineProvider {
  func placeholder(in context: Context) -> MusicEntry {
    MusicEntry.made()
  }

  func getSnapshot(in context: Context, completion: @escaping (MusicEntry) -> Void) {
    completion(MusicEntry.made())
  }

  func getTimeline(in context: Context, completion: @escaping (Timeline<MusicEntry>) -> Void) {
    // The small widget has no room for the picture.
    let pictured = context.family != .systemSmall
    Task {
      var entry = MusicEntry.made()
      if pictured, let music = entry.music, music.song {
        entry.cover = await AssistantData.cover(music.cover)
      }
      // The app draws the widget again whenever its player changes (setMusic).
      // By itself it is made again every half hour, as the others; while the
      // buttons are believed to reach the app, when that belief ends.
      var next = Date().addingTimeInterval(AssistantData.reloadAfter)
      if let music = entry.music, music.alive, music.aliveUntil > next {
        next = music.aliveUntil
      }
      completion(Timeline(entries: [entry], policy: .after(next)))
    }
  }
}
