import UIKit

struct MarkedPicture: Decodable {
  struct Mark: Decodable {
    let x: Double
    let y: Double
    let w: Double
    let h: Double
    let text: String?
  }

  let uri: String
  let marks: [Mark]
}

/// The picture with its numbered marks and their texts drawn on it, as on the
/// website (web/src/bugReport/drawMarks.js). Several pictures come under each
/// other.
enum MarkDrawing {
  private static let mark = UIColor(red: 1, green: 45 / 255, blue: 85 / 255, alpha: 1)
  private static let back = UIColor(red: 16 / 255, green: 20 / 255, blue: 24 / 255, alpha: 1)
  private static let maxHeight: CGFloat = 9000

  static func draw(_ pictures: [MarkedPicture]) throws -> UIImage {
    let parts = try pictures.map(marked)
    guard let first = parts.first else {
      throw BugProblem(code: "failed", message: "No picture")
    }
    if parts.count == 1 { return first }

    let gap: CGFloat = 24
    let width = parts.map(\.size.width).max() ?? 1
    let height = parts.reduce(0) { $0 + $1.size.height } + gap * CGFloat(parts.count - 1)
    let scale = min(1, maxHeight / height)
    return render(CGSize(width: (width * scale).rounded(.down), height: (height * scale).rounded(.down))) { _ in
      var y: CGFloat = 0
      for part in parts {
        part.draw(in: CGRect(x: 0, y: y * scale, width: part.size.width * scale, height: part.size.height * scale))
        y += part.size.height + gap
      }
    }
  }

  /// Drawing a picture also does the turn a camera only notes down.
  static func upright(_ image: UIImage) -> UIImage {
    let size = CGSize(width: image.size.width * image.scale, height: image.size.height * image.scale)
    let scale = min(1, 2400 / max(size.width, size.height, 1))
    let fitted = CGSize(width: (size.width * scale).rounded(.down), height: (size.height * scale).rounded(.down))
    return render(fitted) { _ in image.draw(in: CGRect(origin: .zero, size: fitted)) }
  }

  private static func render(_ size: CGSize, _ draw: (CGContext) -> Void) -> UIImage {
    let format = UIGraphicsImageRendererFormat()
    format.scale = 1
    format.opaque = true
    return UIGraphicsImageRenderer(size: size, format: format).image { context in
      back.setFill()
      context.fill(CGRect(origin: .zero, size: size))
      draw(context.cgContext)
    }
  }

  private static func marked(_ picture: MarkedPicture) throws -> UIImage {
    guard let image = UIImage(contentsOfFile: try BugFiles.url(picture.uri).path) else {
      throw BugProblem(code: "failed", message: "The picture could not be read")
    }
    let width = image.size.width * image.scale
    let height = image.size.height * image.scale
    let unit = max(14, min(width, height * 1.4) / 26)

    let style = NSMutableParagraphStyle()
    style.lineHeightMultiple = 1.1
    let words: [NSAttributedString.Key: Any] = [
      .font: UIFont.systemFont(ofSize: unit * 0.92),
      .foregroundColor: UIColor.white,
      .paragraphStyle: style
    ]
    let room = CGSize(width: max(40, width - unit * 4), height: .greatestFiniteMagnitude)
    let notes: [(Int, NSAttributedString, CGFloat)] = picture.marks.enumerated().compactMap { index, mark in
      let text = (mark.text ?? "").trimmingCharacters(in: .whitespacesAndNewlines)
      if text.isEmpty { return nil }
      let string = NSAttributedString(string: text, attributes: words)
      let box = string.boundingRect(with: room, options: [.usesLineFragmentOrigin, .usesFontLeading], context: nil)
      return (index + 1, string, box.height.rounded(.up))
    }
    let notesHeight = notes.isEmpty ? 0 : notes.reduce(unit * 1.4) { $0 + $1.2 + unit * 0.6 }

    return render(CGSize(width: width, height: (height + notesHeight).rounded(.down))) { context in
      image.draw(in: CGRect(x: 0, y: 0, width: width, height: height))
      for (index, mark) in picture.marks.enumerated() {
        let box = CGRect(x: mark.x * width, y: mark.y * height, width: mark.w * width, height: mark.h * height)
        // White outside, colour inside: seen on any background.
        context.setStrokeColor(UIColor(white: 1, alpha: 0.9).cgColor)
        context.stroke(box, width: unit * 0.36)
        context.setStrokeColor(self.mark.cgColor)
        context.stroke(box, width: unit * 0.2)
        badge(context, index + 1, x: inside(box.minX, width, unit), y: inside(box.minY, height, unit), unit)
      }
      var y = height + unit * 0.9
      for (number, string, noteHeight) in notes {
        badge(context, number, x: unit * 1.5, y: y + unit * 0.55, unit)
        string.draw(
          with: CGRect(x: unit * 3, y: y, width: room.width, height: noteHeight),
          options: [.usesLineFragmentOrigin, .usesFontLeading], context: nil)
        y += noteHeight + unit * 0.6
      }
    }
  }

  private static func inside(_ value: CGFloat, _ most: CGFloat, _ unit: CGFloat) -> CGFloat {
    min(max(value, unit), max(unit, most - unit))
  }

  private static func badge(_ context: CGContext, _ number: Int, x: CGFloat, y: CGFloat, _ unit: CGFloat) {
    let radius = unit * 0.85
    let circle = CGRect(x: x - radius, y: y - radius, width: radius * 2, height: radius * 2)
    context.setFillColor(mark.cgColor)
    context.fillEllipse(in: circle)
    context.setStrokeColor(UIColor.white.cgColor)
    context.setLineWidth(max(1.5, unit * 0.1))
    context.strokeEllipse(in: circle)
    let text = NSAttributedString(
      string: String(number),
      attributes: [.font: UIFont.boldSystemFont(ofSize: unit), .foregroundColor: UIColor.white])
    let size = text.size()
    text.draw(at: CGPoint(x: x - size.width / 2, y: y - size.height / 2))
  }
}
