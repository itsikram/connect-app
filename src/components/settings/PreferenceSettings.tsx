import React from 'react';
import { useTheme, type ExtendedThemeType } from '../../contexts/ThemeContext';
import { useSettings } from '../../contexts/SettingsContext';
import AssistantWidgetsCard from './AssistantWidgetsCard';
import RingtoneRow from './RingtoneRow';
import { SettingsCard, SettingsChoiceRow } from './settingsUi';
import { useSettingSaver } from './useSettingSaver';

const THEMES = [
  { value: 'default', label: 'Automatic' },
  { value: 'light', label: 'Light' },
  { value: 'dark', label: 'Dark' },
  { value: 'blue', label: 'Blue' },
  { value: 'green', label: 'Green' },
  { value: 'purple', label: 'Purple' },
];

const PreferenceSettings = () => {
  // The theme in use on this phone, which may differ from another device's.
  const { currentTheme, setTheme } = useTheme();
  const { settings } = useSettings();
  const { save, statusOf } = useSettingSaver();

  const changeTheme = async (themeMode: string) => {
    const before = currentTheme;
    void setTheme(themeMode as ExtendedThemeType);
    if (!(await save({ themeMode }))) void setTheme(before);
  };

  return (
    <>
      <SettingsCard>
        <SettingsChoiceRow
          label="Theme"
          tip="Automatic follows your phone, so Connect turns dark when your phone does."
          value={currentTheme}
          status={statusOf('themeMode')}
          options={THEMES}
          onChange={value => void changeTheme(value)}
        />
        <SettingsChoiceRow
          label="Voice language"
          tip="The language Connect listens for in voice typing and the AI assistant. Menus stay in English."
          value={settings.language === 'bn' ? 'bn' : 'eng'}
          status={statusOf('language')}
          options={[
            { value: 'eng', label: 'English' },
            { value: 'bn', label: 'বাংলা' },
          ]}
          onChange={language => void save({ language })}
        />
        <RingtoneRow />
      </SettingsCard>
      <AssistantWidgetsCard />
    </>
  );
};

export default PreferenceSettings;
