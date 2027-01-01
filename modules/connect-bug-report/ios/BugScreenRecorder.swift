import AVFoundation
import ReplayKit
import UIKit

/// A video of Connect's own screens (iPhone shows its own question first), at
/// most two minutes, without sound. `start` and `stop` on the main thread; the
/// pictures are written on a queue of their own.
final class BugScreenRecorder {
  /// { uri, durationMs } or { error }, once per recording that started.
  var onEnd: (([String: Any]) -> Void)?

  private static let maxSeconds: TimeInterval = 120

  private enum State { case idle, starting, running, ending }
  private var state = State.idle
  private var limit: Timer?
  private var away: NSObjectProtocol?

  // Only used on `queue`.
  private let queue = DispatchQueue(label: "connect.bug-report.video")
  private var writer: AVAssetWriter?
  private var input: AVAssetWriterInput?
  private var file: URL?
  private var first = CMTime.invalid
  private var last = CMTime.invalid

  func start(_ done: @escaping (BugProblem?) -> Void) {
    let screen = RPScreenRecorder.shared()
    guard state == .idle, !screen.isRecording else {
      done(BugProblem(code: "busy", message: "A recording is already running."))
      return
    }
    guard screen.isAvailable else {
      done(BugProblem(code: "failed", message: "This iPhone can't record the screen right now."))
      return
    }
    state = .starting
    screen.isMicrophoneEnabled = false
    queue.async { self.clear() }
    screen.startCapture(handler: { [weak self] buffer, type, error in
      guard let self, type == .video, error == nil else { return }
      // `sync` keeps the buffer alive while it is used.
      self.queue.sync { self.write(buffer) }
    }, completionHandler: { [weak self] error in
      DispatchQueue.main.async {
        guard let self else { return }
        if let error {
          self.state = .idle
          let declined = (error as NSError).code == RPRecordingErrorCode.userDeclined.rawValue
          done(BugProblem(code: declined ? "cancelled" : "failed", message: error.localizedDescription))
          return
        }
        self.state = .running
        self.limit = Timer.scheduledTimer(withTimeInterval: Self.maxSeconds, repeats: false) { [weak self] _ in
          self?.stop()
        }
        // iPhone stops giving pictures once the app is left.
        self.away = NotificationCenter.default.addObserver(
          forName: UIApplication.didEnterBackgroundNotification, object: nil, queue: .main
        ) { [weak self] _ in self?.stop() }
        done(nil)
      }
    })
  }

  func stop() {
    guard state == .running else { return }
    state = .ending
    limit?.invalidate()
    limit = nil
    if let away { NotificationCenter.default.removeObserver(away) }
    away = nil
    // Left running until the file is closed, also when the app goes away.
    var task = UIBackgroundTaskIdentifier.invalid
    task = UIApplication.shared.beginBackgroundTask { UIApplication.shared.endBackgroundTask(task) }
    let background = task
    RPScreenRecorder.shared().stopCapture { [weak self] _ in
      guard let self else { return }
      self.queue.async {
        self.close { result in
          DispatchQueue.main.async {
            self.state = .idle
            self.onEnd?(result)
            UIApplication.shared.endBackgroundTask(background)
          }
        }
      }
    }
  }

  // MARK: on `queue`

  private func clear() {
    writer = nil
    input = nil
    file = nil
    first = .invalid
    last = .invalid
  }

  private func write(_ buffer: CMSampleBuffer) {
    guard CMSampleBufferDataIsReady(buffer) else { return }
    let time = CMSampleBufferGetPresentationTimeStamp(buffer)
    if writer == nil {
      guard !first.isValid, let picture = CMSampleBufferGetImageBuffer(buffer) else { return }
      // One try: a writer that can't be made would fail for every picture.
      first = time
      open(width: CVPixelBufferGetWidth(picture), height: CVPixelBufferGetHeight(picture), at: time)
    }
    guard let writer, writer.status == .writing, let input, input.isReadyForMoreMediaData else { return }
    if input.append(buffer) { last = time }
  }

  private func open(width: Int, height: Int, at time: CMTime) {
    let scale = min(1, 1280 / Double(max(width, height)))
    func even(_ value: Int) -> Int { max(2, Int(Double(value) * scale) / 2 * 2) }
    guard let url = try? BugFiles.new("mp4"), let writer = try? AVAssetWriter(outputURL: url, fileType: .mp4) else {
      return
    }
    let input = AVAssetWriterInput(mediaType: .video, outputSettings: [
      AVVideoCodecKey: AVVideoCodecType.h264,
      AVVideoWidthKey: even(width),
      AVVideoHeightKey: even(height),
      AVVideoCompressionPropertiesKey: [AVVideoAverageBitRateKey: 2_500_000]
    ])
    input.expectsMediaDataInRealTime = true
    guard writer.canAdd(input) else { return }
    writer.add(input)
    guard writer.startWriting() else { return }
    writer.startSession(atSourceTime: time)
    self.writer = writer
    self.input = input
    file = url
  }

  private func close(_ done: @escaping ([String: Any]) -> Void) {
    guard let writer, let file, writer.status == .writing, last.isValid else {
      self.writer?.cancelWriting()
      clear()
      done(["error": "Nothing was recorded."])
      return
    }
    let length = CMTimeGetSeconds(CMTimeSubtract(last, first)) * 1000
    input?.markAsFinished()
    writer.finishWriting {
      if writer.status == .completed {
        done(["uri": file.absoluteString, "durationMs": length])
      } else {
        try? FileManager.default.removeItem(at: file)
        done(["error": writer.error?.localizedDescription ?? "The video could not be saved."])
      }
      self.queue.async { self.clear() }
    }
  }
}
