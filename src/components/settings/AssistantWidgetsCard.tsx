import React, { useEffect, useState } from 'react';
import { Platform } from 'react-native';
import { useToast } from '../../contexts/ToastContext';
import {
  addAssistantWidget,
  canAddAssistantWidget,
  hasAssistantWidgets,
  type AssistantWidgetKind,
} from '../../lib/assistantWidget';
import { SettingsButton, SettingsCard, SettingsRow } from './settingsUi';

const BY_HAND =
  Platform.OS === 'ios'
    ? 'Touch and hold your Home Screen, tap Edit, then Add Widget, and choose Connect. Some also fit on the Lock Screen.'
    : 'Touch and hold your home screen, tap Widgets, and choose Connect.';

// They work on the home screen itself. Only Android asks in a window of its own.
const ABOUT =
  'Connect AI, Notes, Health, Ludo and Music. Your tasks and what is new show right in the widget.' +
  (Platform.OS === 'android' ? ' You ask in a small window, without opening Connect.' : '');

const WIDGETS: { kind: AssistantWidgetKind; label: string; note: string }[] = [
  { kind: 'panel', label: 'Connect AI', note: 'Your tasks and what is new, right in the widget' },
  { kind: 'bar', label: 'Ask bar', note: 'Ask in a small window, without opening Connect' },
  { kind: 'talk', label: 'Talk to Connect AI', note: 'Starts listening right away' },
  { kind: 'notes', label: 'Notes', note: 'Read and write notes on the home screen' },
  { kind: 'health', label: 'Health', note: 'Water, steps and more, added without opening Connect' },
  { kind: 'ludo', label: 'Ludo', note: 'Your games and invitations' },
  { kind: 'music', label: 'Music', note: 'Play, pause and skip' },
];

/** Puts the Connect widgets on the home screen, or tells how to. */
const AssistantWidgetsCard = () => {
  const { showInfo } = useToast();
  // Only Android can be asked by the app, and not every home screen takes part.
  const [canAdd, setCanAdd] = useState(false);
  useEffect(() => {
    let active = true;
    void canAddAssistantWidget().then(can => {
      if (active) setCanAdd(can);
    });
    return () => {
      active = false;
    };
  }, []);

  if (!hasAssistantWidgets()) return null;

  const add = async (kind: AssistantWidgetKind) => {
    if (!(await addAssistantWidget(kind))) showInfo(BY_HAND);
  };

  return (
    <SettingsCard title="Home screen widgets">
      {canAdd ? (
        WIDGETS.map(({ kind, label, note }) => (
          <SettingsRow key={kind} label={label} note={note}>
            <SettingsButton
              title="Add"
              onPress={() => void add(kind)}
              accessibilityLabel={`Add the ${label} widget to the home screen`}
            />
          </SettingsRow>
        ))
      ) : (
        <SettingsRow label="Use Connect from the home screen" note={`${ABOUT} ${BY_HAND}`} />
      )}
    </SettingsCard>
  );
};

export default AssistantWidgetsCard;
