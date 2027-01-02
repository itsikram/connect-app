import React from 'react';
import { StyleSheet, Text, View } from 'react-native';
import { useTheme } from '../../contexts/ThemeContext';
import type { AssistantProfile } from '../../assistant/assistantState';
import type { AssistantTexts } from '../../assistant/assistantTexts';
import { SettingsChoiceRow, SettingsInput, SettingsRow } from '../settings/settingsUi';

/** Small pieces shared by the Personal AI's setup and its settings page. */
export const Hint = ({ children, problem }: { children: React.ReactNode; problem?: boolean }) => {
  const { colors } = useTheme();
  return (
    <Text
      style={[styles.hint, { color: problem ? colors.status.error : colors.text.secondary }]}
      accessibilityLiveRegion="polite"
      accessibilityRole={problem ? 'alert' : undefined}
    >
      {children}
    </Text>
  );
};

export const Points = ({ lines }: { lines: string[] }) => {
  const { colors } = useTheme();
  return (
    <View style={styles.points}>
      {lines.map(line => (
        <View key={line} style={styles.point}>
          <View style={[styles.dot, { backgroundColor: colors.primary }]} />
          <Text style={[styles.pointText, { color: colors.text.primary }]}>{line}</Text>
        </View>
      ))}
    </View>
  );
};

type FieldProps = {
  t: AssistantTexts;
  value: AssistantProfile;
  onChange: (patch: Partial<AssistantProfile>) => void;
};
export const NameFields = ({ t, value, onChange }: FieldProps) => (
  <>
    <SettingsRow label={t.name} tip={t.nameHelp} stacked>
      <SettingsInput
        value={value.name}
        onChangeText={name => onChange({ name: name.slice(0, 30) })}
        placeholder={t.namePlaceholder}
        accessibilityLabel={t.name}
        autoCapitalize="words"
      />
    </SettingsRow>
    <SettingsRow label={t.callMe} stacked>
      <SettingsInput
        value={value.callMe}
        onChangeText={callMe => onChange({ callMe: callMe.slice(0, 30) })}
        placeholder={t.callMePlaceholder}
        accessibilityLabel={t.callMe}
        autoCapitalize="words"
      />
    </SettingsRow>
  </>
);

const optionsOf = (labels: Record<string, string>) => Object.entries(labels).map(([value, label]) => ({ value, label }));
export const TalkFields = ({ t, value, onChange }: FieldProps) => (
  <>
    <SettingsChoiceRow
      label={t.language}
      value={value.language}
      options={optionsOf(t.languages)}
      onChange={language => onChange({ language: language as AssistantProfile['language'] })}
    />
    <SettingsChoiceRow
      label={t.style}
      value={value.style}
      options={optionsOf(t.styles)}
      onChange={style => onChange({ style: style as AssistantProfile['style'] })}
    />
  </>
);

export const memoryFacts = (t: AssistantTexts) => [t.memoryHow, t.memoryOnlyAsked, t.memoryPrivacy, t.noSecrets];

const styles = StyleSheet.create({
  hint: { fontSize: 13, lineHeight: 18, paddingHorizontal: 16, paddingVertical: 8 },
  points: { paddingHorizontal: 16, paddingVertical: 8, gap: 10 },
  point: { flexDirection: 'row', gap: 10 },
  dot: { width: 7, height: 7, borderRadius: 4, marginTop: 7 },
  pointText: { flex: 1, fontSize: 14, lineHeight: 20 },
});
