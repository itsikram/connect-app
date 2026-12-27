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

const WIDGETS: { kind: AssistantWidgetKind; label: string; note: string }[] = [
  { kind: 'panel', label: 'Connect AI', note: 'Ask field with shortcuts' },
  { kind: 'bar', label: 'Ask bar', note: 'Type or talk in one tap' },
  { kind: 'talk', label: 'Talk to Connect AI', note: 'Starts listening right away' },
];

/** Puts the Connect AI widgets on the home screen, or tells how to. */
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
        <SettingsRow label="Ask Connect AI from the home screen" note={BY_HAND} />
      )}
    </SettingsCard>
  );
};

export default AssistantWidgetsCard;
