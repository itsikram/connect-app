// Finishes the iPhone share extension that expo-sharing adds (app.json):
//   - it is called "Connect" in the share sheet instead of the name of its
//     build target;
//   - HEIC photos, what iPhones save, are handed over as JPEG, because
//     browsers and many Android phones cannot show HEIC.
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
      fs.writeFileSync(swiftFile, addJpegStep(fs.readFileSync(swiftFile, 'utf8').replace(/\r\n/g, '\n')));
      fs.writeFileSync(plistFile, setDisplayName(fs.readFileSync(plistFile, 'utf8'), config.name));
      return mod;
    },
  ]);

module.exports = withShareExtensionDetails;
module.exports.addJpegStep = addJpegStep;
module.exports.setDisplayName = setDisplayName;
