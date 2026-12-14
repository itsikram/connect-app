# Settings

Matches the website (`web/src/pages/Settings.js` and `web/src/components/setting/`):
same sections, same words, same help texts. Change both together.

- `sections.ts`: the list of sections. `navigate('Settings', { tab: 'privacy' })`
  opens one directly; without `tab` the list shows.
- `settingsUi.tsx`: the shared rows. Each has a `tip`, opened by the "?".
- `useSettingSaver()`: saves a switch or choice at once and puts the old value
  back if the server refuses it. Only pages with text to type have a Save
  button (`SettingsSaveBarContext`).

Only add a setting that something really reads.
