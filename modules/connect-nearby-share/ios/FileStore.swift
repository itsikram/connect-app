import AVFoundation
import Foundation
import ImageIO
import UIKit
import UniformTypeIdentifiers

/// Where a received file is being written: a hidden part file, renamed when complete.
final class SavedFile {
  let partURL: URL
  private let finalName: String
  private let folder: URL
  private let handle: FileHandle
  private(set) var shareURL: URL

  init(folder: URL, name: String) throws {
    self.folder = folder
    finalName = name
    partURL = folder.appendingPathComponent(".\(UUID().uuidString).part")
    guard FileManager.default.createFile(atPath: partURL.path, contents: nil) else {
      throw ShareError.io("storage")
    }
    handle = try FileHandle(forWritingTo: partURL)
    shareURL = partURL
  }

  func write(_ bytes: UnsafeRawPointer, _ count: Int) throws {
    try handle.write(contentsOf: Data(bytesNoCopy: UnsafeMutableRawPointer(mutating: bytes), count: count, deallocator: .none))
  }

  func write(_ data: Data) throws {
    try handle.write(contentsOf: data)
  }

  func finish() {
    try? handle.close()
    let target = FileStore.uniqueURL(in: folder, name: finalName)
    do {
      try FileManager.default.moveItem(at: partURL, to: target)
      shareURL = target
    } catch {
      shareURL = partURL
    }
  }

  func discard() {
    try? handle.close()
    try? FileManager.default.removeItem(at: partURL)
  }
}

/**
 * Files on the iPhone. Received files go to Documents/Connect Share, which the
 * Files app shows under On My iPhone › Connect (UIFileSharingEnabled);
 * JavaScript also adds photos and videos to the Photos app.
 */
enum FileStore {
  static let folderName = "Connect Share"

  static func folder() throws -> URL {
    let documents = try FileManager.default.url(for: .documentDirectory, in: .userDomainMask, appropriateFor: nil, create: true)
    let folder = documents.appendingPathComponent(folderName, isDirectory: true)
    try FileManager.default.createDirectory(at: folder, withIntermediateDirectories: true)
    return folder
  }

  static func create(name: String, mime: String) throws -> SavedFile {
    try SavedFile(folder: folder(), name: name)
  }

  /// photo.jpg, then photo (2).jpg, photo (3).jpg…
  static func uniqueURL(in folder: URL, name: String) -> URL {
    let ext = (name as NSString).pathExtension
    let base = (name as NSString).deletingPathExtension
    var candidate = folder.appendingPathComponent(name)
    var n = 2
    while FileManager.default.fileExists(atPath: candidate.path) {
      let numbered = ext.isEmpty ? "\(base) (\(n))" : "\(base) (\(n)).\(ext)"
      candidate = folder.appendingPathComponent(numbered)
      n += 1
    }
    return candidate
  }

  static func url(_ uri: String) -> URL? {
    if uri.hasPrefix("/") { return URL(fileURLWithPath: uri) }
    guard let url = URL(string: uri) else {
      return uri.hasPrefix("file://") ? URL(fileURLWithPath: String(uri.dropFirst(7))) : nil
    }
    return url
  }

  static func open(_ uri: String) throws -> FileHandle {
    guard let url = url(uri), url.isFileURL else { throw ShareError.io("Cannot read \(uri)") }
    return try FileHandle(forReadingFrom: url)
  }

  static func measure(_ uri: String) -> Int64 {
    guard let url = url(uri), url.isFileURL,
      let attributes = try? FileManager.default.attributesOfItem(atPath: url.path),
      let size = attributes[.size] as? NSNumber
    else { return -1 }
    return size.int64Value
  }

  static func mime(forName name: String) -> String {
    let ext = (name as NSString).pathExtension.lowercased()
    if ext.isEmpty { return "application/octet-stream" }
    return UTType(filenameExtension: ext)?.preferredMIMEType ?? "application/octet-stream"
  }

  static func describe(_ uri: String) -> [String: Any]? {
    guard let url = url(uri), url.isFileURL, FileManager.default.fileExists(atPath: url.path) else { return nil }
    let name = cleanName(url.lastPathComponent)
    // The uri as given, so JavaScript can match it to what it picked.
    return ["uri": uri, "name": name, "size": max(0, measure(uri)), "mime": mime(forName: name)]
  }

  static func cleanName(_ raw: String) -> String {
    // Characters that turn text around: "photo_gpj.apk" would read "photo_kpa.jpg".
    let plain = raw.replacingOccurrences(
      of: "[\\u200e\\u200f\\u202a-\\u202e\\u2066-\\u2069]", with: "", options: .regularExpression)
    var name = plain.replacingOccurrences(of: "[\\\\/:*?\"<>|\\u0000-\\u001f]", with: "_", options: .regularExpression)
      .trimmingCharacters(in: .whitespacesAndNewlines)
    while name.hasPrefix(".") { name.removeFirst() }
    if name.isEmpty { name = "file" }
    if name.count > 120 {
      let ext = (name as NSString).pathExtension
      if !ext.isEmpty && ext.count <= 10 {
        name = String(name.prefix(110 - ext.count)) + "." + ext
      } else {
        name = String(name.prefix(120))
      }
    }
    return name
  }

  /// A small JPEG of a photo or video, as a file:// URI in the caches, or nil.
  static func thumbnail(_ uri: String, size: Int) -> String? {
    guard let url = url(uri), url.isFileURL else { return nil }
    let caches = FileManager.default.urls(for: .cachesDirectory, in: .userDomainMask)[0]
      .appendingPathComponent("connect-share-thumbs", isDirectory: true)
    try? FileManager.default.createDirectory(at: caches, withIntermediateDirectories: true)
    let out = caches.appendingPathComponent("\(stableHash(uri))-\(size).jpg")
    if FileManager.default.fileExists(atPath: out.path) { return out.absoluteString }
    let kind = mime(forName: url.lastPathComponent)
    var image: CGImage?
    if kind.hasPrefix("image/") {
      let options: [CFString: Any] = [
        kCGImageSourceCreateThumbnailFromImageAlways: true,
        kCGImageSourceCreateThumbnailWithTransform: true,
        kCGImageSourceThumbnailMaxPixelSize: size,
      ]
      if let source = CGImageSourceCreateWithURL(url as CFURL, nil) {
        image = CGImageSourceCreateThumbnailAtIndex(source, 0, options as CFDictionary)
      }
    } else if kind.hasPrefix("video/") {
      let generator = AVAssetImageGenerator(asset: AVURLAsset(url: url))
      generator.appliesPreferredTrackTransform = true
      generator.maximumSize = CGSize(width: size, height: size)
      image = try? generator.copyCGImage(at: CMTime(seconds: 0.5, preferredTimescale: 600), actualTime: nil)
    }
    guard let image, let data = UIImage(cgImage: image).jpegData(compressionQuality: 0.8) else { return nil }
    do {
      try data.write(to: out, options: .atomic)
      return out.absoluteString
    } catch {
      return nil
    }
  }

  /// FNV-1a: the same name for the same file on every launch.
  private static func stableHash(_ text: String) -> String {
    var hash: UInt64 = 0xcbf2_9ce4_8422_2325
    for byte in text.utf8 {
      hash ^= UInt64(byte)
      hash = hash &* 0x0000_0100_0000_01b3
    }
    return String(hash, radix: 16)
  }
}
