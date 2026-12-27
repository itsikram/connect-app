import Foundation
import UIKit

// How the "Share to Connect" extension gives files and text to the app.
//
// This file is built into both: the app compiles it with this module, and
// plugins/withShareExtensionDetails.js puts a copy of it in the extension. Keep
// it free of anything only one of them has. The Connect AI widgets find the App
// Group with it too (modules/connect-assistant-widget).
//
// Normally they meet in the App Group from app.json. Sideloading tools sign with
// the user's own Apple ID and have to give the group another name (usually with
// the team's id behind it), so the name is looked up in the signing profile that
// iOS keeps inside the installed app. If the app was signed without any App
// Group, the extension hands the share over on the clipboard instead.
public enum ConnectShareHandoff {
  /// Where expo-sharing's extension writes the list of shared things.
  static let defaultsKey = "expo-sharing"
  static let infoType = "com.connect.app.share.info"
  static let fileType = "com.connect.app.share.file"
  /// An extension may use about 120 MB of memory, and the clipboard is memory.
  static let maxClipboardBytes = 60_000_000

  /// The App Groups that really open, the one from app.json first.
  public static func groups(configured: String) -> [String] {
    let own = profileGroups(at: Bundle.main.bundleURL)
    let app = profileGroups(at: appURL)
    let renamed = (own ?? app ?? []).sorted { first, second in
      let firstIsOurs = first.hasPrefix(configured)
      return firstIsOurs == second.hasPrefix(configured) ? first < second : firstIsOurs
    }
    var usable: [String] = []
    for group in [configured] + renamed where !usable.contains(group) {
      // The app must be able to open it too, or the share would be lost.
      if let app, !app.contains(group) { continue }
      if FileManager.default.containerURL(forSecurityApplicationGroupIdentifier: group) != nil {
        usable.append(group)
      }
    }
    return usable
  }

  /// The app's own folder; an extension sits in Connect.app/PlugIns/<name>.appex.
  private static var appURL: URL {
    let bundle = Bundle.main.bundleURL
    return bundle.pathExtension == "appex"
      ? bundle.deletingLastPathComponent().deletingLastPathComponent()
      : bundle
  }

  /// nil when there is no profile, as in App Store builds.
  private static func profileGroups(at bundle: URL) -> [String]? {
    // A signed envelope with a readable property list inside.
    guard let data = try? Data(contentsOf: bundle.appendingPathComponent("embedded.mobileprovision")),
      let start = data.range(of: Data("<?xml".utf8)),
      let end = data.range(of: Data("</plist>".utf8), in: start.lowerBound..<data.endIndex),
      let list = try? PropertyListSerialization.propertyList(
        from: data.subdata(in: start.lowerBound..<end.upperBound), options: [], format: nil),
      let profile = list as? [String: Any] else {
      return nil
    }
    let entitlements = profile["Entitlements"] as? [String: Any]
    return entitlements?["com.apple.security.application-groups"] as? [String] ?? []
  }
}

/// One shared thing, in the words of expo-sharing's own list.
struct ConnectSharedItem: Codable {
  /// text, url, image, video, audio or file
  var type: String
  /// The text or link itself, or where the file is.
  var value: String
  var mimeType: String

  var isFile: Bool { type != "text" && type != "url" }
}
