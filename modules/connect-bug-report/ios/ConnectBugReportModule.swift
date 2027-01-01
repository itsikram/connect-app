import AVFoundation
import ExpoModulesCore
import UIKit

// Pictures and videos of the screen for bug reports (src/lib/bugReport/native.ts).
// Android has the same calls in bugreport/BugReportModule.kt.
//
// All files go to the app's cache; JavaScript moves the ones it keeps. A video
// ends with one "ConnectBugVideo" event, whoever stopped it.

public final class ConnectBugReportModule: Module {
  private let recorder = BugScreenRecorder()

  public func definition() -> ModuleDefinition {
    Name("ConnectBugReport")

    Events("ConnectBugVideo")

    OnCreate {
      self.recorder.onEnd = { [weak self] result in
        self?.sendEvent("ConnectBugVideo", result)
      }
    }

    OnDestroy {
      self.recorder.onEnd = nil
      self.recorder.stop()
    }

    /// { uri, width, height, elements } of what is on the screen, `elements` as JSON.
    AsyncFunction("takePicture") { () throws -> [String: Any] in
      let (image, elements) = try ScreenPicture.take()
      var answer = try BugFiles.save(image)
      answer["elements"] = elements
      return answer
    }.runOnQueue(.main)

    /// Resolves once the recording runs; rejects when it is not allowed.
    AsyncFunction("startRecording") { (promise: Promise) in
      self.recorder.start { problem in
        if let problem {
          promise.reject(problem.code, problem.message)
        } else {
          promise.resolve(nil)
        }
      }
    }.runOnQueue(.main)

    AsyncFunction("stopRecording") { () -> Void in
      self.recorder.stop()
    }.runOnQueue(.main)

    /// The picture at one moment of a video.
    AsyncFunction("frameAt") { (uri: String, timeMs: Double) throws -> [String: Any] in
      let maker = AVAssetImageGenerator(asset: AVURLAsset(url: try BugFiles.url(uri)))
      maker.appliesPreferredTrackTransform = true
      maker.requestedTimeToleranceBefore = CMTime(value: 1, timescale: 10)
      maker.requestedTimeToleranceAfter = CMTime(value: 1, timescale: 10)
      let at = CMTime(value: CMTimeValue(timeMs), timescale: 1000)
      return try BugFiles.save(UIImage(cgImage: try maker.copyCGImage(at: at, actualTime: nil)))
    }

    /// A chosen picture, turned upright and not bigger than it needs to be.
    AsyncFunction("importPicture") { (uri: String) throws -> [String: Any] in
      guard let image = UIImage(contentsOfFile: try BugFiles.url(uri).path) else {
        throw BugProblem(code: "failed", message: "The picture could not be read")
      }
      return try BugFiles.save(MarkDrawing.upright(image))
    }

    /// A sheet is open: iPhone can't show the editor before it is closed.
    AsyncFunction("isCovered") { () -> Bool in
      ScreenPicture.isCovered()
    }.runOnQueue(.main)

    /// `pictures` is JSON: [{ uri, marks: [{ x, y, w, h, text }] }].
    AsyncFunction("drawMarks") { (pictures: String) throws -> [String: Any] in
      let entries = try JSONDecoder().decode([MarkedPicture].self, from: Data(pictures.utf8))
      return try BugFiles.save(try MarkDrawing.draw(entries))
    }
  }
}

struct BugProblem: Error, LocalizedError {
  let code: String
  let message: String
  var errorDescription: String? { message }
}

enum BugFiles {
  static func new(_ ext: String) throws -> URL {
    let caches = FileManager.default.urls(for: .cachesDirectory, in: .userDomainMask)[0]
    let folder = caches.appendingPathComponent("bug-report", isDirectory: true)
    try FileManager.default.createDirectory(at: folder, withIntermediateDirectories: true)
    return folder.appendingPathComponent("\(UUID().uuidString).\(ext)")
  }

  static func url(_ uri: String) throws -> URL {
    guard let url = URL(string: uri), url.isFileURL else {
      throw BugProblem(code: "failed", message: "Not a file of this app")
    }
    return url
  }

  static func save(_ image: UIImage) throws -> [String: Any] {
    guard let data = image.jpegData(compressionQuality: 0.92) else {
      throw BugProblem(code: "failed", message: "The picture could not be saved.")
    }
    let url = try new("jpg")
    try data.write(to: url)
    return [
      "uri": url.absoluteString,
      "width": Int(image.size.width * image.scale),
      "height": Int(image.size.height * image.scale)
    ]
  }
}
