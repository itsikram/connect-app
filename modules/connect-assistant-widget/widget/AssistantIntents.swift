import AppIntents
import Foundation
import WidgetKit

// What the buttons of the widgets do without opening the app. A widget can run
// code since iOS 17; before that every tap opens a link, as it always did.
//
// They run in the widget's own process, with the session the app saved in the
// App Group. When one is done, iOS draws the widget again by itself.
//
// None of them is offered in the Shortcuts app: they are no use outside their
// widget. iOS 16 does not know isDiscoverable, so they do not exist there.

/// The Connect AI widget shows its shortcuts ("home") or one of its lists
/// ("tasks", "updates").
@available(iOS 17.0, *)
struct AssistantShowIntent: AppIntent {
  static var title: LocalizedStringResource = "Show a list in Connect AI"
  static var isDiscoverable: Bool = false

  @Parameter(title: "List")
  var mode: String

  init() {}

  init(mode: String) {
    self.mode = mode
  }

  func perform() async throws -> some IntentResult {
    AssistantShared.setMode(mode, of: AssistantKind.ask)
    return .result()
  }
}

/// Asks the server again: `board` is the kept answer that is thrown away
/// (AssistantShared.tasks, .updates, .notes, .health or .ludo).
@available(iOS 17.0, *)
struct AssistantRefreshIntent: AppIntent {
  static var title: LocalizedStringResource = "Load a Connect widget again"
  static var isDiscoverable: Bool = false

  @Parameter(title: "Widget")
  var board: String

  init() {}

  init(board: String) {
    self.board = board
  }

  func perform() async throws -> some IntentResult {
    AssistantShared.markStale(board)
    return .result()
  }
}

/// The round button in front of a task: it is done.
@available(iOS 17.0, *)
struct AssistantDoneIntent: AppIntent {
  static var title: LocalizedStringResource = "Finish a task in Connect"
  static var isDiscoverable: Bool = false
  /// Not from the Lock Screen of a locked phone.
  static var authenticationPolicy: IntentAuthenticationPolicy = .requiresAuthentication

  @Parameter(title: "Task")
  var id: String

  init() {}

  init(id: String) {
    self.id = id
  }

  func perform() async throws -> some IntentResult {
    await AssistantData.finishTask(id)
    return .result()
  }
}

/// "+250 ml" on the Health widget.
@available(iOS 17.0, *)
struct AssistantWaterIntent: AppIntent {
  static var title: LocalizedStringResource = "Add a glass of water in Connect"
  static var isDiscoverable: Bool = false
  static var authenticationPolicy: IntentAuthenticationPolicy = .requiresAuthentication

  /// One glass, in millilitres.
  static let glass = 250

  func perform() async throws -> some IntentResult {
    await AssistantData.addWater(Self.glass)
    WidgetCenter.shared.reloadTimelines(ofKind: AssistantKind.health)
    return .result()
  }
}

/// Previous, play or pause, next on the Music widget. A widget cannot play
/// anything, so the app's own player is told (AssistantStore.swift) and tells
/// its new state back, which draws the widget again. When the app does not
/// answer within about a second it is not running: the widget becomes a link
/// that opens the player.
@available(iOS 17.0, *)
struct AssistantMusicIntent: AppIntent {
  static var title: LocalizedStringResource = "Control the music in Connect"
  static var isDiscoverable: Bool = false

  /// "toggle", "next" or "prev".
  @Parameter(title: "Button")
  var command: String

  init() {}

  init(command: String) {
    self.command = command
  }

  func perform() async throws -> some IntentResult {
    let told = AssistantShared.musicToldAt
    if let stamp = AssistantShared.sendMusic(command) {
      await Self.answer(to: stamp, toldBefore: told)
      WidgetCenter.shared.reloadTimelines(ofKind: AssistantKind.music)
    }
    return .result()
  }

  /// Waits for the app to say it heard the press, at most 1.2 seconds.
  private static func answer(to stamp: Int, toldBefore told: Double) async {
    let tenth: UInt64 = 100_000_000
    var heard = false
    var waited = 0
    while !heard && waited < 12 {
      try? await Task.sleep(nanoseconds: tenth)
      waited += 1
      heard = AssistantShared.musicWasHeard(stamp)
    }
    guard heard else {
      AssistantShared.musicIsDeaf()
      return
    }
    // A moment for the player's new state, so this drawing shows it already.
    var more = 0
    while AssistantShared.musicToldAt == told && more < 8 {
      try? await Task.sleep(nanoseconds: tenth)
      more += 1
    }
  }
}
