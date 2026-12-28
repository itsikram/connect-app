import CallKit
import ExpoModulesCore

/**
 * The walkie-talkie with no internet (src/lib/walkieLan): the same calls,
 * events and lines as the Android module (android/.../walkie/WalkieLanModule.kt).
 * The sockets are LudoLanHub, in an instance of its own.
 */
public class ConnectWalkieLanModule: Module {
  private let hub = LudoLanHub()
  private let work = DispatchQueue(label: "connect.walkie.lan.work", qos: .userInitiated, attributes: .concurrent)
  private let calls = CXCallObserver()
  private var callTimer: DispatchSourceTimer?

  public func definition() -> ModuleDefinition {
    Name("ConnectWalkieLan")

    Events("ConnectWalkieLan")

    OnCreate {
      self.hub.sink = { [weak self] event in
        self?.sendEvent("ConnectWalkieLan", ["payload": Json.string(event)])
      }
    }

    OnDestroy {
      self.stopWatching()
      self.hub.sink = nil
      self.hub.shutdown()
    }

    // A call always wins: says once when a call starts.
    AsyncFunction("watchCalls") { (on: Bool) in
      self.stopWatching()
      guard on else { return }
      let timer = DispatchSource.makeTimerSource(queue: DispatchQueue.main)
      timer.schedule(deadline: .now(), repeating: .milliseconds(700))
      timer.setEventHandler { [weak self] in
        guard let self = self, self.calls.calls.contains(where: { !$0.hasEnded }) else { return }
        self.stopWatching()
        self.sendEvent("ConnectWalkieLan", ["payload": Json.string(["type": "call"])])
      }
      self.callTimer = timer
      timer.resume()
    }.runOnQueue(.main)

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

  private func stopWatching() {
    callTimer?.cancel()
    callTimer = nil
  }
}
