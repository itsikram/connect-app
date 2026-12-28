import AppIntents
import SwiftUI
import UIKit
import WidgetKit

/// The Music widget: the song of the app's player, with previous, play or
/// pause, and next.
///
/// A widget cannot play anything. While the app runs with its player (it says
/// so itself: AssistantMusic.alive), the buttons tell the app what to do
/// (AssistantMusicIntent, iOS 17). Otherwise the whole widget is one link that
/// opens the player.
struct MusicView: View {
  let entry: MusicEntry

  @Environment(\.widgetFamily) private var family
  @Environment(\.colorScheme) private var scheme
  @Environment(\.widgetRenderingMode) private var mode

  var body: some View {
    let look = AssistantLook(scheme: scheme, mode: mode)
    let words = entry.words
    let small = family == .systemSmall
    AssistantBoard(
      icon: "music",
      title: words.music,
      notice: entry.notice,
      board: nil,
      words: words,
      look: look
    ) {
      EmptyView()
    } content: {
      if let music = entry.music, music.song {
        if small {
          VStack(alignment: .leading, spacing: 6) {
            MusicTitle(music: music, words: words, look: look, large: false)
            Spacer(minLength: 0)
            MusicButtons(music: music, words: words, look: look, size: 32)
          }
          .frame(maxWidth: .infinity, maxHeight: .infinity, alignment: .topLeading)
        } else {
          HStack(spacing: 12) {
            MusicCover(picture: entry.cover, look: look)
            VStack(alignment: .leading, spacing: 6) {
              MusicTitle(music: music, words: words, look: look, large: true)
              Spacer(minLength: 0)
              MusicButtons(music: music, words: words, look: look, size: 34)
            }
            .frame(maxWidth: .infinity, maxHeight: .infinity, alignment: .topLeading)
          }
        }
      } else {
        AssistantNoticeText(text: words.musicNone, look: look)
      }
    }
    .widgetURL(AssistantLink.to(.music))
  }
}

private struct MusicTitle: View {
  let music: AssistantMusic
  let words: AssistantWords
  let look: AssistantLook
  let large: Bool

  var body: some View {
    Text(music.title.isEmpty ? words.music : music.title)
      .font(large ? Font.headline : Font.subheadline.weight(.semibold))
      .foregroundColor(look.text)
      .lineLimit(2)
      .multilineTextAlignment(.leading)
  }
}

/// The song's picture, when the provider could get a small copy of it
/// (AssistantData.cover); the music icon otherwise, and on tinted and clear
/// widgets, where a picture would become a blot of one colour.
private struct MusicCover: View {
  let picture: UIImage?
  let look: AssistantLook

  var body: some View {
    ZStack {
      RoundedRectangle(cornerRadius: 14, style: .continuous)
        .fill(look.chip)
      if let picture, !look.flat {
        Image(uiImage: picture)
          .resizable()
          .scaledToFill()
          .accessibilityHidden(true)
      } else {
        AssistantIcon(name: "music", size: 36)
          .foregroundColor(look.accent)
          .widgetAccentable()
      }
    }
    .frame(width: 88, height: 88)
    .clipShape(RoundedRectangle(cornerRadius: 14, style: .continuous))
  }
}

private struct MusicButtons: View {
  let music: AssistantMusic
  let words: AssistantWords
  let look: AssistantLook
  let size: CGFloat

  var body: some View {
    if #available(iOS 17.0, *), music.alive {
      HStack(spacing: 10) {
        Button(intent: AssistantMusicIntent(command: "prev")) {
          AssistantRound(icon: "prev", look: look, size: size)
        }
        .buttonStyle(.plain)
        .accessibilityLabel(Text(words.previous))
        Button(intent: AssistantMusicIntent(command: "toggle")) {
          AssistantRound(icon: music.playing ? "pause" : "play", look: look, filled: true, size: size + 6)
        }
        .buttonStyle(.plain)
        .accessibilityLabel(Text(music.playing ? words.pause : words.play))
        Button(intent: AssistantMusicIntent(command: "next")) {
          AssistantRound(icon: "next", look: look, size: size)
        }
        .buttonStyle(.plain)
        .accessibilityLabel(Text(words.next))
      }
    } else {
      // No button can reach the player now: one sign that a tap opens it.
      AssistantRound(icon: "play", look: look, filled: true, size: size + 6)
        .accessibilityHidden(true)
    }
  }
}
