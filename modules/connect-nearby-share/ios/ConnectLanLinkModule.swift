import CryptoKit
import ExpoModulesCore

/**
 * Connect without internet (src/lib/lan): chat, calls and the walkie-talkie
 * between phones on one Wi-Fi or hotspot. The same calls, events and lines as
 * the Android module (android/.../lan/LanLinkModule.kt), except keepAlive: iOS
 * stops an app that is off the screen, so an iPhone is reachable while Connect
 * is open. The sockets are LudoLanHub, in an instance of its own.
 */
public class ConnectLanLinkModule: Module {
  private let hub = LudoLanHub()
  private let work = DispatchQueue(label: "connect.lan.link.work", qos: .userInitiated, attributes: .concurrent)

  public func definition() -> ModuleDefinition {
    Name("ConnectLanLink")

    Events("ConnectLanLink")

    OnCreate {
      self.hub.sink = { [weak self] event in
        self?.sendEvent("ConnectLanLink", ["payload": Json.string(event)])
      }
    }

    OnDestroy {
      self.hub.sink = nil
      self.hub.shutdown()
    }

    // Base64 in and out; empty when the other key is no real one.
    Function("x25519") { (secret: String, open: String) -> String in
      guard
        let secretBytes = Data(base64Encoded: secret), let openBytes = Data(base64Encoded: open),
        let mine = try? Curve25519.KeyAgreement.PrivateKey(rawRepresentation: secretBytes),
        let theirs = try? Curve25519.KeyAgreement.PublicKey(rawRepresentation: openBytes),
        let shared = try? mine.sharedSecretFromKeyAgreement(with: theirs)
      else { return "" }
      return shared.withUnsafeBytes { Data($0) }.base64EncodedString()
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
  }
}
