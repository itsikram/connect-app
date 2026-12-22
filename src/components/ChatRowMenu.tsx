import React from 'react';
import { Pressable, StyleSheet, Text, View } from 'react-native';
import Icon from 'react-native-vector-icons/MaterialIcons';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import Modal from './SystemBarsModal';
import UserPP from './UserPP';
import GlassButton from './glass/GlassButton';
import GlassSheet from './glass/GlassSheet';
import { GlassMenuDivider, GlassMenuItem } from './glass/GlassMenu';
import { useTheme } from '../contexts/ThemeContext';
import { glassPalette } from '../theme/glass';
import {
  CHAT_ROW_ACTIONS,
  chatRowActionsFor,
  type ChatRowAction,
} from '../lib/chatRowActions';

export type ChatRowMenuTarget = {
  person: any;
  hasMessages: boolean;
};

type Props = {
  /** The row that was held; null closes the menu. */
  target: ChatRowMenuTarget | null;
  /** I have blocked this person. */
  blocked: boolean;
  /** The action that is running; its button shows a spinner. */
  busy: ChatRowAction | null;
  /** Shown in the question when the last try failed. */
  error?: string | null;
  onAction: (kind: ChatRowAction) => void;
  onClose: () => void;
};

/**
 * The menu of one row of the message list: Clear conversation, Delete chat,
 * Block / Unblock. Clear, delete and block ask once more in the same sheet
 * (a second modal over this one cannot be shown on iOS).
 */
export default function ChatRowMenu({
  target,
  blocked,
  busy,
  error,
  onAction,
  onClose,
}: Props) {
  const { colors, isDarkMode } = useTheme();
  const palette = glassPalette(isDarkMode);
  const insets = useSafeAreaInsets();
  const [asking, setAsking] = React.useState<ChatRowAction | null>(null);
  const personId = target?.person?._id;

  // Another row: back to the list of choices.
  React.useEffect(() => {
    setAsking(null);
  }, [personId]);

  if (!target) return null;

  const name = target.person?.fullName || 'this person';
  const running = busy !== null;
  const close = () => {
    if (running) return;
    onClose();
  };
  const back = () => {
    if (running) return;
    if (asking) setAsking(null);
    else onClose();
  };
  const choose = (kind: ChatRowAction) => {
    if (running) return;
    if (CHAT_ROW_ACTIONS[kind].confirm) setAsking(kind);
    else onAction(kind);
  };

  const question = asking ? CHAT_ROW_ACTIONS[asking].confirm : undefined;

  return (
    <Modal
      visible
      transparent
      statusBarTranslucent
      navigationBarTranslucent
      animationType="fade"
      onRequestClose={back}
    >
      <View style={styles.backdrop}>
        <Pressable
          style={[StyleSheet.absoluteFill, { backgroundColor: palette.scrim }]}
          onPress={close}
          accessibilityRole="button"
          accessibilityLabel="Close"
        />
        <GlassSheet
          visible
          style={{ marginBottom: insets.bottom + 8 }}
          contentStyle={styles.sheet}
        >
          <View accessibilityViewIsModal>
            <View style={styles.head}>
              <UserPP image={target.person?.profilePic} size={40} />
              <Text
                style={[styles.name, { color: colors.text.primary }]}
                numberOfLines={1}
                accessibilityRole="header"
              >
                {target.person?.fullName || 'User'}
              </Text>
            </View>

            {asking && question ? (
              <View style={styles.question} testID="chat-row-question">
                <Text style={[styles.title, { color: colors.text.primary }]}>
                  {question.title(name)}
                </Text>
                <Text style={[styles.text, { color: palette.muted }]}>
                  {question.text(name, target.hasMessages)}
                </Text>
                {error ? (
                  <Text
                    style={[styles.error, { color: palette.destructive }]}
                    accessibilityLiveRegion="polite"
                  >
                    {error}
                  </Text>
                ) : null}
                <View style={styles.buttons}>
                  <GlassButton
                    title="Cancel"
                    size="large"
                    disabled={running}
                    onPress={back}
                    style={styles.flex}
                  />
                  <GlassButton
                    title={question.button}
                    size="large"
                    variant="destructive"
                    loading={busy === asking}
                    onPress={() => onAction(asking)}
                    style={styles.flex}
                  />
                </View>
              </View>
            ) : (
              <View style={styles.items}>
                <GlassMenuDivider />
                {chatRowActionsFor({
                  hasMessages: target.hasMessages,
                  blocked,
                }).map(kind => {
                  const action = CHAT_ROW_ACTIONS[kind];
                  return (
                    <GlassMenuItem
                      key={kind}
                      label={busy === kind ? `${action.label}…` : action.label}
                      accessibilityLabel={action.label}
                      destructive={action.destructive}
                      disabled={running}
                      icon={
                        <Icon
                          name={action.icon}
                          size={20}
                          color={
                            action.destructive
                              ? palette.destructive
                              : colors.text.primary
                          }
                        />
                      }
                      onPress={() => choose(kind)}
                    />
                  );
                })}
                {error ? (
                  <Text
                    style={[
                      styles.error,
                      styles.errorInList,
                      { color: palette.destructive },
                    ]}
                    accessibilityLiveRegion="polite"
                  >
                    {error}
                  </Text>
                ) : null}
              </View>
            )}
          </View>
        </GlassSheet>
      </View>
    </Modal>
  );
}

const styles = StyleSheet.create({
  backdrop: { flex: 1, justifyContent: 'flex-end' },
  sheet: { paddingHorizontal: 10, paddingBottom: 12 },
  head: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 12,
    paddingHorizontal: 8,
    paddingTop: 8,
    paddingBottom: 10,
  },
  name: { flex: 1, fontSize: 17, fontWeight: '700', letterSpacing: -0.2 },
  items: { paddingBottom: 2 },
  question: { paddingHorizontal: 8, paddingTop: 4, paddingBottom: 4 },
  title: { fontSize: 17, fontWeight: '700', letterSpacing: -0.2 },
  text: { fontSize: 15, lineHeight: 20, marginTop: 6 },
  error: { fontSize: 14, lineHeight: 19, marginTop: 10 },
  errorInList: { paddingHorizontal: 12, marginBottom: 6 },
  buttons: { flexDirection: 'row', gap: 10, marginTop: 18 },
  flex: { flex: 1 },
});
