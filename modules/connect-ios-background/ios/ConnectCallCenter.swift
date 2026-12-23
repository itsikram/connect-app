import AVFoundation
import CallKit
import Foundation

// The one CallKit provider of the app, and the calls it shows.
//
// Two things report calls to it:
//   - JavaScript (ConnectCallKitModule), for a call that arrived over Connect's
//     live connection while the app was running;
//   - an Apple call push (ConnectVoipPush), which also arrives when the app is
//     closed. iOS then starts the app in the background and gives it a few
//     seconds to show the call, long before JavaScript has loaded.
// So this object lives outside the JavaScript runtime. A call from a push is
// remembered here with what the user did to it (answered, declined), and
// JavaScript reads that when it has started (takePushedCalls).
//
// Calls are identified by Connect's call id (the channel name); CallKit's UUIDs
// stay inside this file. Everything here runs on the main queue.
final class ConnectCallCenter: NSObject, CXProviderDelegate {
  static let shared = ConnectCallCenter()

  private struct Call {
    let id: String
    let uuid: UUID
    var state: String // "ringing" or "answered"
    var info: [String: String] // what the push said; empty for a call JavaScript reported
    var fromPush: Bool
    var endingFromApp: Bool
  }

  /// Sends an event to JavaScript. Set by ConnectCallKitModule while it lives.
  var emit: ((String, [String: Any]) -> Void)?

  private var provider: CXProvider?
  private let callController = CXCallController()
  private var calls: [String: Call] = [:]
  private var idByUuid: [UUID: String] = [:]
  /// Calls from a push that the user declined, kept until JavaScript has read them.
  private var declinedPushed: [[String: Any]] = []

  /// Seconds a call from a push rings when the push does not say.
  private static let defaultRingSeconds: TimeInterval = 60
  /// Extra seconds before a call from a push stops ringing by itself: the
  /// server normally ends it first.
  private static let ringGraceSeconds: TimeInterval = 5

  // MARK: - Reporting

  func has(_ id: String) -> Bool {
    calls[id] != nil
  }

  var activeIds: [String] {
    Array(calls.keys)
  }

  /// Shows the iPhone's incoming call screen. The error says why iOS refused
  /// (Do Not Disturb, a blocked caller). A call that is already shown is
  /// reported again under its own UUID, which CallKit answers with an error and
  /// no second screen; that error is not passed on.
  func reportIncoming(
    id: String,
    callerName: String,
    hasVideo: Bool,
    info: [String: String] = [:],
    fromPush: Bool = false,
    completion: @escaping (Error?) -> Void
  ) {
    let known = calls[id]
    let uuid = known?.uuid ?? UUID()
    if known == nil {
      calls[id] = Call(id: id, uuid: uuid, state: "ringing", info: info, fromPush: fromPush, endingFromApp: false)
      idByUuid[uuid] = id
    }

    let name = callerName.isEmpty ? "Connect" : callerName
    let update = CXCallUpdate()
    update.remoteHandle = CXHandle(type: .generic, value: name)
    update.localizedCallerName = name
    update.hasVideo = hasVideo
    update.supportsHolding = false
    update.supportsGrouping = false
    update.supportsUngrouping = false
    update.supportsDTMF = false

    ensureProvider().reportNewIncomingCall(with: uuid, update: update) { error in
      DispatchQueue.main.async {
        if known != nil {
          completion(nil)
          return
        }
        if error != nil {
          self.forget(uuid)
        }
        completion(error)
      }
    }
  }

  /// An Apple call push. iOS demands that every such push shows a call, so one
  /// is always reported, even for a push that makes no sense; that call is then
  /// closed at once. (A push for a call that is over does not arrive: the
  /// server tells Apple to drop it after the ring time.) `completion` is PushKit's.
  func reportPushed(_ payload: [AnyHashable: Any], completion: @escaping () -> Void) {
    var info: [String: String] = [:]
    for (rawKey, value) in payload {
      guard let key = rawKey as? String, key != "aps" else { continue }
      if let text = value as? String {
        info[key] = text
      } else if let number = value as? NSNumber {
        info[key] = number.stringValue
      }
    }

    let channel = info["channelName"] ?? ""
    let valid = !channel.isEmpty && info["type"] == "incoming_call"
    let id = valid ? channel : "push-\(UUID().uuidString)"
    let ringSeconds = Double(info["ringSeconds"] ?? "") ?? Self.defaultRingSeconds
    let wasKnown = calls[id] != nil

    reportIncoming(
      id: id,
      callerName: info["callerName"] ?? "",
      hasVideo: info["isAudio"] != "true",
      info: info,
      fromPush: true
    ) { error in
      completion()
      guard error == nil, !wasKnown else { return }
      if !valid {
        _ = self.end(id: id, reason: "unanswered")
        return
      }
      self.emit?("onPushedCall", self.record(id: id, state: "ringing", info: info))
      self.stopRinging(id, after: max(5, ringSeconds) + Self.ringGraceSeconds)
    }
  }

  /// reason: "remote" (they hung up), "unanswered" (nobody answered in time),
  /// "answeredElsewhere", "declinedElsewhere", "failed".
  func end(id: String, reason: String) -> Bool {
    guard let call = calls[id] else { return false }
    let uuid = call.uuid
    if call.state == "answered" {
      // An answered call is ended with a transaction, as the user would.
      calls[id]?.endingFromApp = true
      let transaction = CXTransaction(action: CXEndCallAction(call: uuid))
      callController.request(transaction) { error in
        guard error != nil else { return }
        DispatchQueue.main.async {
          self.provider?.reportCall(with: uuid, endedAt: Date(), reason: .remoteEnded)
          self.forget(uuid)
        }
      }
    } else {
      provider?.reportCall(with: uuid, endedAt: Date(), reason: Self.endReason(reason))
      forget(uuid)
    }
    return true
  }

  func reportConnected(id: String) -> Bool {
    guard let call = calls[id] else { return false }
    provider?.reportOutgoingCall(with: call.uuid, connectedAt: Date())
    return true
  }

  /// The calls that came from a push: still ringing, answered, or declined
  /// before JavaScript could be told. Declined ones are returned once.
  func takePushedCalls() -> [[String: Any]] {
    var list = declinedPushed
    declinedPushed.removeAll()
    for call in calls.values where call.fromPush {
      list.append(record(id: call.id, state: call.state, info: call.info))
    }
    return list
  }

  // MARK: - Private

  private func record(id: String, state: String, info: [String: String]) -> [String: Any] {
    var body: [String: Any] = [:]
    for (key, value) in info {
      body[key] = value
    }
    body["id"] = id
    body["state"] = state
    return body
  }

  private func stopRinging(_ id: String, after seconds: TimeInterval) {
    DispatchQueue.main.asyncAfter(deadline: .now() + seconds) { [weak self] in
      guard let self, let call = self.calls[id], call.fromPush, call.state == "ringing" else { return }
      self.provider?.reportCall(with: call.uuid, endedAt: Date(), reason: .unanswered)
      self.forget(call.uuid)
      self.emit?("onPushedCallTimeout", ["id": id])
    }
  }

  private func ensureProvider() -> CXProvider {
    if let provider { return provider }
    let config = CXProviderConfiguration()
    config.supportsVideo = true
    config.maximumCallGroups = 1
    config.maximumCallsPerCallGroup = 1
    config.supportedHandleTypes = [.generic]
    // Calling back from the Phone app's Recents is not supported.
    config.includesCallsInRecents = false

    let newProvider = CXProvider(configuration: config)
    newProvider.setDelegate(self, queue: nil)
    provider = newProvider
    return newProvider
  }

  private func forget(_ uuid: UUID) {
    if let id = idByUuid[uuid] {
      calls[id] = nil
    }
    idByUuid[uuid] = nil
  }

  private static func endReason(_ reason: String) -> CXCallEndedReason {
    switch reason {
    case "unanswered": return .unanswered
    case "answeredElsewhere": return .answeredElsewhere
    case "declinedElsewhere": return .declinedElsewhere
    case "failed": return .failed
    default: return .remoteEnded
    }
  }

  // MARK: - CXProviderDelegate (main queue)

  func providerDidReset(_ provider: CXProvider) {
    let ids = Array(calls.keys)
    calls.removeAll()
    idByUuid.removeAll()
    emit?("onReset", ["ids": ids])
  }

  func provider(_ provider: CXProvider, perform action: CXAnswerCallAction) {
    guard let id = idByUuid[action.callUUID] else {
      action.fail()
      return
    }
    calls[id]?.state = "answered"
    // Ready the session for a call before CallKit activates it; Agora sets
    // the rest (speaker or earpiece) when it joins.
    let session = AVAudioSession.sharedInstance()
    #if compiler(>=6.2)
    try? session.setCategory(.playAndRecord, mode: .voiceChat, options: [.allowBluetoothHFP])
    #else
    try? session.setCategory(.playAndRecord, mode: .voiceChat, options: [.allowBluetooth])
    #endif
    emit?("onAnswer", ["id": id])
    action.fulfill()
  }

  func provider(_ provider: CXProvider, perform action: CXEndCallAction) {
    let uuid = action.callUUID
    guard let id = idByUuid[uuid], let call = calls[id] else {
      action.fulfill()
      return
    }
    let wasAnswered = call.state == "answered"
    forget(uuid)
    action.fulfill()
    if call.endingFromApp { return }
    if call.fromPush && !wasAnswered {
      declinedPushed.append(record(id: id, state: "declined", info: call.info))
      if declinedPushed.count > 10 {
        declinedPushed.removeFirst(declinedPushed.count - 10)
      }
    }
    emit?("onEnd", ["id": id, "answered": wasAnswered])
  }

  func provider(_ provider: CXProvider, perform action: CXSetMutedCallAction) {
    if let id = idByUuid[action.callUUID] {
      emit?("onMute", ["id": id, "muted": action.isMuted])
    }
    action.fulfill()
  }

  func provider(_ provider: CXProvider, perform action: CXSetHeldCallAction) {
    action.fail()
  }

  func provider(_ provider: CXProvider, timedOutPerforming action: CXAction) {
    action.fulfill()
  }
}
