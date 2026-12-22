import AVFoundation
import CallKit
import ExpoModulesCore
import UIKit

// The iPhone's own incoming call screen (CallKit): full screen on the lock
// screen, a banner when the phone is in use. JavaScript reports a call that
// arrived over Connect's live connection; Answer and Decline come back as
// events. CallKit needs no special entitlement, so sideloaded builds can use it.
//
// Calls are identified by Connect's call id (the channel name); CallKit's UUIDs
// stay inside this file.
public final class ConnectCallKitModule: Module {
  private var provider: CXProvider?
  private var delegate: ProviderDelegate?
  private let callController = CXCallController()
  private var uuidById: [String: UUID] = [:]
  private var idByUuid: [UUID: String] = [:]
  private var answered = Set<UUID>()
  private var endingFromApp = Set<UUID>()

  public func definition() -> ModuleDefinition {
    Name("ConnectCallKit")

    Events("onAnswer", "onEnd", "onMute", "onReset")

    // CallKit may not be used in mainland China (App Store rule 5.0).
    Function("isSupported") { () -> Bool in
      Locale.current.region?.identifier != "CN"
    }

    AsyncFunction("reportIncomingCall") { (id: String, callerName: String, hasVideo: Bool, promise: Promise) in
      if self.uuidById[id] != nil {
        promise.resolve(true)
        return
      }
      let uuid = UUID()
      self.remember(uuid, id)

      let update = CXCallUpdate()
      update.remoteHandle = CXHandle(type: .generic, value: callerName.isEmpty ? "Connect" : callerName)
      update.localizedCallerName = callerName.isEmpty ? "Connect" : callerName
      update.hasVideo = hasVideo
      update.supportsHolding = false
      update.supportsGrouping = false
      update.supportsUngrouping = false
      update.supportsDTMF = false

      self.ensureProvider().reportNewIncomingCall(with: uuid, update: update) { error in
        DispatchQueue.main.async {
          if let error {
            self.forget(uuid)
            // For example: Do Not Disturb, or the caller is blocked.
            promise.reject("ERR_CALLKIT_REPORT", error.localizedDescription)
          } else {
            promise.resolve(true)
          }
        }
      }
    }.runOnQueue(.main)

    // reason: "remote" (they hung up), "unanswered" (nobody answered in time),
    // "answeredElsewhere", "declinedElsewhere", "failed".
    AsyncFunction("endCall") { (id: String, reason: String) -> Bool in
      guard let uuid = self.uuidById[id] else { return false }
      if self.answered.contains(uuid) {
        // An answered call is ended with a transaction, as the user would.
        self.endingFromApp.insert(uuid)
        let transaction = CXTransaction(action: CXEndCallAction(call: uuid))
        self.callController.request(transaction) { error in
          guard error != nil else { return }
          DispatchQueue.main.async {
            self.provider?.reportCall(with: uuid, endedAt: Date(), reason: .remoteEnded)
            self.forget(uuid)
          }
        }
      } else {
        self.provider?.reportCall(with: uuid, endedAt: Date(), reason: Self.endReason(reason))
        self.forget(uuid)
      }
      return true
    }.runOnQueue(.main)

    AsyncFunction("reportConnected") { (id: String) -> Bool in
      guard let uuid = self.uuidById[id] else { return false }
      self.provider?.reportOutgoingCall(with: uuid, connectedAt: Date())
      return true
    }.runOnQueue(.main)

    AsyncFunction("activeCallIds") { () -> [String] in
      Array(self.uuidById.keys)
    }.runOnQueue(.main)

    OnDestroy {
      DispatchQueue.main.async {
        self.provider?.invalidate()
        self.provider = nil
        self.delegate = nil
      }
    }
  }

  // MARK: - Provider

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
    let newDelegate = ProviderDelegate(owner: self)
    newProvider.setDelegate(newDelegate, queue: nil)
    provider = newProvider
    delegate = newDelegate
    return newProvider
  }

  private func remember(_ uuid: UUID, _ id: String) {
    uuidById[id] = uuid
    idByUuid[uuid] = id
  }

  private func forget(_ uuid: UUID) {
    if let id = idByUuid[uuid] { uuidById[id] = nil }
    idByUuid[uuid] = nil
    answered.remove(uuid)
    endingFromApp.remove(uuid)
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

  // MARK: - Delegate callbacks (main queue)

  fileprivate func didAnswer(_ action: CXAnswerCallAction) {
    guard let id = idByUuid[action.callUUID] else {
      action.fail()
      return
    }
    answered.insert(action.callUUID)
    // Ready the session for a call before CallKit activates it; Agora sets
    // the rest (speaker or earpiece) when it joins.
    let session = AVAudioSession.sharedInstance()
    #if compiler(>=6.2)
    try? session.setCategory(.playAndRecord, mode: .voiceChat, options: [.allowBluetoothHFP])
    #else
    try? session.setCategory(.playAndRecord, mode: .voiceChat, options: [.allowBluetooth])
    #endif
    sendEvent("onAnswer", ["id": id])
    action.fulfill()
  }

  fileprivate func didEnd(_ action: CXEndCallAction) {
    let uuid = action.callUUID
    let id = idByUuid[uuid]
    let wasAnswered = answered.contains(uuid)
    let fromApp = endingFromApp.contains(uuid)
    forget(uuid)
    action.fulfill()
    if let id, !fromApp {
      sendEvent("onEnd", ["id": id, "answered": wasAnswered])
    }
  }

  fileprivate func didMute(_ action: CXSetMutedCallAction) {
    if let id = idByUuid[action.callUUID] {
      sendEvent("onMute", ["id": id, "muted": action.isMuted])
    }
    action.fulfill()
  }

  fileprivate func didReset() {
    let ids = Array(uuidById.keys)
    uuidById.removeAll()
    idByUuid.removeAll()
    answered.removeAll()
    endingFromApp.removeAll()
    sendEvent("onReset", ["ids": ids])
  }
}

private final class ProviderDelegate: NSObject, CXProviderDelegate {
  private weak var owner: ConnectCallKitModule?

  init(owner: ConnectCallKitModule) {
    self.owner = owner
  }

  func providerDidReset(_ provider: CXProvider) {
    owner?.didReset()
  }

  func provider(_ provider: CXProvider, perform action: CXAnswerCallAction) {
    guard let owner else { return action.fail() }
    owner.didAnswer(action)
  }

  func provider(_ provider: CXProvider, perform action: CXEndCallAction) {
    guard let owner else { return action.fulfill() }
    owner.didEnd(action)
  }

  func provider(_ provider: CXProvider, perform action: CXSetMutedCallAction) {
    guard let owner else { return action.fulfill() }
    owner.didMute(action)
  }

  func provider(_ provider: CXProvider, perform action: CXSetHeldCallAction) {
    action.fail()
  }

  func provider(_ provider: CXProvider, timedOutPerforming action: CXAction) {
    action.fulfill()
  }
}
