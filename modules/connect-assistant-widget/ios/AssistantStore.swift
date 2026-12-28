import Foundation

// What the app tells its widgets and what the widgets keep, all in the App
// Group (AssistantShared.defaults). Built into both, like AssistantShared.swift:
// keep it free of anything only one of them has.
//
// The app writes who is signed in, whether App Lock is on, the readings that
// exist only on the phone, and the state of its music player
// (ConnectAssistantWidgetModule.swift). The widgets write the last answers of
// the server, which list the Connect AI widget shows, and a pressed music
// button (../widget/AssistantData.swift, AssistantIntents.swift).
//
// The session's token is here and nowhere else, and never in a log.

/// The widgets' names for WidgetKit. A widget on a Home Screen is known by
/// its name: never change one.
enum AssistantKind {
  static let ask = "ConnectAssistantAsk"
  static let talk = "ConnectAssistantTalk"
  static let notes = "ConnectAssistantNotes"
  static let health = "ConnectAssistantHealth"
  static let ludo = "ConnectAssistantLudo"
  static let music = "ConnectAssistantMusic"
}

/// Who is signed in.
struct AssistantSession: Equatable {
  let token: String
  /// The server, ending in "/api" with no slash after it.
  let api: String
  let userId: String

  /// From {"token", "api", "userId"}; nil when one of them is missing.
  init?(json: String) {
    guard let object = AssistantShared.object(json) else { return nil }
    self.init(kept: object)
  }

  /// From what is kept in the App Group.
  init?(kept: [String: Any]) {
    guard let token = kept["token"] as? String, !token.isEmpty,
      let userId = kept["userId"] as? String, !userId.isEmpty,
      var api = kept["api"] as? String else {
      return nil
    }
    while api.hasSuffix("/") { api.removeLast() }
    guard let url = URL(string: api), let scheme = url.scheme?.lowercased(),
      scheme == "https" || scheme == "http", url.host != nil else {
      return nil
    }
    self.token = token
    self.api = api
    self.userId = userId
  }

  var kept: [String: Any] { ["token": token, "api": api, "userId": userId] }
}

/// Blood pressure and heart rate: measured in the app and kept on the phone
/// only, so the server does not have them. 0: there is none.
struct AssistantReadings {
  let systolic: Int
  let diastolic: Int
  let pulse: Int
  let bpm: Int

  var hasPressure: Bool { systolic > 0 && diastolic > 0 }
  var hasHeart: Bool { bpm > 0 }
}

/// The app's music player, as it last told it.
struct AssistantMusic {
  /// false: its list is empty.
  let song: Bool
  let title: String
  /// Only an https address: a widget cannot read the app's own files.
  let cover: String?
  let playing: Bool
  /// The app can take the buttons right now, as far as the widgets know.
  let alive: Bool
  /// Until then `alive` is believed without hearing from the app again.
  let aliveUntil: Date

  /// What a widget draws of it: when this is the same, nothing is drawn again.
  var face: String { "\(song)|\(playing)|\(alive)|\(cover ?? "")|\(title)" }
}

extension AssistantShared {
  /// What the Connect AI widget shows: its shortcuts, or one of its lists.
  static let home = "home"
  static let tasks = "tasks"
  static let updates = "updates"
  /// The other answers of the server that are kept.
  static let notes = "notes"
  static let health = "health"
  static let ludo = "ludo"
  private static let boards = [tasks, updates, notes, health, ludo]

  /// A kept answer is not asked for again while it is this young (seconds).
  private static let freshFor: TimeInterval = 20

  private static let sessionKey = "connect.assistant.session"
  private static let privateKey = "connect.assistant.private"
  private static let readingsKey = "connect.assistant.readings"
  private static let musicKey = "connect.assistant.music"
  private static let musicDeafKey = "connect.assistant.music.deaf"
  private static let musicSentKey = "connect.assistant.music.sent"
  private static let musicHeardKey = "connect.assistant.music.heard"
  private static let coverKey = "connect.assistant.music.cover"

  private static func keptKey(_ board: String) -> String { "connect.assistant.kept." + board }
  private static func freshKey(_ board: String) -> String { "connect.assistant.fresh." + board }
  private static func modeKey(_ widget: String) -> String { "connect.assistant.mode." + widget }

  /// A JSON object from the app; nil for "" and for anything else.
  static func object(_ json: String) -> [String: Any]? {
    guard !json.isEmpty, let data = json.data(using: .utf8) else { return nil }
    return (try? JSONSerialization.jsonObject(with: data)) as? [String: Any]
  }

  // MARK: - The session

  /// nil when nobody is signed in, and when there is no App Group.
  static var session: AssistantSession? {
    guard let kept = defaults?.dictionary(forKey: sessionKey) else { return nil }
    return AssistantSession(kept: kept)
  }

  /// `json`: {"token", "api", "userId"}, or "" when nobody is signed in.
  /// true when the widgets have to be drawn again.
  static func setSession(_ json: String) -> Bool {
    guard let defaults else { return false }
    let before = session
    guard let now = AssistantSession(json: json) else {
      defaults.removeObject(forKey: sessionKey)
      forgetLists()
      forgetMusic()
      return before != nil
    }
    if now == before { return false }
    // What is kept belongs to the session before.
    if before?.token != now.token || before?.userId != now.userId { forgetLists() }
    if let before, before.userId != now.userId { forgetMusic() }
    defaults.set(now.kept, forKey: sessionKey)
    return true
  }

  // MARK: - App Lock

  /// Connect is locked with App Lock: nothing personal on the Home Screen.
  static var isPrivate: Bool { defaults?.bool(forKey: privateKey) ?? false }

  /// true when it changed.
  static func setPrivate(_ on: Bool) -> Bool {
    guard let defaults, defaults.bool(forKey: privateKey) != on else { return false }
    defaults.set(on, forKey: privateKey)
    return true
  }

  // MARK: - Readings of the phone

  /// `json`: {"account", "pressure": {"systolic", "diastolic", "pulse", "at"},
  /// "heart": {"bpm", "at"}}, or "" for none. true when it changed.
  static func setReadings(_ json: String) -> Bool {
    guard let defaults else { return false }
    let before = defaults.string(forKey: readingsKey)
    let now: String? = object(json) == nil ? nil : json
    guard now != before else { return false }
    if let now {
      defaults.set(now, forKey: readingsKey)
    } else {
      defaults.removeObject(forKey: readingsKey)
    }
    return true
  }

  /// Only the readings of the person who is signed in; nil when there are none.
  static func readings(of userId: String) -> AssistantReadings? {
    guard let json = defaults?.string(forKey: readingsKey), let kept = object(json),
      (kept["account"] as? String) == userId else {
      return nil
    }
    let pressure = kept["pressure"] as? [String: Any] ?? [:]
    let heart = kept["heart"] as? [String: Any] ?? [:]
    let readings = AssistantReadings(
      systolic: whole(pressure["systolic"]),
      diastolic: whole(pressure["diastolic"]),
      pulse: whole(pressure["pulse"]),
      bpm: whole(heart["bpm"])
    )
    return readings.hasPressure || readings.hasHeart ? readings : nil
  }

  /// A reading as a whole number; 0 for none and for nonsense.
  private static func whole(_ value: Any?) -> Int {
    guard let number = value as? NSNumber else { return 0 }
    let amount = number.doubleValue
    return amount.isFinite && amount > 0 && amount < 1000 ? Int(amount.rounded()) : 0
  }

  // MARK: - Music

  /// What a button of the Music widget can ask of the app's player.
  static let musicCommands = ["toggle", "next", "prev"]

  /// A widget and the app are two programs, and a widget cannot play
  /// anything. A Darwin notification is the one thing that gets from the
  /// first into the second while it runs. It carries no words, so every
  /// button has a name of its own.
  static func musicSignal(_ command: String) -> String {
    "com.connect.app.assistant.music." + command
  }

  /// How long the app is believed to be there after it last told its state
  /// (seconds). Playing, iOS keeps it running; paused, it is put to sleep soon.
  /// A button that gets no answer finds out sooner (musicIsDeaf).
  private static let musicTrustPlaying: TimeInterval = 3 * 60 * 60
  private static let musicTrustPaused: TimeInterval = 30 * 60

  /// A press older than this is not carried out any more (milliseconds).
  private static let musicAnswerMs = 3000

  /// nil when the app has no player right now, and when there is no App Group.
  static var music: AssistantMusic? {
    guard let defaults, let kept = defaults.dictionary(forKey: musicKey) else { return nil }
    let playing = kept["playing"] as? Bool ?? false
    let told = Date(timeIntervalSince1970: kept["at"] as? Double ?? 0)
    let until = told.addingTimeInterval(playing ? musicTrustPlaying : musicTrustPaused)
    let alive = (kept["alive"] as? Bool ?? false) && !defaults.bool(forKey: musicDeafKey) && until > Date()
    return AssistantMusic(
      song: kept["song"] as? Bool ?? false,
      title: kept["title"] as? String ?? "",
      cover: kept["cover"] as? String,
      playing: playing,
      alive: alive,
      aliveUntil: until
    )
  }

  /// When the app last told its state (seconds since 1970); 0 when it never did.
  static var musicToldAt: Double {
    defaults?.dictionary(forKey: musicKey)?["at"] as? Double ?? 0
  }

  /// `json`: {"items": [{"id", "url", "title", "cover"}], "index", "position",
  /// "playing", "alive"}, or "" when there is no player. Only what a widget
  /// draws is kept. true when a widget would look different now.
  static func setMusic(_ json: String) -> Bool {
    guard let defaults else { return false }
    let before = music?.face
    guard let state = object(json) else {
      forgetMusic()
      return before != nil
    }
    let items = state["items"] as? [Any] ?? []
    let index = (state["index"] as? NSNumber)?.intValue ?? 0
    let item: [String: Any]? = items.indices.contains(index) ? items[index] as? [String: Any] : nil
    let title = item?["title"] as? String ?? ""
    var kept: [String: Any] = [
      "song": item != nil,
      "title": String(title.prefix(200)),
      "playing": state["playing"] as? Bool ?? false,
      "alive": state["alive"] as? Bool ?? false,
      "at": Date().timeIntervalSince1970,
    ]
    if let cover = item?["cover"] as? String, cover.lowercased().hasPrefix("https://") {
      kept["cover"] = cover
    }
    defaults.set(kept, forKey: musicKey)
    // It speaks, so it hears.
    defaults.removeObject(forKey: musicDeafKey)
    return music?.face != before
  }

  /// A widget: one of its buttons was pressed. The stamp the app answers
  /// with, or nil when it cannot be told.
  static func sendMusic(_ command: String) -> Int? {
    guard let defaults, musicCommands.contains(command) else { return nil }
    let stamp = Int(Date().timeIntervalSince1970 * 1000)
    defaults.set(stamp, forKey: musicSentKey)
    // Written out before the app is told: it reads the stamp at once.
    defaults.synchronize()
    CFNotificationCenterPostNotification(
      CFNotificationCenterGetDarwinNotifyCenter(),
      CFNotificationName(musicSignal(command) as CFString),
      nil,
      nil,
      true
    )
    return stamp
  }

  /// The app: the notification of a button came in. true when it is of a
  /// press of just now that was not answered yet. iOS hands a notification
  /// that was sent while the app slept over when it wakes, which may be hours
  /// later: nobody wants the music to start then.
  static func hearMusic() -> Bool {
    guard let defaults else { return false }
    let sent = defaults.integer(forKey: musicSentKey)
    let now = Int(Date().timeIntervalSince1970 * 1000)
    guard sent > 0, abs(now - sent) <= musicAnswerMs,
      defaults.integer(forKey: musicHeardKey) != sent else {
      return false
    }
    defaults.set(sent, forKey: musicHeardKey)
    return true
  }

  /// A widget: did the app answer the press with this stamp?
  static func musicWasHeard(_ stamp: Int) -> Bool {
    defaults?.integer(forKey: musicHeardKey) == stamp
  }

  /// A widget: the app did not answer. Until it speaks again (setMusic) the
  /// Music widget is a link that opens the player.
  static func musicIsDeaf() {
    defaults?.set(true, forKey: musicDeafKey)
  }

  /// A small copy of the song's picture, in the group's folder.
  static var coverFile: URL? {
    folder?.appendingPathComponent("Library/Caches/connect-assistant-cover.jpg")
  }

  /// The address the picture in `coverFile` was made of.
  static var coverAddress: String? {
    get { defaults?.string(forKey: coverKey) }
    set { defaults?.set(newValue, forKey: coverKey) }
  }

  private static func forgetMusic() {
    guard let defaults else { return }
    for key in [musicKey, musicDeafKey, musicSentKey, musicHeardKey, coverKey] {
      defaults.removeObject(forKey: key)
    }
    if let coverFile {
      try? FileManager.default.removeItem(at: coverFile)
    }
  }

  // MARK: - The server's answers, kept

  static func kept(_ board: String) -> Data? {
    defaults?.data(forKey: keptKey(board))
  }

  /// nil takes it away. What was just kept counts as fresh.
  static func keep(_ data: Data?, as board: String) {
    guard let defaults else { return }
    guard let data else {
      defaults.removeObject(forKey: keptKey(board))
      defaults.removeObject(forKey: freshKey(board))
      return
    }
    defaults.set(data, forKey: keptKey(board))
    defaults.set(Date().timeIntervalSince1970, forKey: freshKey(board))
  }

  static func isFresh(_ board: String) -> Bool {
    guard let defaults else { return false }
    let age = Date().timeIntervalSince1970 - defaults.double(forKey: freshKey(board))
    return age >= 0 && age < freshFor
  }

  /// The next drawing asks the server again: for one answer, or for all.
  static func markStale(_ board: String? = nil) {
    guard let defaults else { return }
    for one in boards where board == nil || board == one {
      defaults.removeObject(forKey: freshKey(one))
    }
  }

  /// The lists of the session before are nobody's business now.
  private static func forgetLists() {
    guard let defaults else { return }
    for board in boards {
      defaults.removeObject(forKey: keptKey(board))
      defaults.removeObject(forKey: freshKey(board))
    }
    defaults.removeObject(forKey: modeKey(AssistantKind.ask))
  }

  // MARK: - What the Connect AI widget shows

  /// `home`, `tasks` or `updates`. All widgets of one kind show the same.
  static func mode(of widget: String) -> String {
    let mode = defaults?.string(forKey: modeKey(widget)) ?? home
    return mode == tasks || mode == updates ? mode : home
  }

  static func setMode(_ mode: String, of widget: String) {
    defaults?.set(mode == tasks || mode == updates ? mode : home, forKey: modeKey(widget))
  }
}
