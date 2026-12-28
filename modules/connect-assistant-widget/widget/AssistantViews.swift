import AppIntents
import SwiftUI
import WidgetKit

/// The app's colours (src/theme/colors.ts), as on Android
/// (values/assistant_widget.xml and values-night).
///
/// `flat`: the person chose tinted or clear widgets. iOS then keeps only how
/// see-through things are, so a solid button would hide its own icon.
struct AssistantLook {
  static let gradient = LinearGradient(
    colors: [Color(rgb: 0x0790B0), Color(rgb: 0x075F78)],
    startPoint: .topLeading,
    endPoint: .bottomTrailing
  )

  let surface: Color
  let field: Color
  let chip: Color
  let text: Color
  let hint: Color
  let accent: Color
  let onAccent: Color
  let button: Color
  let flat: Bool

  init(scheme: ColorScheme, mode: WidgetRenderingMode) {
    let dark = scheme == .dark
    flat = mode != .fullColor
    surface = Color(rgb: dark ? 0x192225 : 0xFFFFFF)
    if flat {
      field = .white.opacity(0.14)
      chip = .white.opacity(0.1)
      button = .white.opacity(0.22)
      text = .primary
      hint = .primary.opacity(0.75)
      accent = .primary
      onAccent = .primary
    } else {
      field = Color(rgb: dark ? 0x26353B : 0xE9F4F7)
      chip = Color(rgb: dark ? 0x222F34 : 0xF1F6F8)
      button = Color(rgb: dark ? 0x12C8EA : 0x057A97)
      text = Color(rgb: dark ? 0xE0EAEE : 0x151C1F)
      hint = Color(rgb: dark ? 0xA8B9C0 : 0x4F6169)
      accent = Color(rgb: dark ? 0x12C8EA : 0x057A97)
      onAccent = Color(rgb: dark ? 0x062D3B : 0xFFFFFF)
    }
  }
}

// MARK: - Ask

struct AskView: View {
  let entry: AssistantEntry

  @Environment(\.widgetFamily) private var family
  @Environment(\.colorScheme) private var scheme
  @Environment(\.widgetRenderingMode) private var mode

  private var words: AssistantWords { entry.words }

  var body: some View {
    let look = AssistantLook(scheme: scheme, mode: mode)
    Group {
      switch family {
      case .accessoryInline:
        Label(words.ask, systemImage: "sparkles")
          .widgetSurface(Color.clear)
      case .accessoryRectangular:
        lockScreen
          .widgetSurface(Color.clear)
      case .systemLarge:
        panel(look, tall: true)
          .padding(16)
          .widgetSurface(look.surface)
      default:
        panel(look, tall: false)
          .padding(11)
          .widgetSurface(look.surface)
      }
    }
    // Between the buttons: the same as the ask field, or as the shortcut of
    // the list on show.
    .widgetURL(opens.url)
  }

  private var opens: AssistantLaunch {
    switch entry.mode {
    case AssistantShared.tasks:
      return .tasks
    case AssistantShared.updates:
      return .updates
    default:
      return .ask
    }
  }

  /// The shortcuts, or the list one of them opened in the widget itself.
  @ViewBuilder
  private func panel(_ look: AssistantLook, tall: Bool) -> some View {
    if #available(iOS 17.0, *), entry.mode != AssistantShared.home {
      AssistantListView(entry: entry, look: look, tall: tall)
    } else if tall {
      large(look)
    } else {
      medium(look)
    }
  }

  private func medium(_ look: AssistantLook) -> some View {
    // The smallest iPhones have 148 points in all for the three rows.
    VStack(spacing: 7) {
      AskField(words: words, look: look, height: 42)
      ForEach([0, 2], id: \.self) { first in
        HStack(spacing: 7) {
          ForEach(words.shortcuts[first..<(first + 2)]) { shortcut in
            ShortcutButton(shortcut: shortcut, text: shortcut.short, look: look, lists: entry.lists)
          }
        }
      }
    }
  }

  private func large(_ look: AssistantLook) -> some View {
    VStack(alignment: .leading, spacing: 8) {
      Text(words.hero)
        .font(.title3.weight(.bold))
        .foregroundColor(look.text)
        .lineLimit(1)
        .minimumScaleFactor(0.8)
        .padding(.horizontal, 4)
        .padding(.bottom, 4)
      AskField(words: words, look: look, height: 52)
      ForEach(words.shortcuts) { shortcut in
        ShortcutButton(shortcut: shortcut, text: shortcut.long, look: look, lists: entry.lists)
      }
    }
  }

  private var lockScreen: some View {
    HStack(spacing: 8) {
      AssistantIcon(name: "sparkles", size: 24)
        .widgetAccentable()
      VStack(alignment: .leading, spacing: 1) {
        Text(verbatim: "Connect AI")
          .font(.headline)
        Text(words.hero)
          .font(.caption)
          .minimumScaleFactor(0.8)
      }
      .lineLimit(1)
      Spacer(minLength: 0)
    }
    .accessibilityElement(children: .combine)
  }
}

private struct AskField: View {
  let words: AssistantWords
  let look: AssistantLook
  let height: CGFloat

  var body: some View {
    let button = height - 8
    HStack(spacing: 0) {
      Link(destination: AssistantLaunch.ask.url) {
        HStack(spacing: 10) {
          ZStack {
            if look.flat {
              Circle().fill(look.button)
            } else {
              Circle().fill(AssistantLook.gradient)
            }
            AssistantIcon(name: "sparkles", size: button * 0.56)
              .foregroundColor(.white)
          }
          .frame(width: button, height: button)
          Text(words.ask)
            .font(.callout)
            .foregroundColor(look.hint)
            .lineLimit(1)
            .minimumScaleFactor(0.8)
          Spacer(minLength: 0)
        }
        .padding(.leading, 4)
        .frame(height: height)
        .contentShape(Rectangle())
      }
      Link(destination: AssistantLaunch.voice.url) {
        ZStack {
          Circle().fill(look.button)
          AssistantIcon(name: "mic", size: button * 0.54)
            .foregroundColor(look.onAccent)
        }
        .frame(width: button, height: button)
        .widgetAccentable()
        .frame(width: height, height: height)
        .contentShape(Rectangle())
      }
      .accessibilityLabel(Text(words.talk))
    }
    .background(Capsule().fill(look.field))
  }
}

private struct ShortcutButton: View {
  let shortcut: AssistantWords.Shortcut
  let text: String
  let look: AssistantLook
  /// "My tasks" and "What's new" show their list in the widget itself
  /// (AssistantListView.swift) and do not open the app.
  let lists: Bool

  var body: some View {
    if #available(iOS 17.0, *), lists, shortcut.launch == .tasks || shortcut.launch == .updates {
      // The lists are called as their shortcuts: "tasks" and "updates".
      Button(intent: AssistantShowIntent(mode: shortcut.launch.rawValue)) {
        label
      }
      .buttonStyle(.plain)
    } else {
      Link(destination: shortcut.launch.url) {
        label
      }
    }
  }

  private var label: some View {
    HStack(spacing: 9) {
      AssistantIcon(name: shortcut.icon, size: 19)
        .foregroundColor(look.accent)
        .widgetAccentable()
      Text(text)
        .font(.subheadline.weight(.medium))
        .foregroundColor(look.text)
        .lineLimit(1)
        .minimumScaleFactor(0.8)
      Spacer(minLength: 0)
    }
    .padding(.horizontal, 12)
    .frame(maxWidth: .infinity, maxHeight: .infinity)
    .background(RoundedRectangle(cornerRadius: 14, style: .continuous).fill(look.chip))
    .contentShape(Rectangle())
  }
}

// MARK: - Talk

struct TalkView: View {
  let words: AssistantWords

  @Environment(\.widgetFamily) private var family
  @Environment(\.widgetRenderingMode) private var mode

  var body: some View {
    Group {
      if family == .accessoryCircular {
        ZStack {
          AccessoryWidgetBackground()
          AssistantIcon(name: "mic", size: 28)
            .widgetAccentable()
        }
        .widgetSurface(Color.clear)
      } else {
        small.widgetSurface(AssistantLook.gradient, padding: 16)
      }
    }
    .widgetURL(AssistantLaunch.voice.url)
    .accessibilityElement(children: .ignore)
    .accessibilityLabel(Text(words.talk))
    .accessibilityAddTraits(.isButton)
  }

  private var small: some View {
    let flat = mode != .fullColor
    return VStack(alignment: .leading, spacing: 8) {
      HStack(spacing: 5) {
        AssistantIcon(name: "sparkles", size: 17)
        Text(verbatim: "Connect AI")
          .font(.footnote.weight(.semibold))
          .lineLimit(1)
      }
      VoiceLine()
        .widgetAccentable()
      HStack(spacing: 6) {
        Text(words.talk)
          .font(.callout.weight(.semibold))
          .lineLimit(2)
          .minimumScaleFactor(0.8)
        Spacer(minLength: 0)
        ZStack {
          Circle().fill(Color.white.opacity(flat ? 0.22 : 1))
          AssistantIcon(name: "mic", size: 22)
            .foregroundColor(flat ? .white : Color(rgb: 0x075F78))
        }
        .frame(width: 40, height: 40)
      }
    }
    .foregroundColor(.white)
  }
}

/// The same bars as Android's drawable/assistant_voice_line.xml.
private struct VoiceLine: View {
  private static let bars: [CGFloat] = [6, 12, 20, 10, 26, 38, 24, 44, 30, 16, 34, 22, 12, 18, 8]

  var body: some View {
    GeometryReader { area in
      let unit = min(area.size.width / 116, area.size.height / 48)
      HStack(spacing: 4 * unit) {
        ForEach(Self.bars.indices, id: \.self) { index in
          Capsule()
            .frame(width: 4 * unit, height: Self.bars[index] * unit)
            .opacity(Self.strength(index))
        }
      }
      .frame(width: area.size.width, height: area.size.height)
    }
  }

  /// Fades out to both sides.
  private static func strength(_ index: Int) -> Double {
    min(1, 0.35 + 0.16 * Double(min(index, bars.count - 1 - index)))
  }
}

// MARK: - Pieces

/// From Connect's own icon set (scripts/assistant-widget-icons.js).
struct AssistantIcon: View {
  let name: String
  let size: CGFloat

  var body: some View {
    Image(name)
      .renderingMode(.template)
      .resizable()
      .scaledToFit()
      .frame(width: size, height: size)
      .accessibilityHidden(true)
  }
}

extension View {
  /// The widget's background. Since iOS 17 the system draws it, and takes it
  /// away for tinted widgets and in StandBy. `padding` is what the system adds
  /// by itself since then.
  @ViewBuilder
  func widgetSurface<Background: ShapeStyle>(_ background: Background, padding: CGFloat = 0) -> some View {
    if #available(iOSApplicationExtension 17.0, *) {
      containerBackground(background, for: .widget)
    } else {
      self
        .padding(padding)
        .frame(maxWidth: .infinity, maxHeight: .infinity)
        .background(background)
    }
  }
}

extension WidgetConfiguration {
  /// The ask widget keeps its own, smaller distance to the edge.
  func withoutSystemMargins() -> some WidgetConfiguration {
    if #available(iOSApplicationExtension 17.0, *) {
      return contentMarginsDisabled()
    }
    return self
  }
}

extension Color {
  init(rgb: UInt32) {
    self.init(
      red: Double((rgb >> 16) & 0xFF) / 255,
      green: Double((rgb >> 8) & 0xFF) / 255,
      blue: Double(rgb & 0xFF) / 255
    )
  }
}
