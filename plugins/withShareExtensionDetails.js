// Finishes the iPhone share extension that expo-sharing adds (app.json):
//   - it is called "Connect" in the share sheet instead of the name of its
//     build target;
//   - HEIC photos, what iPhones save, are handed over as JPEG, because
//     browsers and many Android phones cannot show HEIC;
//   - it finds the App Group under the name the app was really signed with, and
//     without one hands the share over on the clipboard. Sideloaded apps need
//     this: modules/connect-share-inbox/ios/ConnectShareHandoff.swift, which is
//     copied into the extension, and ConnectShareInboxModule.swift in the app.
// Config plugins run last to first: keep this one BEFORE "expo-sharing" in
// app.json, so its files exist when this runs.
const fs = require('fs');
const path = require('path');
const { withDangerousMod } = require('@expo/config-plugins');

const TARGET = 'expo-sharing-extension';
const COPY = `    let size = try? FileManager.default.attributesOfItem(atPath: destinationURL.path)[.size] as? Int
    let fileExt = destinationURL.pathExtension`;
const MARK = '// Connect: HEIC as JPEG';

const JPEG_STEP = `    ${MARK}
    if type == .image, ["heic", "heif"].contains(destinationURL.pathExtension.lowercased()),
      let jpeg = connectJpegData(from: destinationURL) {
      let jpegName = destinationURL.deletingPathExtension().lastPathComponent + ".jpg"
      if let payload = self.saveDataToAppGroup(data: jpeg, fileName: jpegName, type: .image, mimeType: "image/jpeg") {
        try? FileManager.default.removeItem(at: destinationURL.deletingLastPathComponent())
        return payload
      }
    }

`;

// Scaled while decoding: a share extension may use only about 120 MB.
const JPEG_FUNCTION = `
private func connectJpegData(from url: URL) -> Data? {
  let options: [CFString: Any] = [
    kCGImageSourceCreateThumbnailFromImageAlways: true,
    kCGImageSourceCreateThumbnailWithTransform: true,
    kCGImageSourceThumbnailMaxPixelSize: 4096
  ]
  guard let source = CGImageSourceCreateWithURL(url as CFURL, nil),
    let image = CGImageSourceCreateThumbnailAtIndex(source, 0, options as CFDictionary) else {
    return nil
  }
  return UIImage(cgImage: image).jpegData(compressionQuality: 0.9)
}
`;

const addJpegStep = swift => {
  if (swift.includes(MARK)) return swift;
  if (swift.split(COPY).length !== 2) {
    throw new Error('withShareExtensionDetails: expo-sharing changed its share extension; update the plugin.');
  }
  return `${swift.replace('import UIKit\n', 'import UIKit\nimport ImageIO\n').replace(COPY, JPEG_STEP + COPY)}${JPEG_FUNCTION}`;
};

const HANDOFF = path.join('modules', 'connect-share-inbox', 'ios', 'ConnectShareHandoff.swift');
const HANDOFF_MARK = '// Connect: hand-off to the app';
const STORE = 'ShareIntoFileStore(appGroupId: appGroupId)?.makeDestination(fileName: fileName)';
const SAVE_AND_OPEN = `      if !payload.isEmpty {
        saveToUserDefaults(payload)
        openParentApp()
      } else {
        self.extensionContext?.completeRequest(returningItems: nil, completionHandler: nil)
      }`;
const HANDOFF_EDITS = [
  // [expo-sharing's code, ours, how often it is there]
  [
    '    return _appGroupId\n',
    '    return ConnectShareHandoff.groups(configured: _appGroupId).first ?? _appGroupId\n',
    1,
  ],
  [STORE, 'connectShareDestination(appGroupId: appGroupId, fileName: fileName)', 2],
  [
    SAVE_AND_OPEN,
    `      ${HANDOFF_MARK}
      if payload.isEmpty {
        connectExplain("Connect could not read what you shared.")
      } else if ShareIntoFileStore(appGroupId: appGroupId) != nil {
        saveToUserDefaults(payload)
        openParentApp()
      } else if connectCopyToClipboard(payload) {
        openParentApp()
      } else {
        connectExplain("This is too big to share to Connect from here. Open Connect and add it there.")
      }`,
    1,
  ],
];

const HANDOFF_FUNCTIONS = `
/// In the App Group, or in the extension's own folder when there is none.
private func connectShareDestination(appGroupId: String, fileName: String) throws -> URL {
  if let store = ShareIntoFileStore(appGroupId: appGroupId) {
    return try store.makeDestination(fileName: fileName)
  }
  let folder = FileManager.default.temporaryDirectory
    .appendingPathComponent("connect-share", isDirectory: true)
    .appendingPathComponent(UUID().uuidString, isDirectory: true)
  try FileManager.default.createDirectory(at: folder, withIntermediateDirectories: true)
  return folder.appendingPathComponent(fileName, isDirectory: false)
}

/// false when it does not fit.
private func connectCopyToClipboard(_ payloads: [SharePayload]) -> Bool {
  NSLog("Connect share: no App Group in this build, using the clipboard")
  var entries: [[String: Any]] = []
  var bytes = 0
  for payload in payloads {
    let item = ConnectSharedItem(type: payload.type.rawValue, value: payload.value, mimeType: payload.mimeType)
    guard let info = try? JSONEncoder().encode(item) else { continue }
    var entry: [String: Any] = [ConnectShareHandoff.infoType: info]
    if item.isFile {
      guard let url = URL(string: item.value) else { continue }
      bytes += (try? FileManager.default.attributesOfItem(atPath: url.path)[.size] as? Int) ?? 0
      guard bytes <= ConnectShareHandoff.maxClipboardBytes else { return false }
      guard let data = try? Data(contentsOf: url, options: .mappedIfSafe) else { continue }
      entry[ConnectShareHandoff.fileType] = data
    }
    entries.append(entry)
  }
  guard !entries.isEmpty else { return false }
  UIPasteboard.general.setItems(entries, options: [
    .localOnly: true,
    .expirationDate: Date().addingTimeInterval(10 * 60)
  ])
  try? FileManager.default.removeItem(
    at: FileManager.default.temporaryDirectory.appendingPathComponent("connect-share", isDirectory: true)
  )
  return true
}

private extension ShareIntoViewController {
  func connectExplain(_ message: String) {
    let alert = UIAlertController(title: "Connect", message: message, preferredStyle: .alert)
    alert.addAction(UIAlertAction(title: "OK", style: .default) { [weak self] _ in
      self?.extensionContext?.completeRequest(returningItems: nil, completionHandler: nil)
    })
    present(alert, animated: true)
  }
}
`;

/** `handoff` is the text of ConnectShareHandoff.swift. */
const addHandoff = (swift, handoff) => {
  if (swift.includes(HANDOFF_MARK)) return swift;
  let next = swift;
  for (const [theirs, ours, times] of HANDOFF_EDITS) {
    if (next.split(theirs).length !== times + 1) {
      throw new Error('withShareExtensionDetails: expo-sharing changed its share extension; update the plugin.');
    }
    next = next.split(theirs).join(ours);
  }
  // The view controller already imports what this file needs.
  return `${next}${HANDOFF_FUNCTIONS}\n${handoff.replace(/^import \w+\n/gm, '').trim()}\n`;
};

const setDisplayName = (plist, name) => {
  const next = plist.replace(/(<key>CFBundleDisplayName<\/key>\s*<string>)[^<]*(<\/string>)/, `$1${name}$2`);
  if (next === plist && !plist.includes(`<string>${name}</string>`)) {
    throw new Error('withShareExtensionDetails: no display name in the share extension.');
  }
  return next;
};

const withShareExtensionDetails = config =>
  withDangerousMod(config, [
    'ios',
    async mod => {
      const folder = path.join(mod.modRequest.platformProjectRoot, TARGET);
      const swiftFile = path.join(folder, 'ShareIntoViewController.swift');
      const plistFile = path.join(folder, 'Info.plist');
      const read = file => fs.readFileSync(file, 'utf8').replace(/\r\n/g, '\n');
      const handoff = read(path.join(mod.modRequest.projectRoot, HANDOFF));
      fs.writeFileSync(swiftFile, addHandoff(addJpegStep(read(swiftFile)), handoff));
      fs.writeFileSync(plistFile, setDisplayName(fs.readFileSync(plistFile, 'utf8'), config.name));
      return mod;
    },
  ]);

module.exports = withShareExtensionDetails;
module.exports.addJpegStep = addJpegStep;
module.exports.addHandoff = addHandoff;
module.exports.setDisplayName = setDisplayName;
