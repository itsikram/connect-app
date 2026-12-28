import AppIntents
import SwiftUI
import WidgetKit

/// The Health widget: today's score, calories, water, steps and sleep from the
/// server, and the blood pressure and heart rate that only the phone has.
/// "+250 ml" adds a glass of water without opening the app (iOS 17); every
/// other tap opens the health screen it belongs to.
struct HealthView: View {
  let entry: HealthEntry

  @Environment(\.widgetFamily) private var family
  @Environment(\.colorScheme) private var scheme
  @Environment(\.widgetRenderingMode) private var mode

  var body: some View {
    let look = AssistantLook(scheme: scheme, mode: mode)
    let words = entry.words
    let small = family == .systemSmall
    let health = entry.health ?? AssistantHealth()
    AssistantBoard(
      icon: "health",
      title: words.health,
      notice: entry.notice,
      board: AssistantShared.health,
      words: words,
      look: look
    ) {
      if !small && health.plan && health.score >= 0 {
        Text(words.score + " " + words.number(Double(health.score)))
          .font(.caption.weight(.semibold))
          .foregroundColor(look.accent)
          .lineLimit(1)
          .widgetAccentable()
      }
    } content: {
      if !health.plan {
        // No plan yet: there are no numbers of the day.
        VStack(spacing: AssistantSize.gap) {
          AssistantNoticeText(text: words.healthPlan, look: look)
          if !small, let readings = entry.readings {
            HealthReadings(readings: readings, words: words, look: look)
          }
        }
      } else if small {
        HealthSmall(health: health, words: words, look: look)
      } else {
        HealthMedium(health: health, readings: entry.readings, words: words, look: look)
      }
    }
    .widgetURL(opens(plan: health.plan))
  }

  /// A tap between the numbers: the health screen; without a plan, where one
  /// is made.
  private func opens(plan: Bool) -> URL {
    if entry.notice == nil && !plan {
      return AssistantLink.to(.health, "plan")
    }
    return AssistantLink.to(.health)
  }
}

/// How the numbers are written.
private enum HealthText {
  /// "1,200 / 2,000": how much of the goal; the amount alone without a goal.
  static func pair(_ amount: Double, _ goal: Double, _ words: AssistantWords) -> String {
    goal > 0 ? words.number(amount) + " / " + words.number(goal) : words.number(amount)
  }

  static func water(_ health: AssistantHealth, _ words: AssistantWords) -> String {
    pair(health.waterMl, health.waterTarget, words) + " " + words.ml
  }

  static func sleep(_ health: AssistantHealth, _ words: AssistantWords) -> String {
    var hours = words.decimal(health.sleep)
    if health.sleepTarget > 0 {
      hours += " / " + words.decimal(health.sleepTarget)
    }
    return hours + " " + words.hours
  }
}

private struct HealthMedium: View {
  let health: AssistantHealth
  let readings: AssistantReadings?
  let words: AssistantWords
  let look: AssistantLook

  var body: some View {
    VStack(spacing: AssistantSize.gap) {
      HStack(spacing: AssistantSize.gap) {
        HealthTile(
          icon: "fire",
          name: words.calories,
          value: HealthText.pair(health.calories, health.caloriesTarget, words),
          look: look
        )
        HealthTile(
          icon: "steps",
          name: words.steps,
          value: HealthText.pair(health.steps, health.stepTarget, words),
          look: look
        )
      }
      HStack(spacing: AssistantSize.gap) {
        HealthTile(icon: "drop", name: words.water, value: HealthText.water(health, words), look: look) {
          WaterButton(words: words, look: look)
        }
        HealthTile(icon: "sleep", name: words.sleep, value: HealthText.sleep(health, words), look: look)
          .frame(width: 104)
      }
      if let readings {
        HealthReadings(readings: readings, words: words, look: look)
      }
    }
  }
}

private struct HealthSmall: View {
  let health: AssistantHealth
  let words: AssistantWords
  let look: AssistantLook

  var body: some View {
    VStack(alignment: .leading, spacing: 3) {
      HStack(alignment: .firstTextBaseline, spacing: 5) {
        Text(health.score >= 0 ? words.number(Double(health.score)) : "–")
          .font(.system(size: 30, weight: .bold, design: .rounded))
          .foregroundColor(look.accent)
          .widgetAccentable()
        Text(words.score)
          .font(.caption)
          .foregroundColor(look.hint)
        Spacer(minLength: 0)
      }
      .lineLimit(1)
      HStack(spacing: 5) {
        AssistantIcon(name: "drop", size: 14)
          .foregroundColor(look.accent)
          .widgetAccentable()
        Text(HealthText.water(health, words))
          .font(.footnote.weight(.medium))
          .foregroundColor(look.text)
          .lineLimit(1)
          .minimumScaleFactor(0.7)
        Spacer(minLength: 0)
      }
      .accessibilityElement(children: .ignore)
      .accessibilityLabel(Text(words.water + ": " + HealthText.water(health, words)))
      Spacer(minLength: 0)
      WaterButton(words: words, look: look)
    }
    .frame(maxWidth: .infinity, maxHeight: .infinity, alignment: .topLeading)
  }
}

/// One number of the day: its icon, then "so much / of the goal". `extra`: a
/// button behind it.
private struct HealthTile<Extra: View>: View {
  private let icon: String
  private let name: String
  private let value: String
  private let look: AssistantLook
  private let extra: Extra

  init(icon: String, name: String, value: String, look: AssistantLook, @ViewBuilder extra: () -> Extra) {
    self.icon = icon
    self.name = name
    self.value = value
    self.look = look
    self.extra = extra()
  }

  var body: some View {
    HStack(spacing: 4) {
      HStack(spacing: 5) {
        AssistantIcon(name: icon, size: 15)
          .foregroundColor(look.accent)
          .widgetAccentable()
        Text(value)
          .font(.footnote.weight(.medium))
          .foregroundColor(look.text)
          .lineLimit(1)
          .minimumScaleFactor(0.7)
      }
      .accessibilityElement(children: .ignore)
      .accessibilityLabel(Text(name + ": " + value))
      Spacer(minLength: 0)
      extra
    }
    .padding(.leading, 9)
    .padding(.trailing, 5)
    .frame(maxWidth: .infinity, maxHeight: .infinity)
    .background(RoundedRectangle(cornerRadius: 12, style: .continuous).fill(look.chip))
  }
}

private extension HealthTile where Extra == EmptyView {
  init(icon: String, name: String, value: String, look: AssistantLook) {
    self.init(icon: icon, name: name, value: value, look: look) {
      EmptyView()
    }
  }
}

/// "+250 ml": a glass of water more, without opening the app. Before iOS 17 a
/// widget cannot do that, so there is no button: the tap opens the app.
private struct WaterButton: View {
  let words: AssistantWords
  let look: AssistantLook

  var body: some View {
    if #available(iOS 17.0, *) {
      Button(intent: AssistantWaterIntent()) {
        AssistantPill(text: words.addWater, look: look)
      }
      .buttonStyle(.plain)
    }
  }
}

/// The newest blood pressure and heart rate; each opens its own screen.
private struct HealthReadings: View {
  let readings: AssistantReadings
  let words: AssistantWords
  let look: AssistantLook

  var body: some View {
    HStack(spacing: AssistantSize.gap) {
      if readings.hasPressure {
        Link(destination: AssistantLink.to(.health, "pressure")) {
          chip(words.pressure, words.digits("\(readings.systolic)/\(readings.diastolic)"))
        }
      }
      if readings.hasHeart {
        Link(destination: AssistantLink.to(.health, "heart")) {
          chip(words.heart, words.digits(String(readings.bpm)) + " " + words.bpm)
        }
      }
    }
    .frame(height: AssistantSize.header)
  }

  private func chip(_ name: String, _ value: String) -> some View {
    HStack(spacing: 5) {
      Text(name)
        .font(.caption)
        .foregroundColor(look.hint)
      Text(value)
        .font(.caption.weight(.semibold))
        .foregroundColor(look.text)
    }
    .lineLimit(1)
    .minimumScaleFactor(0.75)
    .padding(.horizontal, 10)
    .frame(maxWidth: .infinity, maxHeight: .infinity)
    .background(Capsule().fill(look.chip))
    .contentShape(Rectangle())
  }
}
