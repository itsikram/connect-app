import SwiftUI
import WidgetKit

/// The Notes widget: the newest notes, each with a grey line of its text.
/// A note opens in the app, and so does "+" for a new one: a widget on iPhone
/// has nowhere to type.
struct NotesView: View {
  let entry: NotesEntry

  @Environment(\.widgetFamily) private var family
  @Environment(\.colorScheme) private var scheme
  @Environment(\.widgetRenderingMode) private var mode

  var body: some View {
    let look = AssistantLook(scheme: scheme, mode: mode)
    let words = entry.words
    // iOS gives a small widget one tap for all of it: no buttons of its own.
    let small = family == .systemSmall
    AssistantBoard(
      icon: "note",
      title: words.notes,
      notice: entry.notice,
      board: AssistantShared.notes,
      words: words,
      look: look
    ) {
      if !small {
        Link(destination: AssistantLink.to(.note, "new")) {
          AssistantRound(icon: "add", look: look, filled: true, size: AssistantSize.header)
        }
        .accessibilityLabel(Text(words.newNote))
      }
    } content: {
      if entry.notes.isEmpty {
        AssistantNoticeText(text: words.notesNone, look: look)
      } else {
        AssistantRows(entry.notes, height: 45) { note in
          NoteRow(note: note, untitled: words.untitled, look: look, linked: !small)
        }
      }
    }
    .widgetURL(opens(small: small))
  }

  /// A tap between the notes: the list in the app. On a small widget without
  /// notes: a new note.
  private func opens(small: Bool) -> URL {
    if small && entry.notice == nil && entry.notes.isEmpty {
      return AssistantLink.to(.note, "new")
    }
    return AssistantLink.to(.notes)
  }
}

private struct NoteRow: View {
  let note: AssistantNote
  let untitled: String
  let look: AssistantLook
  let linked: Bool

  var body: some View {
    if linked {
      Link(destination: AssistantLink.to(.note, note.id)) {
        label
      }
    } else {
      label
    }
  }

  /// The title, and under it the start of the text. A note without a title
  /// shows its text in the title's place.
  private var label: some View {
    let first = note.title.isEmpty ? note.text : note.title
    let second = note.title.isEmpty ? "" : note.text
    return VStack(alignment: .leading, spacing: 1) {
      Text(first.isEmpty ? untitled : first)
        .font(.subheadline.weight(.medium))
        .foregroundColor(look.text)
        .lineLimit(1)
      if !second.isEmpty {
        Text(second)
          .font(.caption)
          .foregroundColor(look.hint)
          .lineLimit(1)
      }
    }
    .padding(.horizontal, 10)
    .frame(maxWidth: .infinity, maxHeight: .infinity, alignment: .leading)
    .background(RoundedRectangle(cornerRadius: 12, style: .continuous).fill(look.chip))
    .contentShape(Rectangle())
  }
}
