import CoreNFC
import Foundation

/**
 * Tap to join a nearby Ludo game, iPhone side.
 *
 * An iPhone can only READ over NFC, never answer as a card. So it reads the
 * other phone's card (an Android phone in Ludo nearby, see
 * android/.../ludo/LudoNfc.kt) and writes its own card back:
 *   80 CA 00 00 00         -> the other phone's card, 90 00
 *   80 10 00 00 <n> <card> -> 90 00
 * iOS selects Ludo's application id by itself: it is listed in Info.plist
 * under com.apple.developer.nfc.readersession.iso7816.select-identifiers.
 * Whichever of the two phones hosts, the other one ends up with the room.
 * Two iPhones cannot tap each other.
 *
 * Reading needs Apple's "NFC Tag Reading" capability, which only apps signed
 * with a paid developer account get. Without it the scan ends at once and
 * the result says "unavailable".
 */
final class LudoNfcScan: NSObject, NFCTagReaderSessionDelegate {
  /// The scan on screen. iOS shows one NFC sheet at a time.
  private static var current: LudoNfcScan?
  private static let lock = NSLock()

  /// This iPhone has NFC (says nothing about the capability).
  static var available: Bool {
    NFCTagReaderSession.readingAvailable
  }

  private let hello: Data?
  private let prompt: String
  private let doneText: String
  private let done: ([String: Any]) -> Void
  private let queue = DispatchQueue(label: "connect.ludo.nfc")
  private var session: NFCTagReaderSession?
  private var finished = false

  /**
   * Shows the NFC sheet with `prompt`, reads the phone held against this
   * one, writes `hello` to it and calls `done` exactly once with
   * {"card": text, "written": Bool} or {"error": code}.
   */
  static func start(hello: String, prompt: String, doneText: String, done: @escaping ([String: Any]) -> Void) {
    let scan = LudoNfcScan(hello: hello, prompt: prompt, doneText: doneText, done: done)
    lock.lock()
    let old = current
    current = scan
    lock.unlock()
    old?.stop()
    scan.begin()
  }

  static func cancel() {
    lock.lock()
    let old = current
    current = nil
    lock.unlock()
    old?.stop()
  }

  private init(hello: String, prompt: String, doneText: String, done: @escaping ([String: Any]) -> Void) {
    let bytes = hello.data(using: .utf8)
    self.hello = (bytes?.isEmpty == false && (bytes?.count ?? 0) <= 240) ? bytes : nil
    self.prompt = prompt
    self.doneText = doneText
    self.done = done
    super.init()
  }

  private func begin() {
    queue.async {
      guard NFCTagReaderSession.readingAvailable,
        let session = NFCTagReaderSession(pollingOption: .iso14443, delegate: self, queue: self.queue)
      else {
        self.finish(["error": "unavailable"])
        return
      }
      session.alertMessage = self.prompt
      self.session = session
      session.begin()
    }
  }

  private func stop() {
    queue.async {
      self.session?.invalidate()
      self.finish(["error": "cancelled"])
    }
  }

  /// Runs on `queue`. Only the first result counts.
  private func finish(_ result: [String: Any]) {
    if finished { return }
    finished = true
    session = nil
    LudoNfcScan.lock.lock()
    if LudoNfcScan.current === self { LudoNfcScan.current = nil }
    LudoNfcScan.lock.unlock()
    done(result)
  }

  private func fail(_ session: NFCTagReaderSession, _ code: String, _ shown: String) {
    finish(["error": code])
    session.invalidate(errorMessage: shown)
  }

  // MARK: NFCTagReaderSessionDelegate (called on `queue`)

  func tagReaderSessionDidBecomeActive(_ session: NFCTagReaderSession) {}

  func tagReaderSession(_ session: NFCTagReaderSession, didInvalidateWithError error: Error) {
    // Also runs after an end this class asked for; `finish` ignores it then.
    let number = (error as NSError).code
    let code: String
    switch number {
    case 200: code = "cancelled"    // the person closed the sheet
    case 201: code = "timeout"      // nothing was held against the iPhone for a minute
    case 203: code = "busy"         // another NFC sheet is open
    case 1, 2: code = "unavailable" // no NFC here, or the app was signed without the capability
    default: code = "failed"
    }
    finish(["error": code, "message": error.localizedDescription])
  }

  func tagReaderSession(_ session: NFCTagReaderSession, didDetect tags: [NFCTag]) {
    guard let first = tags.first else { return }
    guard case let .iso7816(tag) = first else {
      // A phone that is not in Ludo nearby, a bank card, a sticker.
      fail(session, "not_ready", "Open Ludo, then Nearby, on the other phone and try again.")
      return
    }
    session.connect(to: first) { [weak self] error in
      guard let self = self else { return }
      if error != nil {
        self.fail(session, "lost", "Hold the two phones together a little longer.")
        return
      }
      let read = NFCISO7816APDU(
        instructionClass: 0x80, instructionCode: 0xCA, p1Parameter: 0x00, p2Parameter: 0x00,
        data: Data(), expectedResponseLength: 256)
      tag.sendCommand(apdu: read) { [weak self] data, sw1, sw2, error in
        guard let self = self else { return }
        if error != nil {
          self.fail(session, "lost", "Hold the two phones together a little longer.")
          return
        }
        guard sw1 == 0x90, sw2 == 0x00, !data.isEmpty, let card = String(data: data, encoding: .utf8) else {
          self.fail(
            session, sw1 == 0x69 ? "not_ready" : "not_connect",
            "Open Ludo, then Nearby, on the other phone and try again.")
          return
        }
        guard let hello = self.hello else {
          self.succeed(session, card, written: false)
          return
        }
        let write = NFCISO7816APDU(
          instructionClass: 0x80, instructionCode: 0x10, p1Parameter: 0x00, p2Parameter: 0x00,
          data: hello, expectedResponseLength: -1)
        tag.sendCommand(apdu: write) { [weak self] _, w1, w2, error in
          // The other phone's card is read either way; `written` tells a host
          // whether its room reached that phone.
          self?.succeed(session, card, written: error == nil && w1 == 0x90 && w2 == 0x00)
        }
      }
    }
  }

  private func succeed(_ session: NFCTagReaderSession, _ card: String, written: Bool) {
    finish(["card": card, "written": written])
    session.alertMessage = doneText
    session.invalidate()
  }
}
