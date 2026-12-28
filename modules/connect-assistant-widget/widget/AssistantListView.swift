import AppIntents
import SwiftUI
import WidgetKit

/// The Connect AI widget showing one of its lists in place of its shortcuts:
/// the open tasks, each with a round button that finishes it, or the newest
/// notifications. As on Android (layout/assistant_panel_list.xml).
///
/// Only since iOS 17: before that a widget cannot change what it shows on a
/// tap, and the two shortcuts open the app.
@available(iOS 17.0, *)
struct AssistantListView: View {
  let entry: AssistantEntry
  let look: AssistantLook
  /// The large widget: its lines have more room.
  let tall: Bool

  var body: some View {
    let words = entry.words
    let tasks = entry.mode == AssistantShared.tasks
    let items = entry.page?.items ?? []
    VStack(spacing: 4) {
      HStack(spacing: 4) {
        Button(intent: AssistantShowIntent(mode: AssistantShared.home)) {
          AssistantRound(icon: "back", look: look)
        }
        .buttonStyle(.plain)
        .accessibilityLabel(Text(words.back))
        Text(title(words, tasks: tasks))
          .font(.callout.weight(.semibold))
          .foregroundColor(look.text)
          .lineLimit(1)
          .minimumScaleFactor(0.8)
          .padding(.leading, 4)
        Spacer(minLength: 4)
        Button(intent: AssistantRefreshIntent(board: entry.mode)) {
          AssistantRound(icon: "refresh", look: look)
        }
        .buttonStyle(.plain)
        .accessibilityLabel(Text(words.refresh))
      }
      if !items.isEmpty {
        AssistantRows(items, height: tall ? 32 : 27) { item in
          if tasks {
            TaskRow(item: item, words: words, look: look)
          } else {
            UpdateRow(item: item, look: look)
          }
        }
      } else if let notice = entry.notice {
        AssistantNoticeLine(notice: notice, words: words, look: look, board: entry.mode)
      } else {
        AssistantNoticeText(text: tasks ? words.tasksNone : words.updatesNone, look: look)
      }
    }
  }

  /// "My tasks · 3": the open tasks, or the notifications nobody has seen.
  private func title(_ words: AssistantWords, tasks: Bool) -> String {
    let name = tasks ? words.tasks : words.updates
    let count = entry.page?.count ?? 0
    return count > 0 ? name + " · " + words.number(Double(count)) : name
  }
}

@available(iOS 17.0, *)
private struct TaskRow: View {
  let item: AssistantItem
  let words: AssistantWords
  let look: AssistantLook

  var body: some View {
    HStack(spacing: 4) {
      Button(intent: AssistantDoneIntent(id: item.id)) {
        AssistantIcon(name: "circle", size: 21)
          .foregroundColor(look.accent)
          .widgetAccentable()
          .frame(width: 30)
          .frame(maxHeight: .infinity)
          .contentShape(Rectangle())
      }
      .buttonStyle(.plain)
      .accessibilityLabel(Text(words.done + ": " + item.text))
      Text(item.text)
        .font(.subheadline)
        .foregroundColor(look.text)
        .lineLimit(1)
      Spacer(minLength: 0)
    }
  }
}

private struct UpdateRow: View {
  let item: AssistantItem
  let look: AssistantLook

  var body: some View {
    HStack(spacing: 4) {
      // The dot: nobody has seen this one yet.
      Circle()
        .fill(look.accent)
        .frame(width: 7, height: 7)
        .opacity(item.marked ? 1 : 0)
        .widgetAccentable()
        .frame(width: 30)
      Text(item.text)
        .font(.subheadline)
        .foregroundColor(look.text)
        .lineLimit(1)
      Spacer(minLength: 0)
    }
  }
}
