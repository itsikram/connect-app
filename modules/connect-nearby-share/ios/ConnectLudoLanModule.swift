import ExpoModulesCore

/**
 * Ludo on the local network for JavaScript (src/lib/ludo/lan/native.ts): the
 * same calls, events and lines as the Android module
 * (android/.../ludo/LudoLanModule.kt), so iPhones and Android phones play
 * together on one Wi-Fi or hotspot with no internet. The sockets are in
 * LudoLanHub.
 *
 * Events go to JavaScript as one "ConnectLudoLan" event whose payload is a
 * JSON string with a "type": open, line, close.
 *
 * Tap to join: nfcState, nfcScan and nfcCancel (LudoNfc.swift).
 *
 * listen, stopListening, send and close do their work right here, on the one
 * queue Expo runs these calls on, so they take effect in the order
 * JavaScript called them. None of them waits for the network; connect and
 * scan do, so they move to their own queue.
 */
public class ConnectLudoLanModule: Module {
  private let hub = LudoLanHub()
  private let work = DispatchQueue(label: "connect.ludo.lan.work", qos: .userInitiated, attributes: .concurrent)

  public func definition() -> ModuleDefinition {
    Name("ConnectLudoLan")

    Events("ConnectLudoLan")

    OnCreate {
      self.hub.sink = { [weak self] event in
        self?.sendEvent("ConnectLudoLan", ["payload": Json.string(event)])
      }
    }

    OnDestroy {
      self.hub.sink = nil
      self.hub.shutdown()
    }

    AsyncFunction("listen") { (port: Int, promise: Promise) in
      do {
        let bound = try self.hub.listen(port: port)
        promise.resolve(bound)
      } catch {
        promise.reject("listen_failed", "\(error)")
      }
    }

    AsyncFunction("stopListening") {
      self.hub.stopListening()
    }

    AsyncFunction("connect") { (ip: String, port: Int, timeoutMs: Int, promise: Promise) in
      self.work.async {
        do {
          try self.hub.connect(ip: ip, port: port, timeoutMs: timeoutMs) { id in
            promise.resolve(id)
          }
        } catch {
          promise.reject("connect_failed", "\(error)")
        }
      }
    }

    AsyncFunction("send") { (conn: String, text: String, promise: Promise) in
      self.hub.send(conn, text) { ok in
        promise.resolve(ok)
      }
    }

    AsyncFunction("close") { (conn: String) in
      self.hub.close(conn)
    }

    AsyncFunction("scan") { (ips: [String], port: Int, hello: String, timeoutMs: Int, promise: Promise) in
      self.work.async {
        promise.resolve(self.hub.scan(ips: ips, port: port, hello: hello, timeoutMs: timeoutMs))
      }
    }

    // ------------------------------------------------ tap to join (NFC)
    // An iPhone only reads (LudoNfc.swift): there is no card to set and no
    // reader to leave on, so JavaScript asks for one scan at a time.

    AsyncFunction("nfcState") { () -> String in
      let has = LudoNfcScan.available
      return Json.string(["supported": has, "enabled": has, "hce": false, "scan": true, "reading": false])
    }

    AsyncFunction("nfcScan") { (hello: String, prompt: String, doneText: String, promise: Promise) in
      LudoNfcScan.start(hello: hello, prompt: prompt, doneText: doneText) { result in
        promise.resolve(Json.string(result))
      }
    }

    AsyncFunction("nfcCancel") {
      LudoNfcScan.cancel()
    }
  }
}
