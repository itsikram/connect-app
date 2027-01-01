import UIKit

/// A picture of Connect as it is on the screen now, with every sheet over it.
/// Main thread only.
enum ScreenPicture {
  private static let maxElements = 1500

  static func take() throws -> (UIImage, String) {
    let scene = UIApplication.shared.connectedScenes
      .compactMap { $0 as? UIWindowScene }
      .first { $0.activationState == .foregroundActive || $0.activationState == .foregroundInactive }
    let windows = (scene?.windows ?? [])
      .filter { !$0.isHidden && $0.alpha > 0.01 && $0.bounds.width > 0 }
      .sorted { $0.windowLevel.rawValue < $1.windowLevel.rawValue }
    guard let scene, let base = windows.first else {
      throw BugProblem(code: "failed", message: "The app is not on the screen.")
    }

    let bounds = scene.coordinateSpace.bounds
    let format = UIGraphicsImageRendererFormat()
    // 3x is more than anybody needs to read it, and slow to send.
    format.scale = min(2, base.screen.scale)
    format.opaque = true
    let image = UIGraphicsImageRenderer(bounds: bounds, format: format).image { context in
      UIColor.black.setFill()
      context.fill(bounds)
      windows.forEach { _ = $0.drawHierarchy(in: $0.frame, afterScreenUpdates: false) }
    }
    return (image, elements(in: windows, size: bounds.size))
  }

  static func isCovered() -> Bool {
    UIApplication.shared.connectedScenes
      .compactMap { ($0 as? UIWindowScene)?.windows }
      .joined()
      .contains { $0.rootViewController?.presentedViewController != nil }
  }

  /// What is on the screen, with its name and box (fractions of the picture),
  /// so a mark can say which button or text it is on. Never what somebody
  /// typed into a field.
  private static func elements(in windows: [UIWindow], size: CGSize) -> String {
    guard size.width > 0, size.height > 0 else { return "[]" }
    var found: [[String: Any]] = []

    func walk(_ view: UIView, _ window: UIWindow) {
      guard !view.isHidden, view.alpha > 0.01, found.count < maxElements else { return }
      let isField = view is UITextField || view is UITextView
      // The view in window coordinates; the window covers the screen.
      let box = view.convert(view.bounds, to: nil)
        .offsetBy(dx: window.frame.minX, dy: window.frame.minY)
        .intersection(CGRect(origin: .zero, size: size))
      if !box.isNull, box.width > size.width * 0.01, box.height > size.height * 0.005 {
        let name = self.name(of: view, isField: isField)
        if !name.isEmpty {
          found.append([
            "x": Double(box.minX / size.width), "y": Double(box.minY / size.height),
            "w": Double(box.width / size.width), "h": Double(box.height / size.height),
            "name": name
          ])
        }
      }
      if !isField { view.subviews.forEach { walk($0, window) } }
    }

    // A sheet hides what is under it: only the topmost presented screen.
    for window in windows {
      var top = window.rootViewController
      while let next = top?.presentedViewController, !next.isBeingDismissed { top = next }
      if let view = top?.view, view.window != nil { walk(view, window) } else { walk(window, window) }
    }
    guard let data = try? JSONSerialization.data(withJSONObject: found) else { return "[]" }
    return String(decoding: data, as: UTF8.self)
  }

  private static func name(of view: UIView, isField: Bool) -> String {
    let id = view.accessibilityIdentifier ?? ""
    let raw = isField ? ((view as? UITextField)?.placeholder ?? "") : (view.accessibilityLabel ?? "")
    let label = String(raw.split(whereSeparator: \.isWhitespace).joined(separator: " ").prefix(40))
    if id.isEmpty && label.isEmpty { return "" }
    let kind = isField ? "field" : view.accessibilityTraits.contains(.button) ? "button" : "text"
    return [kind, id.isEmpty ? "" : "#\(id)", label.isEmpty ? "" : "\"\(label)\""]
      .filter { !$0.isEmpty }
      .joined(separator: " ")
  }
}
