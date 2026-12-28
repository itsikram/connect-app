import SwiftUI
import WidgetKit

/// The Ludo widget: who invited me, then my games and whose turn it is. A
/// board cannot be played in a widget, so every line opens its game in the app
/// (an invitation: on the seat that is kept for me).
struct LudoView: View {
  let entry: LudoEntry

  @Environment(\.widgetFamily) private var family
  @Environment(\.colorScheme) private var scheme
  @Environment(\.widgetRenderingMode) private var mode

  var body: some View {
    let look = AssistantLook(scheme: scheme, mode: mode)
    let words = entry.words
    let lines = LudoLine.all(of: entry.ludo, words: words)
    // iOS gives a small widget one tap for all of it: it shows the first line
    // only, and the tap is that line's.
    let small = family == .systemSmall
    AssistantBoard(
      icon: "dice",
      title: words.ludo,
      notice: entry.notice,
      board: AssistantShared.ludo,
      words: words,
      look: look
    ) {
      if !small {
        Link(destination: AssistantLink.to(.ludo)) {
          AssistantPill(text: words.newGame, look: look, icon: "add", filled: lines.isEmpty)
        }
      }
    } content: {
      if lines.isEmpty {
        AssistantNoticeText(text: words.ludoNone, look: look)
      } else if small {
        LudoFirst(line: lines[0], more: lines.count - 1, words: words, look: look)
      } else {
        AssistantRows(lines, height: 34) { line in
          Link(destination: line.url) {
            LudoRow(line: line, look: look)
          }
        }
      }
    }
    .widgetURL(opens(small: small, first: lines.first))
  }

  /// A tap between the lines: Ludo in the app. On a small widget: its one line.
  private func opens(small: Bool, first: LudoLine?) -> URL {
    if small && entry.notice == nil, let first {
      return first.url
    }
    return AssistantLink.to(.ludo)
  }
}

/// An invitation or a game, as one line.
private struct LudoLine: Identifiable {
  let id: String
  let text: String
  /// "Join", "Your turn", "Waiting", "Paused" or "Not started".
  let state: String
  /// Something for me to do: an invitation, or my turn.
  let calls: Bool
  let invitation: Bool
  let url: URL

  /// The invitations first, then the games, my turn first.
  static func all(of ludo: AssistantLudo?, words: AssistantWords) -> [LudoLine] {
    guard let ludo else { return [] }
    var lines: [LudoLine] = []
    for invite in ludo.invites {
      lines.append(LudoLine(
        id: invite.id,
        text: words.invited(by: invite.name),
        state: words.join,
        calls: true,
        invitation: true,
        url: AssistantLink.to(.ludo, invite.game, String(invite.slot))
      ))
    }
    for game in ludo.games {
      var state = words.waiting
      if game.paused {
        state = words.paused
      } else if !game.started {
        state = words.notStarted
      } else if game.turn {
        state = words.yourTurn
      }
      lines.append(LudoLine(
        id: game.id,
        text: words.game(with: game.names),
        state: state,
        calls: game.turn,
        invitation: false,
        // Without an id that may travel in a link: Ludo's own list.
        url: game.game.isEmpty ? AssistantLink.to(.ludo) : AssistantLink.to(.ludo, game.game)
      ))
    }
    return lines
  }
}

private struct LudoRow: View {
  let line: LudoLine
  let look: AssistantLook

  var body: some View {
    HStack(spacing: 8) {
      Text(line.text)
        .font(.subheadline.weight(.medium))
        .foregroundColor(look.text)
        .lineLimit(1)
      Spacer(minLength: 0)
      LudoState(line: line, look: look)
    }
    .padding(.leading, 10)
    .padding(.trailing, line.invitation ? 5 : 10)
    .frame(maxWidth: .infinity, maxHeight: .infinity)
    .background(RoundedRectangle(cornerRadius: 12, style: .continuous).fill(look.chip))
    .contentShape(Rectangle())
  }
}

/// "Join" looks like a button; the state of a game is a word, strong when it
/// is my turn.
private struct LudoState: View {
  let line: LudoLine
  let look: AssistantLook

  var body: some View {
    if line.invitation {
      AssistantPill(text: line.state, look: look)
    } else {
      Text(line.state)
        .font(.caption.weight(line.calls ? .semibold : .regular))
        .foregroundColor(line.calls ? look.accent : look.hint)
        .lineLimit(1)
        .widgetAccentable(line.calls)
    }
  }
}

/// The small widget: the first line, written large.
private struct LudoFirst: View {
  let line: LudoLine
  /// How many lines there are besides this one.
  let more: Int
  let words: AssistantWords
  let look: AssistantLook

  var body: some View {
    VStack(alignment: .leading, spacing: 4) {
      Text(line.text)
        .font(.subheadline.weight(.medium))
        .foregroundColor(look.text)
        .lineLimit(3)
        .minimumScaleFactor(0.8)
      Spacer(minLength: 0)
      HStack(spacing: 6) {
        LudoState(line: line, look: look)
        Spacer(minLength: 0)
        if more > 0 {
          Text("+" + words.number(Double(more)))
            .font(.caption)
            .foregroundColor(look.hint)
            .lineLimit(1)
        }
      }
    }
    .frame(maxWidth: .infinity, maxHeight: .infinity, alignment: .topLeading)
  }
}
