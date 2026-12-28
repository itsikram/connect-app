import Foundation
import ImageIO
import UIKit

// What the widgets show without the app: the open tasks, the newest
// notifications and notes, today's health numbers, the Ludo games and
// invitations, straight from the server with the session the app saved
// (AssistantStore.swift). Android does the same in AssistantData.kt and
// AssistantBoards.kt.
//
// The last answer of each is kept in the App Group, so a widget can be drawn
// at once and still shows something without internet. A kept answer names the
// person it belongs to: after another sign-in it is not shown again.

/// Why a widget shows a line of words where its content would be.
enum AssistantNotice {
  /// Nobody is signed in, or the app could not tell (no App Group).
  case signIn
  /// Connect is locked with App Lock: only the widget's name and icon.
  case locked
  /// The server could not be reached, and nothing is kept.
  case offline
  /// Not asked yet: the widget gallery, and the moment before the first answer.
  case loading
}

/// One line of the tasks or of the notifications.
struct AssistantItem: Codable, Identifiable {
  let id: String
  let text: String
  /// A notification nobody has seen yet.
  let marked: Bool
}

/// `count`: open tasks, or unseen notifications; there may be more than `items`.
struct AssistantPage: Codable {
  var items: [AssistantItem]
  var count: Int
}

/// `title` or `text` may be empty, not both.
struct AssistantNote: Codable, Identifiable {
  let id: String
  let title: String
  let text: String
}

struct AssistantHealth: Codable {
  /// false: the person has made no plan yet, and there are no numbers.
  var plan = false
  /// 0 to 100; -1 when the server gave none.
  var score = -1
  var calories = 0.0
  var caloriesTarget = 0.0
  var burned = 0.0
  var waterMl = 0.0
  var waterTarget = 0.0
  var steps = 0.0
  var stepTarget = 0.0
  var sleep = 0.0
  var sleepTarget = 0.0
  var streak = 0
  var weight = 0.0
}

struct AssistantLudo: Codable {
  struct Invite: Codable, Identifiable {
    let game: String
    /// The seat that is kept free, 0 to 3.
    let slot: Int
    let name: String

    var id: String { "invite-" + game }
  }

  struct Game: Codable, Identifiable {
    /// "": an id that may not travel in a link; the tap then opens Ludo's own list.
    let game: String
    /// The other players.
    let names: String
    let started: Bool
    let paused: Bool
    let turn: Bool
    /// Its place in the server's list: two games may have the same players.
    let place: Int

    var id: String { "game-\(place)" }
  }

  var invites: [Invite]
  var games: [Game]
}

enum AssistantData {
  /// A widget asks for a new timeline after this long, never sooner (seconds).
  static let reloadAfter: TimeInterval = 30 * 60

  private static let keptItems = 30
  private static let keptNotes = 30
  private static let keptGames = 20

  /// May the widgets show this person's own things?
  enum Access {
    case open(AssistantSession)
    case signedOut
    case locked
  }

  static var access: Access {
    guard let session = AssistantShared.session else { return .signedOut }
    return AssistantShared.isPrivate ? .locked : .open(session)
  }

  // MARK: - Asking the server

  /// Asks the server for `board` (AssistantShared.tasks, .notes, ...) unless
  /// what is kept was asked for a moment ago. Why it failed, or nil. What is
  /// kept stays as it is when the server cannot be reached.
  static func refresh(_ board: String) async -> AssistantNotice? {
    guard case .open(let session) = access else { return nil }
    if AssistantShared.isFresh(board), AssistantShared.kept(board) != nil { return nil }
    do {
      switch board {
      case AssistantShared.tasks:
        let list = try await AssistantServer.send("GET", "/tasks", session: session)
        write(tasks(list), as: board, session: session)
      case AssistantShared.updates:
        let bell = try await AssistantServer.send("GET", "/notification?limit=20", session: session)
        write(updates(bell), as: board, session: session)
      case AssistantShared.notes:
        let list = try await AssistantServer.send("GET", "/notes", session: session)
        write(notes(list), as: board, session: session)
      case AssistantShared.health:
        let today = try await AssistantServer.send("GET", "/fitness/dashboard", session: session)
        write(health(today), as: board, session: session)
      case AssistantShared.ludo:
        let games = try await AssistantServer.send("GET", "/ludo/my-games", session: session)
        // Without the invitations the games are still worth showing.
        let bell = try? await AssistantServer.send("GET", "/notification?limit=50", session: session, wait: 5)
        write(ludo(games: games, bell: bell, me: session.userId), as: board, session: session)
      default:
        break
      }
      return nil
    } catch AssistantServer.Failure.signedOut {
      // The session ended: what is kept is shown to nobody any more.
      AssistantShared.keep(nil, as: board)
      return .signIn
    } catch {
      return .offline
    }
  }

  // MARK: - What is kept

  private struct Kept<Value: Codable>: Codable {
    /// The person it belongs to.
    let owner: String
    let value: Value
  }

  /// The kept answer of `board`, when it belongs to `session`.
  static func read<Value: Codable>(_ board: String, session: AssistantSession) -> Value? {
    guard let data = AssistantShared.kept(board),
      let kept = try? JSONDecoder().decode(Kept<Value>.self, from: data),
      kept.owner == session.userId else {
      return nil
    }
    return kept.value
  }

  /// Not when someone else signed in while the server was answering.
  private static func write<Value: Codable>(_ value: Value, as board: String, session: AssistantSession) {
    guard AssistantShared.session == session,
      let data = try? JSONEncoder().encode(Kept(owner: session.userId, value: value)) else {
      return
    }
    AssistantShared.keep(data, as: board)
  }

  // MARK: - What the buttons change

  /// A task is done: the server is told, then it leaves the kept list. When
  /// the server cannot be reached the task stays, so the widget tells no lie.
  static func finishTask(_ id: String) async {
    guard case .open(let session) = access, !id.isEmpty else { return }
    let path = "/tasks/" + (id.addingPercentEncoding(withAllowedCharacters: .alphanumerics) ?? "")
    let answer = try? await AssistantServer.send("PUT", path, body: ["completed": true], session: session)
    guard answer != nil else { return }
    let kept: AssistantPage? = read(AssistantShared.tasks, session: session)
    guard var page = kept else { return }
    let left = page.items.filter { $0.id != id }
    guard left.count != page.items.count else { return }
    page.count = max(left.count, page.count - 1)
    page.items = left
    write(page, as: AssistantShared.tasks, session: session)
  }

  /// A glass of water more.
  static func addWater(_ ml: Int) async {
    guard case .open(let session) = access else { return }
    let answer = try? await AssistantServer.send("PUT", "/fitness/daily", body: ["addWaterMl": ml], session: session)
    guard let answer else { return }
    let kept: AssistantHealth? = read(AssistantShared.health, session: session)
    if var health = kept {
      let daily = Read.object(Read.object(answer)["daily"])
      health.waterMl = daily["waterMl"] == nil ? health.waterMl + Double(ml) : Read.number(daily["waterMl"])
      write(health, as: AssistantShared.health, session: session)
    }
    // The score changes with the water: the next drawing asks the server again.
    AssistantShared.markStale(AssistantShared.health)
  }

  // MARK: - Reading the answers

  /// The tasks that are not done, the ones with a time first, soonest first.
  private static func tasks(_ answer: Any) -> AssistantPage {
    var waiting: [(time: String, item: AssistantItem)] = []
    for row in Read.list(Read.object(answer)["tasks"]) {
      let task = Read.object(row)
      let id = Read.id(task)
      let text = Read.line(Read.text(task["text"]))
      if Read.flag(task["completed"]) || id.isEmpty || text.isEmpty { continue }
      // ISO times sort as text; "~" puts the ones without a time after them.
      let time = Read.text(task["taskTime"])
      let item = AssistantItem(id: id, text: Read.cut(text, 200), marked: false)
      waiting.append((time: time.isEmpty ? "~" : time, item: item))
    }
    let sorted = waiting.enumerated().sorted { first, second in
      first.element.time == second.element.time
        ? first.offset < second.offset
        : first.element.time < second.element.time
    }
    return AssistantPage(items: sorted.prefix(keptItems).map { $0.element.item }, count: sorted.count)
  }

  /// The notifications of an answer: a bare list, or wrapped by older servers.
  private static func bellRows(_ answer: Any?) -> [[String: Any]] {
    if let list = answer as? [Any] {
      return list.compactMap { $0 as? [String: Any] }
    }
    let wrapped = Read.object(answer)
    var rows = Read.list(wrapped["notifications"])
    if rows.isEmpty { rows = Read.list(wrapped["data"]) }
    return rows.compactMap { $0 as? [String: Any] }
  }

  /// Reading them here marks nothing as seen: nothing is sent back.
  private static func updates(_ answer: Any) -> AssistantPage {
    var items: [AssistantItem] = []
    var unseen = 0
    for (place, row) in bellRows(answer).enumerated() {
      var words = Read.line(Read.text(row["text"]))
      if words.isEmpty { words = Read.line(Read.text(row["title"])) }
      if words.isEmpty || words == "null" { continue }
      let marked = !Read.flag(row["isSeen"])
      if marked { unseen += 1 }
      let id = Read.id(row)
      items.append(AssistantItem(id: id.isEmpty ? "row-\(place)" : id, text: Read.cut(words, 200), marked: marked))
    }
    return AssistantPage(items: Array(items.prefix(keptItems)), count: unseen)
  }

  /// The newest notes; the server sends them newest first, all of them.
  private static func notes(_ answer: Any) -> [AssistantNote] {
    var notes: [AssistantNote] = []
    for row in Read.list(Read.object(answer)["notes"]) {
      if notes.count >= keptNotes { break }
      let note = Read.object(row)
      let id = Read.id(note)
      // An id that may not travel in a link could not be opened by a tap.
      guard AssistantLink.isPart(id) else { continue }
      let title = Read.cut(Read.line(Read.text(note["title"])), 120)
      let text = Read.cut(Read.line(Read.cut(Read.text(note["content"]), 600)), 200)
      notes.append(AssistantNote(id: id, title: title, text: text))
    }
    return notes
  }

  private static func health(_ answer: Any) -> AssistantHealth {
    let today = Read.object(answer)
    var health = AssistantHealth()
    guard let profile = today["profile"] as? [String: Any] else { return health }
    let totals = Read.object(today["totals"])
    let habits = Read.object(today["habits"])
    health.plan = true
    // The score is a number in a little object; older servers sent the number alone.
    if let score = today["score"] as? [String: Any] {
      health.score = score["score"] == nil ? -1 : Int(Read.number(score["score"]).rounded())
    } else if today["score"] is NSNumber {
      health.score = Int(Read.number(today["score"]).rounded())
    }
    health.score = health.score < 0 ? -1 : min(health.score, 100)
    health.calories = Read.number(totals["calories"])
    health.caloriesTarget = Read.number(profile["targetCalories"])
    health.burned = Read.number(Read.object(today["burn"])["caloriesBurned"])
    health.waterMl = Read.number(habits["waterMl"])
    health.waterTarget = Read.number(profile["waterTargetMl"])
    health.steps = Read.number(habits["steps"])
    health.stepTarget = Read.number(profile["stepTarget"])
    health.sleep = Read.number(habits["sleepHours"])
    health.sleepTarget = Read.number(profile["sleepTargetHours"])
    // Days in a row: a number, or a little object with the number in it.
    if let streak = today["streak"] as? [String: Any] {
      for name in ["current", "days", "count", "streak", "value"] where streak[name] is NSNumber {
        health.streak = Int(Read.number(streak[name]).rounded())
        break
      }
    } else {
      health.streak = Int(Read.number(today["streak"]).rounded())
    }
    let weight = Read.number(today["currentWeightKg"])
    health.weight = weight > 0 ? weight : Read.number(profile["weightKg"])
    return health
  }

  /// `bell`: the newest notifications, where the invitations are; nil when
  /// they could not be loaded. `me`: my profile id, to tell whose turn it is.
  private static func ludo(games answer: Any, bell: Any?, me: String) -> AssistantLudo {
    var games: [AssistantLudo.Game] = []
    for (place, row) in Read.list(Read.object(answer)["games"]).enumerated() {
      if games.count >= keptGames { break }
      let game = Read.object(row)
      if Read.flag(game["gameEnded"]) { continue }
      var names: [String] = []
      var seat = -1
      for (index, one) in Read.list(game["players"]).enumerated() {
        let player = Read.object(one)
        // The profile is a little object, its id alone, or nothing for the computer.
        let profile = player["profileId"] as? [String: Any]
        let who = profile.map { Read.id($0) } ?? Read.text(player["profileId"])
        if !me.isEmpty && who == me {
          seat = index
          continue
        }
        var name = Read.line(Read.text(player["name"]))
        if name.isEmpty { name = Read.line(Read.text(profile?["fullName"])) }
        if !name.isEmpty { names.append(Read.cut(name, 24)) }
      }
      let started = Read.flag(game["gameStarted"])
      let paused = Read.flag(game["paused"])
      let current = game["currentPlayer"] is NSNumber ? Int(Read.number(game["currentPlayer"])) : -1
      let id = Read.text(game["gameId"])
      games.append(AssistantLudo.Game(
        game: AssistantLink.isPart(id) ? id : "",
        names: names.joined(separator: ", "),
        started: started,
        paused: paused,
        turn: started && !paused && seat >= 0 && current == seat,
        place: place
      ))
    }
    // My turn first: that is what the widget is looked at for.
    let mine = games.filter { $0.turn } + games.filter { !$0.turn }

    var invites: [AssistantLudo.Invite] = []
    for row in bellRows(bell) where Read.text(row["type"]) == "ludo_invite" {
      // The details come as an object, or as the text of one.
      var data = row["data"] as? [String: Any] ?? [:]
      if let text = row["data"] as? String { data = AssistantShared.object(text) ?? [:] }
      let game = Read.text(data["gameId"])
      let slot = data["slotIndex"] is NSNumber ? Int(Read.number(data["slotIndex"])) : -1
      guard AssistantLink.isPart(game), slot >= 0, slot <= 3,
        !invites.contains(where: { $0.game == game }) else {
        continue
      }
      var name = Read.line(Read.text(data["inviterName"]))
      if name.isEmpty { name = Read.line(Read.text(data["name"])) }
      invites.append(AssistantLudo.Invite(game: game, slot: slot, name: Read.cut(name, 40)))
    }
    return AssistantLudo(invites: invites, games: mine)
  }

  // MARK: - The picture of the song

  /// A small copy of the song's picture, kept in the group's folder until the
  /// next song. Only from an https address, and only a picture of a sane size:
  /// a widget may use little memory. nil: the widget draws the music icon.
  static func cover(_ address: String?) async -> UIImage? {
    guard let address, let url = URL(string: address), url.scheme?.lowercased() == "https",
      let file = AssistantShared.coverFile else {
      return nil
    }
    if AssistantShared.coverAddress == address, let kept = UIImage(contentsOfFile: file.path) {
      return kept
    }
    guard let data = await AssistantServer.picture(url), let small = thumbnail(data),
      let jpeg = small.jpegData(compressionQuality: 0.8) else {
      return nil
    }
    try? FileManager.default.createDirectory(
      at: file.deletingLastPathComponent(), withIntermediateDirectories: true)
    guard (try? jpeg.write(to: file, options: .atomic)) != nil else { return small }
    AssistantShared.coverAddress = address
    return small
  }

  /// At most 240 pixels wide and high, and decoded at that size.
  private static func thumbnail(_ data: Data) -> UIImage? {
    let options: [CFString: Any] = [
      kCGImageSourceCreateThumbnailFromImageAlways: true,
      kCGImageSourceCreateThumbnailWithTransform: true,
      kCGImageSourceThumbnailMaxPixelSize: 240,
    ]
    guard let source = CGImageSourceCreateWithData(data as CFData, nil),
      let image = CGImageSourceCreateThumbnailAtIndex(source, 0, options as CFDictionary) else {
      return nil
    }
    return UIImage(cgImage: image)
  }
}

// MARK: - The server

enum AssistantServer {
  enum Failure: Error {
    /// 401 or 403: the session ended.
    case signedOut
    /// No internet, no answer in time, or an answer that is no use.
    case offline
  }

  /// Keeps nothing on the disk: no cookies, no copies of the answers.
  private static let connection: URLSession = {
    let configuration = URLSessionConfiguration.ephemeral
    configuration.timeoutIntervalForRequest = 8
    configuration.timeoutIntervalForResource = 12
    configuration.waitsForConnectivity = false
    return URLSession(configuration: configuration)
  }()

  /// The answer as JSON. `path` starts with "/" and comes after the session's
  /// "/api". The token goes in the Authorization header as it is.
  static func send(
    _ method: String,
    _ path: String,
    body: [String: Any]? = nil,
    session: AssistantSession,
    wait: TimeInterval = 8
  ) async throws -> Any {
    guard let url = URL(string: session.api + path) else { throw Failure.offline }
    var request = URLRequest(url: url)
    request.httpMethod = method
    request.timeoutInterval = wait
    request.cachePolicy = .reloadIgnoringLocalCacheData
    request.setValue(session.token, forHTTPHeaderField: "Authorization")
    request.setValue("application/json", forHTTPHeaderField: "Accept")
    if let body {
      request.setValue("application/json", forHTTPHeaderField: "Content-Type")
      request.httpBody = try? JSONSerialization.data(withJSONObject: body)
    }
    guard let (data, response) = try? await connection.data(for: request) else {
      throw Failure.offline
    }
    let code = (response as? HTTPURLResponse)?.statusCode ?? 0
    if code == 401 || code == 403 { throw Failure.signedOut }
    guard code >= 200, code <= 299 else { throw Failure.offline }
    // Taken, with nothing to say about it.
    if data.isEmpty { return NSNull() }
    guard let json = try? JSONSerialization.jsonObject(with: data) else { throw Failure.offline }
    return json
  }

  /// The bytes of a picture; nil when it is not there or too big to be one.
  static func picture(_ url: URL) async -> Data? {
    var request = URLRequest(url: url)
    request.timeoutInterval = 6
    guard let (data, response) = try? await connection.data(for: request),
      (response as? HTTPURLResponse)?.statusCode == 200,
      data.count <= 3_000_000 else {
      return nil
    }
    return data
  }
}

// MARK: - Careful reading

/// The server's JSON, read without trusting it: a missing or odd value is
/// empty, zero or false.
private enum Read {
  static func object(_ value: Any?) -> [String: Any] {
    value as? [String: Any] ?? [:]
  }

  static func list(_ value: Any?) -> [Any] {
    value as? [Any] ?? []
  }

  static func text(_ value: Any?) -> String {
    if let text = value as? String { return text }
    if let number = value as? NSNumber { return number.stringValue }
    return ""
  }

  static func number(_ value: Any?) -> Double {
    var number = 0.0
    if let given = value as? NSNumber {
      number = given.doubleValue
    } else if let given = value as? String {
      number = Double(given) ?? 0
    }
    // Far beyond any number of a day, and safe to make a whole number of.
    return number.isFinite ? max(-1_000_000_000, min(number, 1_000_000_000)) : 0
  }

  static func flag(_ value: Any?) -> Bool {
    if let given = value as? NSNumber { return given.boolValue }
    if let given = value as? String { return given == "true" }
    return false
  }

  /// Every row has both "_id" and "id", with the same value.
  static func id(_ row: [String: Any]) -> String {
    let id = text(row["_id"])
    return id.isEmpty ? text(row["id"]) : id
  }

  /// One line of plain text: no tags, no line breaks.
  static func line(_ text: String) -> String {
    text
      .replacingOccurrences(of: "<[^>]{0,200}>", with: " ", options: .regularExpression)
      .replacingOccurrences(of: "&nbsp;", with: " ")
      .replacingOccurrences(of: "&amp;", with: "&")
      .replacingOccurrences(of: "&lt;", with: "<")
      .replacingOccurrences(of: "&gt;", with: ">")
      .replacingOccurrences(of: "&quot;", with: "\"")
      .replacingOccurrences(of: "&#39;", with: "'")
      .replacingOccurrences(of: "\\s+", with: " ", options: .regularExpression)
      .trimmingCharacters(in: .whitespacesAndNewlines)
  }

  static func cut(_ text: String, _ length: Int) -> String {
    String(text.prefix(length))
  }
}
