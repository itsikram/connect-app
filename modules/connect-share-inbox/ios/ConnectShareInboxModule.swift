import ExpoModulesCore
import UIKit

// What other apps share to Connect, waiting to be used (src/lib/shareIntent.ts).
//
// The extension leaves a share in the App Group or on the clipboard
// (ConnectShareHandoff). getShares() moves it into the app's own cache first:
// Expo's file code may only read there, because it learns the App Group's name
// when the app is built, and sideloading changes it. A share stays in the cache
// until finish(), so it survives signing in and a closed app.
public final class ConnectShareInboxModule: Module {
  private let queue = DispatchQueue(label: "connect.share.inbox", qos: .userInitiated)
  /// Clipboard content that iOS or the person did not let us read: do not ask again.
  private var refusedClipboard = -1

  public func definition() -> ModuleDefinition {
    Name("ConnectShareInbox")

    AsyncFunction("getShares") { () -> [[String: Any]] in
      self.removeOldShares()
      self.takeFromGroups()
      // Any app can put things on the clipboard, so it counts only in a build
      // whose extension has no App Group to use (see ConnectShareHandoff).
      if self.groups().isEmpty { self.takeFromClipboard() }
      return self.waitingShares()
    }.runOnQueue(queue)

    Function("finish") { (id: String) in
      // Never waits for the queue: getShares() may be showing "Allow Paste".
      guard UUID(uuidString: id) != nil else { return }
      try? FileManager.default.removeItem(at: self.root.appendingPathComponent(id, isDirectory: true))
    }
  }

  // MARK: - Taking shares in

  private func groups() -> [String] {
    let configured = Bundle.main.object(forInfoDictionaryKey: "ExpoShareIntoAppGroupId") as? String ?? ""
    return ConnectShareHandoff.groups(configured: configured)
  }

  private func takeFromGroups() {
    for group in groups() {
      guard let defaults = UserDefaults(suiteName: group),
        let data = defaults.data(forKey: ConnectShareHandoff.defaultsKey) else {
        continue
      }
      let items = (try? JSONDecoder().decode([ConnectSharedItem].self, from: data)) ?? []
      NSLog("Connect share: %d item(s) from App Group %@", items.count, group)
      keep(items) { index, destination in
        guard let source = URL(string: items[index].value), source.isFileURL else { return false }
        do {
          try FileManager.default.moveItem(at: source, to: destination)
        } catch {
          guard (try? FileManager.default.copyItem(at: source, to: destination)) != nil else { return false }
        }
        // The extension gives every file a folder of its own.
        try? FileManager.default.removeItem(at: source.deletingLastPathComponent())
        return true
      }
      defaults.removeObject(forKey: ConnectShareHandoff.defaultsKey)
    }
  }

  private func takeFromClipboard() {
    let board = UIPasteboard.general
    // Asking what kind of thing is there does not show "Allow Paste".
    guard board.changeCount != refusedClipboard,
      board.contains(pasteboardTypes: [ConnectShareHandoff.infoType]) else {
      return
    }
    let change = board.changeCount
    var items: [ConnectSharedItem] = []
    var files: [Data?] = []
    for entry in board.items {
      guard let info = entry[ConnectShareHandoff.infoType] as? Data,
        let item = try? JSONDecoder().decode(ConnectSharedItem.self, from: info) else {
        continue
      }
      items.append(item)
      files.append(entry[ConnectShareHandoff.fileType] as? Data)
    }
    NSLog("Connect share: %d item(s) from the clipboard", items.count)
    guard !items.isEmpty else {
      refusedClipboard = change
      return
    }
    keep(items) { index, destination in
      guard let data = files[index] else { return false }
      return (try? data.write(to: destination)) != nil
    }
    board.items = []
  }

  // MARK: - The app's own copy

  private struct Share: Codable {
    var created: Date
    /// For files, `value` is the path inside the share's folder.
    var items: [ConnectSharedItem]
  }

  private var root: URL {
    FileManager.default.urls(for: .cachesDirectory, in: .userDomainMask)[0]
      .appendingPathComponent("connect-share", isDirectory: true)
  }

  /// Only a file name: "..%2F..%2FLibrary%2Fx" would point out of the share's folder.
  private func fileName(_ value: String) -> String {
    let last = URL(string: value)?.lastPathComponent ?? ""
    let name = last.components(separatedBy: CharacterSet(charactersIn: "/\\\0")).last ?? ""
    return name.isEmpty || name == "." || name == ".." ? "shared" : name
  }

  /// `place` puts the file of the item with that index at the given address.
  private func keep(_ items: [ConnectSharedItem], place: (Int, URL) -> Bool) {
    let folder = root.appendingPathComponent(UUID().uuidString, isDirectory: true)
    var kept: [ConnectSharedItem] = []
    for (index, item) in items.enumerated() {
      guard item.isFile else {
        kept.append(item)
        continue
      }
      let own = folder.appendingPathComponent(String(index), isDirectory: true)
      let destination = own.appendingPathComponent(fileName(item.value))
      guard (try? FileManager.default.createDirectory(at: own, withIntermediateDirectories: true)) != nil,
        place(index, destination) else {
        NSLog("Connect share: could not take in a %@", item.type)
        continue
      }
      var copy = item
      copy.value = "\(index)/\(destination.lastPathComponent)"
      kept.append(copy)
    }
    guard !kept.isEmpty else {
      try? FileManager.default.removeItem(at: folder)
      return
    }
    // Last, so a share that is only half taken in is never offered.
    try? FileManager.default.createDirectory(at: folder, withIntermediateDirectories: true)
    try? JSONEncoder().encode(Share(created: Date(), items: kept))
      .write(to: folder.appendingPathComponent("share.json"), options: .atomic)
  }

  private func shareFolders() -> [URL] {
    (try? FileManager.default.contentsOfDirectory(at: root, includingPropertiesForKeys: [.creationDateKey])) ?? []
  }

  private func waitingShares() -> [[String: Any]] {
    var shares: [(id: String, folder: URL, share: Share)] = []
    for folder in shareFolders() {
      guard let data = try? Data(contentsOf: folder.appendingPathComponent("share.json")),
        let share = try? JSONDecoder().decode(Share.self, from: data) else {
        continue
      }
      shares.append((id: folder.lastPathComponent, folder: folder, share: share))
    }
    shares.sort { $0.share.created < $1.share.created }
    return shares.map { entry -> [String: Any] in
      let payloads = entry.share.items.map { item -> [String: Any] in
        [
          "shareType": item.type,
          "value": item.isFile ? entry.folder.appendingPathComponent(item.value).absoluteString : item.value,
          "mimeType": item.mimeType,
        ]
      }
      return ["id": entry.id, "payloads": payloads]
    }
  }

  private func removeOldShares() {
    let limit = Date().addingTimeInterval(-3 * 24 * 60 * 60)
    for folder in shareFolders() {
      let created = (try? folder.resourceValues(forKeys: [.creationDateKey]))?.creationDate
      if let created, created < limit {
        try? FileManager.default.removeItem(at: folder)
      }
    }
  }
}
