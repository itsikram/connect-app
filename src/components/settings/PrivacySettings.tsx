import React from 'react';
import { useSettings } from '../../contexts/SettingsContext';
import {
  SettingsCard,
  SettingsSelectRow,
  SettingsSwitchRow,
} from './settingsUi';
import { useSettingSaver } from './useSettingSaver';
import { PLAY_STORE } from '../../config/store';
import { useToast } from '../../contexts/ToastContext';
import { modeOf, requestLocationPermission } from '../../lib/nearbyPeople';
import { LAN_SETTING_LABEL, lanAllowed, useLanAllowed } from '../../lib/lan/allowed';
import { lanLinkNative } from '../../lib/lan/native';

/** The assistant in older app versions stored its own words for these. */
const readVisibility = (value?: string) => {
  if (value === 'om' || value === 'private' || value === 'only-me') return 'om';
  if (value === 'fof' || value === 'friends' || value === 'connects') return 'fof';
  return 'public';
};

const PrivacySettings = () => {
  const { settings } = useSettings();
  const { save, statusOf } = useSettingSaver();
  const { showInfo } = useToast();
  const lanOn = useLanAllowed();

  // People nearby needs the phone's location; its own question belongs right
  // after the tap that turns the feature on.
  const setNearbyPeople = async (nearbyPeople: boolean) => {
    const allowed = nearbyPeople ? await requestLocationPermission() : true;
    const saved = await save({ nearbyPeople });
    if (saved && !allowed) {
      showInfo('Allow Location for Connect in your phone settings to use People nearby.', 6000);
    }
  };

  return (
    <SettingsCard>
      <SettingsSelectRow
        label="Who can see your posts"
        tip="Covers your posts, videos and stories, old ones too. Each post's own audience still applies on top. Anything other than Everyone also keeps your profile out of Google."
        value={readVisibility(settings.postVisibility)}
        status={statusOf('postVisibility')}
        options={[
          { value: 'public', label: 'Everyone' },
          { value: 'fof', label: 'Connects and their connects' },
          { value: 'om', label: 'Only me' },
        ]}
        onChange={postVisibility => void save({ postVisibility })}
      />
      <SettingsSelectRow
        label="Who can send you connect requests"
        tip="People outside your choice see a message that you aren't accepting requests from them."
        value={readVisibility(settings.connectRequestVisibility)}
        status={statusOf('connectRequestVisibility')}
        options={[
          { value: 'public', label: 'Everyone' },
          { value: 'fof', label: 'Connects of your connects' },
          { value: 'om', label: 'No one' },
        ]}
        onChange={connectRequestVisibility => void save({ connectRequestVisibility })}
      />
      {/* The Google Play version never reads the phone's location. */}
      {PLAY_STORE ? null : (
        <SettingsSwitchRow
          label="Share my location"
          tip="Your connects can see where you are in the chat info and on nearby places. Turn it off to hide it from everyone."
          value={settings.isShareLocation !== false}
          status={statusOf('isShareLocation')}
          onValueChange={isShareLocation => void save({ isShareLocation })}
        />
      )}
      {PLAY_STORE ? null : (
        <SettingsSwitchRow
          label="People nearby"
          tip="Get a popup when someone new on Connect is close by, and let them find you the same way. It uses your location while Connect is open. Nobody sees where you are, only that you are nearby."
          value={modeOf(settings.nearbyPeople) === 'on'}
          status={statusOf('nearbyPeople')}
          onValueChange={nearbyPeople => void setNearbyPeople(nearbyPeople)}
        />
      )}
      {lanLinkNative.supported ? (
        <SettingsSwitchRow
          label={LAN_SETTING_LABEL}
          tip="Chat, call and use the walkie-talkie with people on the same Wi-Fi or hotspot when there is no internet. You compare a number once with each person. Kept on this phone."
          value={lanOn !== false}
          onValueChange={on => lanAllowed.set(on)}
        />
      ) : null}
      <SettingsSelectRow
        label="Call recording requests"
        tip="When someone in a call taps Record, you're asked first, and you both see a badge while it records. Always decline says no for you every time, without asking. Recordings stay on the device of the person who recorded."
        value={settings.callRecordingRequests === 'decline' ? 'decline' : 'ask'}
        status={statusOf('callRecordingRequests')}
        options={[
          { value: 'ask', label: 'Ask me' },
          { value: 'decline', label: 'Always decline' },
        ]}
        onChange={callRecordingRequests => void save({ callRecordingRequests })}
      />
    </SettingsCard>
  );
};

export default PrivacySettings;
