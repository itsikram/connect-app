import AVFoundation
import CallKit
import ExpoModulesCore
import UIKit

// Keeps Connect running while it is in the background, so its live connection
// to the server stays open and messages and calls still arrive.
//
// Only for builds that cannot get Apple push notifications (sideloaded with a
// free Apple ID). iOS lets an app run in the background while it plays audio
// (UIBackgroundModes "audio"), so this plays silence, mixed with other apps so
// it never stops their music. While a call is in progress it leaves the audio
// session to the call, and afterwards it sets the session back and restarts.
// It also restarts when other audio code changes the session.
public final class ConnectKeepAliveModule: Module {
  private var wanted = false
  private var inBackground = false
  /// A Connect call is in progress (the app says so: its call engine does not use CallKit).
  private var appInCall = false
  /// Phone calls, FaceTime and Connect calls on the iPhone's call screen.
  private let callObserver = CXCallObserver()
  private var callWatcher: CallWatcher?
  private var player: AVAudioPlayer?
  private var timer: Timer?
  private var observers: [NSObjectProtocol] = []
  private var restarts = 0

  public func definition() -> ModuleDefinition {
    Name("ConnectKeepAlive")

    Function("setEnabled") { (enabled: Bool) in
      DispatchQueue.main.async {
        self.wanted = enabled
        self.update()
      }
    }

    Function("setInCall") { (busy: Bool) in
      DispatchQueue.main.async {
        self.appInCall = busy
        if !busy { self.check() }
      }
    }

    AsyncFunction("getState") { () -> [String: Any] in
      let session = AVAudioSession.sharedInstance()
      return [
        "enabled": self.wanted,
        "inBackground": self.inBackground,
        "playing": self.player?.isPlaying ?? false,
        "category": session.category.rawValue,
        "inCall": self.callInProgress,
        "restarts": self.restarts,
      ]
    }.runOnQueue(.main)

    OnCreate { [weak self] in
      DispatchQueue.main.async { [weak self] in
        guard let self else { return }
        self.inBackground = UIApplication.shared.applicationState == .background
        self.observeAudioSession()
        let watcher = CallWatcher { [weak self] ended in
          // A call ended: the session may still be set up for it.
          if ended { DispatchQueue.main.asyncAfter(deadline: .now() + 0.5) { self?.check() } }
        }
        self.callObserver.setDelegate(watcher, queue: .main)
        self.callWatcher = watcher
      }
    }

    OnAppEntersBackground {
      DispatchQueue.main.async {
        self.inBackground = true
        self.update()
      }
    }

    OnAppEntersForeground {
      DispatchQueue.main.async {
        self.inBackground = false
        self.update()
      }
    }

    OnDestroy {
      DispatchQueue.main.async {
        self.stop()
        self.observers.forEach { NotificationCenter.default.removeObserver($0) }
        self.observers.removeAll()
      }
    }
  }

  // MARK: - Running

  private var shouldRun: Bool { wanted && inBackground }

  private func update() {
    if shouldRun {
      start()
      startTimer()
    } else {
      stopTimer()
      stop()
    }
  }

  /// A call owns the audio session: never change or activate it then (CallKit
  /// activates it for the call). Silence already playing is left playing, so
  /// the app stays awake through the call.
  private var callInProgress: Bool {
    appInCall || callObserver.calls.contains { !$0.hasEnded }
  }

  private func start() {
    if callInProgress { return }
    let session = AVAudioSession.sharedInstance()
    do {
      // Not .playback (left set up for a call that ended, or a recording), or
      // another app is playing and our session would stop it: play mixed with
      // others. A .playback session that does not mix may belong to Connect's
      // own media player; leave it so its lock screen controls stay.
      let mixes = session.categoryOptions.contains(.mixWithOthers)
      if session.category != .playback || (!mixes && session.isOtherAudioPlaying) {
        try session.setCategory(.playback, mode: .default, options: [.mixWithOthers])
      }
      try session.setActive(true)
      if player == nil {
        let silent = try AVAudioPlayer(data: Self.silence, fileTypeHint: AVFileType.wav.rawValue)
        silent.numberOfLoops = -1
        silent.prepareToPlay()
        player = silent
      }
      if player?.isPlaying != true {
        player?.play()
      }
    } catch {
      NSLog("[ConnectKeepAlive] could not start: \(error.localizedDescription)")
    }
  }

  private func stop() {
    player?.stop()
    player = nil
    // The session is left as it is: Connect's sounds and calls manage it.
  }

  /// Other audio code (message sounds, the media player, a call ending) can
  /// change or deactivate the session. Check often and start again, inside a
  /// background task so iOS does not suspend the app in between.
  private func startTimer() {
    guard timer == nil else { return }
    let t = Timer(timeInterval: 2, repeats: true) { [weak self] _ in
      self?.check()
    }
    RunLoop.main.add(t, forMode: .common)
    timer = t
  }

  private func stopTimer() {
    timer?.invalidate()
    timer = nil
  }

  private func check() {
    guard shouldRun else { return }
    if callInProgress { return }
    if player?.isPlaying == true && AVAudioSession.sharedInstance().category == .playback {
      return
    }
    restartInBackgroundTask()
  }

  private func restartInBackgroundTask() {
    var task: UIBackgroundTaskIdentifier = .invalid
    task = UIApplication.shared.beginBackgroundTask(withName: "ConnectKeepAlive") {
      UIApplication.shared.endBackgroundTask(task)
      task = .invalid
    }
    restarts += 1
    stop()
    start()
    if task != .invalid {
      UIApplication.shared.endBackgroundTask(task)
    }
  }

  // MARK: - Audio session events

  private func observeAudioSession() {
    let center = NotificationCenter.default
    let session = AVAudioSession.sharedInstance()
    observers.append(center.addObserver(
      forName: AVAudioSession.interruptionNotification, object: session, queue: .main
    ) { [weak self] note in
      guard let self, self.shouldRun else { return }
      let raw = note.userInfo?[AVAudioSessionInterruptionTypeKey] as? UInt
      let type = raw.flatMap(AVAudioSession.InterruptionType.init(rawValue:))
      if type == .ended {
        self.restartInBackgroundTask()
      } else if type == .began {
        // Another app took the audio without mixing (music, a phone call).
        // Mixing is allowed next to it; a phone call wins until it ends.
        DispatchQueue.main.asyncAfter(deadline: .now() + 1) { self.check() }
      }
    })
    observers.append(center.addObserver(
      forName: AVAudioSession.routeChangeNotification, object: session, queue: .main
    ) { [weak self] note in
      guard let self, self.shouldRun else { return }
      let raw = note.userInfo?[AVAudioSessionRouteChangeReasonKey] as? UInt
      if raw.flatMap(AVAudioSession.RouteChangeReason.init(rawValue:)) == .categoryChange {
        DispatchQueue.main.asyncAfter(deadline: .now() + 0.5) { self.check() }
      }
    })
    observers.append(center.addObserver(
      forName: AVAudioSession.mediaServicesWereResetNotification, object: session, queue: .main
    ) { [weak self] _ in
      guard let self else { return }
      self.player = nil
      if self.shouldRun { self.start() }
    })
  }

  // MARK: - One second of silence (8 kHz, 16-bit mono WAV), made in memory

  private static let silence: Data = {
    let sampleRate: UInt32 = 8000
    let dataSize = sampleRate * 2
    var wav = Data()
    func append(_ text: String) { wav.append(contentsOf: Array(text.utf8)) }
    func append32(_ value: UInt32) { withUnsafeBytes(of: value.littleEndian) { wav.append(contentsOf: $0) } }
    func append16(_ value: UInt16) { withUnsafeBytes(of: value.littleEndian) { wav.append(contentsOf: $0) } }
    append("RIFF"); append32(36 + dataSize); append("WAVE")
    append("fmt "); append32(16); append16(1); append16(1)
    append32(sampleRate); append32(sampleRate * 2); append16(2); append16(16)
    append("data"); append32(dataSize)
    wav.append(Data(count: Int(dataSize)))
    return wav
  }()
}

/// Tells when a call on the iPhone (phone, FaceTime, CallKit) changes.
private final class CallWatcher: NSObject, CXCallObserverDelegate {
  private let onChange: (_ ended: Bool) -> Void

  init(onChange: @escaping (_ ended: Bool) -> Void) {
    self.onChange = onChange
  }

  func callObserver(_ callObserver: CXCallObserver, callChanged call: CXCall) {
    onChange(call.hasEnded)
  }
}
