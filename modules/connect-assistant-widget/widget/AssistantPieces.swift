import AppIntents
import SwiftUI
import WidgetKit

// The parts that the widgets share. The colours and the icon are in
// AssistantViews.swift.

/// What the widgets are laid out with (points). The smallest iPhone gives a
/// small or medium widget 148 points of height in all.
enum AssistantSize {
  /// Between a widget's edge and what is in it.
  static let edge: CGFloat = 11
  /// The top line with the widget's name.
  static let header: CGFloat = 24
  /// Between two lines.
  static let gap: CGFloat = 5
}

/// The top line of a widget: its icon and name, then its own buttons.
struct AssistantHeader<Buttons: View>: View {
  private let icon: String
  private let title: String
  private let look: AssistantLook
  private let buttons: Buttons

  init(icon: String, title: String, look: AssistantLook, @ViewBuilder buttons: () -> Buttons) {
    self.icon = icon
    self.title = title
    self.look = look
    self.buttons = buttons()
  }

  var body: some View {
    HStack(spacing: 6) {
      AssistantIcon(name: icon, size: 17)
        .foregroundColor(look.accent)
        .widgetAccentable()
      Text(title)
        .font(.subheadline.weight(.semibold))
        .foregroundColor(look.text)
        .lineLimit(1)
        .minimumScaleFactor(0.8)
      Spacer(minLength: 4)
      buttons
    }
    .frame(height: AssistantSize.header)
  }
}

/// A round place to press, with an icon of Connect's set.
struct AssistantRound: View {
  let icon: String
  let look: AssistantLook
  var filled = false
  var size: CGFloat = 30

  var body: some View {
    ZStack {
      Circle().fill(filled ? look.button : look.chip)
      AssistantIcon(name: icon, size: size * 0.54)
        .foregroundColor(filled ? look.onAccent : look.accent)
    }
    .frame(width: size, height: size)
    .widgetAccentable()
    .contentShape(Rectangle())
  }
}

/// A word to press.
struct AssistantPill: View {
  let text: String
  let look: AssistantLook
  var icon: String? = nil
  var filled = true

  var body: some View {
    HStack(spacing: 4) {
      if let icon {
        AssistantIcon(name: icon, size: 12)
      }
      Text(text)
        .font(.caption.weight(.semibold))
        .lineLimit(1)
        .minimumScaleFactor(0.8)
    }
    .foregroundColor(filled ? look.onAccent : look.accent)
    .padding(.horizontal, 10)
    .frame(height: AssistantSize.header)
    .background(Capsule().fill(filled ? look.button : look.chip))
    .widgetAccentable()
    .contentShape(Rectangle())
  }
}

/// As many lines of a list as fit under each other, each `height` high. The
/// widgets differ in height from phone to phone.
struct AssistantRows<Item: Identifiable, Row: View>: View {
  private let items: [Item]
  private let height: CGFloat
  private let row: (Item) -> Row

  init(_ items: [Item], height: CGFloat, @ViewBuilder row: @escaping (Item) -> Row) {
    self.items = items
    self.height = height
    self.row = row
  }

  var body: some View {
    GeometryReader { area in
      let gap = AssistantSize.gap
      let fit = max(1, Int((area.size.height + gap) / (height + gap)))
      VStack(spacing: gap) {
        ForEach(Array(items.prefix(fit))) { item in
          row(item)
            .frame(height: height)
        }
      }
      .frame(width: area.size.width, height: area.size.height, alignment: .top)
    }
  }
}

/// Words in the middle, where the content of a widget would be.
struct AssistantNoticeText: View {
  let text: String
  let look: AssistantLook

  var body: some View {
    Text(text)
      .font(.footnote)
      .foregroundColor(look.hint)
      .multilineTextAlignment(.center)
      .lineLimit(4)
      .minimumScaleFactor(0.8)
      .padding(.horizontal, 6)
      .frame(maxWidth: .infinity, maxHeight: .infinity)
  }
}

/// Why a widget has nothing to show. "Could not load" is a button that tries
/// again where a widget can run code (iOS 17); everywhere else the tap opens
/// the app, as any tap on the widget does.
struct AssistantNoticeLine: View {
  let notice: AssistantNotice
  let words: AssistantWords
  let look: AssistantLook
  /// The kept answer that trying again asks for (AssistantShared.notes, ...);
  /// nil when the widget has nothing to load.
  var board: String? = nil

  var body: some View {
    if #available(iOS 17.0, *), notice == .offline, let board {
      Button(intent: AssistantRefreshIntent(board: board)) {
        VStack(spacing: 4) {
          AssistantNoticeText(text: words.notice(notice), look: look)
          AssistantRound(icon: "refresh", look: look, size: 26)
        }
        .contentShape(Rectangle())
      }
      .buttonStyle(.plain)
      .accessibilityLabel(Text(words.offline + " " + words.refresh))
    } else {
      AssistantNoticeText(text: words.notice(notice), look: look)
    }
  }
}

/// Connect is locked with App Lock: the widget's name and icon, nothing else.
struct AssistantLocked: View {
  let icon: String
  let title: String
  let look: AssistantLook

  var body: some View {
    VStack(spacing: 8) {
      AssistantIcon(name: icon, size: 34)
        .foregroundColor(look.accent)
        .widgetAccentable()
      Text(title)
        .font(.headline)
        .foregroundColor(look.text)
        .lineLimit(1)
        .minimumScaleFactor(0.8)
    }
    .frame(maxWidth: .infinity, maxHeight: .infinity)
  }
}

/// The frame of the Notes, Health, Ludo and Music widgets: the name on top
/// with the widget's `buttons`, then its `content`. When there is nothing to
/// show (`notice`), a line of words takes the place of both.
struct AssistantBoard<Buttons: View, Content: View>: View {
  private let icon: String
  private let title: String
  private let notice: AssistantNotice?
  private let board: String?
  private let words: AssistantWords
  private let look: AssistantLook
  private let buttons: Buttons
  private let content: Content

  /// `board`: the kept answer that "try again" asks for, nil when there is none.
  init(
    icon: String,
    title: String,
    notice: AssistantNotice?,
    board: String?,
    words: AssistantWords,
    look: AssistantLook,
    @ViewBuilder buttons: () -> Buttons,
    @ViewBuilder content: () -> Content
  ) {
    self.icon = icon
    self.title = title
    self.notice = notice
    self.board = board
    self.words = words
    self.look = look
    self.buttons = buttons()
    self.content = content()
  }

  var body: some View {
    Group {
      if notice == .locked {
        AssistantLocked(icon: icon, title: title, look: look)
      } else {
        VStack(alignment: .leading, spacing: AssistantSize.gap) {
          AssistantHeader(icon: icon, title: title, look: look) {
            if notice == nil {
              buttons
            }
          }
          if let notice {
            AssistantNoticeLine(notice: notice, words: words, look: look, board: board)
          } else {
            content
          }
        }
      }
    }
    .padding(AssistantSize.edge)
    .widgetSurface(look.surface)
  }
}
