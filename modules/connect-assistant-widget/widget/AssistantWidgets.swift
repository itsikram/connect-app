import SwiftUI
import WidgetKit

// The Connect AI widgets for the iPhone's Home Screen, Lock Screen and StandBy.
//
// They hold nothing personal (a Home Screen is seen by others, and Connect can
// be locked), so there is nothing to refresh: only the language changes, and
// then the app asks for a redraw (ConnectAssistantWidgetModule.swift).
//
// plugins/withAssistantWidget.js puts this folder, and AssistantShared.swift
// and ConnectShareHandoff.swift from the app's modules, in an extension of its
// own. Android has the same widgets: android/.../assistant/AssistantWidgets.kt.

@main
struct ConnectAssistantWidgets: WidgetBundle {
  var body: some Widget {
    AskWidget()
    TalkWidget()
  }
}

/// Medium and large: the ask field and shortcuts. On the Lock Screen: one line.
struct AskWidget: Widget {
  var body: some WidgetConfiguration {
    StaticConfiguration(kind: "ConnectAssistantAsk", provider: AssistantProvider()) { entry in
      AskView(words: entry.words)
    }
    .configurationDisplayName("Connect AI")
    .description("Ask anything, or start with a shortcut.")
    .supportedFamilies([.systemMedium, .systemLarge, .accessoryRectangular, .accessoryInline])
    .withoutSystemMargins()
  }
}

/// Small, and round on the Lock Screen: starts listening at once.
struct TalkWidget: Widget {
  var body: some WidgetConfiguration {
    StaticConfiguration(kind: "ConnectAssistantTalk", provider: AssistantProvider()) { entry in
      TalkView(words: entry.words)
    }
    .configurationDisplayName("Talk to Connect AI")
    .description("Starts listening right away, in Bangla or English.")
    .supportedFamilies([.systemSmall, .accessoryCircular])
  }
}

struct AssistantEntry: TimelineEntry {
  let date: Date
  let words: AssistantWords
}

struct AssistantProvider: TimelineProvider {
  func placeholder(in context: Context) -> AssistantEntry { now() }

  func getSnapshot(in context: Context, completion: @escaping (AssistantEntry) -> Void) {
    completion(now())
  }

  func getTimeline(in context: Context, completion: @escaping (Timeline<AssistantEntry>) -> Void) {
    completion(Timeline(entries: [now()], policy: .never))
  }

  private func now() -> AssistantEntry {
    AssistantEntry(date: Date(), words: AssistantWords.current())
  }
}
