import React from 'react';
import { StyleSheet, Text, TouchableOpacity, View } from 'react-native';
import Modal from '../SystemBarsModal';
import Icon from 'react-native-vector-icons/MaterialIcons';
import FaIcon from 'react-native-vector-icons/FontAwesome5';
import { useAppLockShown } from '../../lib/appLockState';
import { formatRecordingTime, type CallRecordingState } from '../../hooks/useCallRecording';

/*
 * The call screen's recording pieces (state: hooks/useCallRecording):
 * the Record button, the "Recording" badge both people see, and the
 * question the other person answers before anything is recorded.
 */

/** Record / Asking… Cancel / Stop, next to the Captions button. */
export const CallRecordButton: React.FC<{ recording: CallRecordingState; disabled?: boolean }> = ({ recording, disabled }) => {
  const { mine, peer, request, cancel, stop } = recording;
  let label = 'Record';
  let icon = 'radio-button-checked';
  let onPress: (() => void) | undefined = request;
  let a11y = `Ask ${peer} to record this call`;
  if (mine === 'asking') {
    label = `Asking ${peer}… Cancel`;
    icon = 'close';
    onPress = cancel;
    a11y = 'Cancel the recording request';
  } else if (mine === 'starting') {
    label = 'Starting…';
    onPress = undefined;
    a11y = 'Recording is starting';
  } else if (mine === 'recording') {
    label = 'Stop recording';
    icon = 'stop';
    onPress = stop;
    a11y = 'Stop recording and save it on this phone';
  } else if (mine === 'saving') {
    label = 'Saving…';
    onPress = undefined;
    a11y = 'Saving the recording';
  }
  return (
    <TouchableOpacity
      accessibilityRole="button"
      accessibilityLabel={a11y}
      accessibilityState={{ disabled: disabled || !onPress, busy: mine === 'starting' || mine === 'saving' }}
      disabled={disabled || !onPress}
      style={[
        styles.button,
        mine === 'recording' && styles.buttonRecording,
        mine === 'asking' && styles.buttonAsking,
        (disabled || !onPress) && mine === 'idle' && styles.buttonDisabled,
      ]}
      onPress={onPress}
    >
      <Icon name={icon} size={18} color="#fff" />
      <Text style={styles.buttonText} numberOfLines={1}>{label}</Text>
    </TouchableOpacity>
  );
};

/** "● Recording 01:23" (me) or "Rahim is recording 01:23", for both people. */
export const CallRecordingBadge: React.FC<{ recording: CallRecordingState; compact?: boolean }> = ({ recording, compact }) => {
  const { mine, theirs, peer, elapsedMs, theirElapsedMs } = recording;
  const mineOn = mine === 'recording';
  if (!mineOn && !theirs) return null;
  const time = formatRecordingTime(mineOn ? elapsedMs : theirElapsedMs);
  const text = mineOn ? `Recording ${time}` : compact ? `Recorded ${time}` : `${peer} is recording ${time}`;
  return (
    <View
      style={[styles.badge, compact && styles.badgeCompact]}
      accessibilityRole="text"
      accessibilityLiveRegion="polite"
      accessibilityLabel={mineOn ? `You are recording this call, ${time}` : `${peer} is recording this call, ${time}`}
      pointerEvents="none"
    >
      <View style={styles.dot} />
      <Text style={[styles.badgeText, compact && styles.badgeTextCompact]} numberOfLines={1}>{text}</Text>
    </View>
  );
};

/** A short line under the buttons ("Rahim declined the recording"). */
export const CallRecordingNotice: React.FC<{ recording: CallRecordingState }> = ({ recording }) => {
  if (!recording.notice) return null;
  return (
    <TouchableOpacity onPress={recording.dismissNotice} accessibilityRole="alert" style={styles.notice}>
      <Text style={styles.noticeText}>{recording.notice.text}</Text>
    </TouchableOpacity>
  );
};

/**
 * "<name> wants to record this call": Allow / Decline. Waits while the app
 * lock covers the screen (it must not open over it).
 * inline: drawn inside the call screen (which may itself be a Modal: iOS
 * shows one modal at a time); otherwise its own Modal (call minimized).
 */
export const CallRecordingPrompt: React.FC<{
  recording: CallRecordingState;
  callKind: 'audio' | 'video';
  inline?: boolean;
}> = ({ recording, callKind, inline }) => {
  const lockShown = useAppLockShown();
  const { prompt, allow, decline } = recording;
  if (!prompt) return null;
  const name = String(prompt.name || recording.peer || 'They').trim() || 'They';
  const what = callKind === 'video' || prompt.kind === 'video' ? 'voices and video' : 'voices';
  const card = (
    <View style={[styles.backdrop, inline && styles.inline]}>
        <View style={styles.card} accessibilityRole="alert" accessibilityViewIsModal>
          <View style={styles.cardIcon}>
            <FaIcon name="phone-record" size={22} color="#06acce" />
          </View>
          <Text style={styles.title}>{`${name} wants to record this call`}</Text>
          <Text style={styles.body}>
            {`Both ${what} will be saved on ${name}'s device. You'll both see a Recording badge while it records.`}
          </Text>
          <View style={styles.actions}>
            <TouchableOpacity style={styles.action} onPress={decline} accessibilityRole="button" accessibilityLabel="Decline the recording">
              <Text style={styles.actionText}>Decline</Text>
            </TouchableOpacity>
            <TouchableOpacity
              style={[styles.action, styles.actionPrimary]}
              onPress={allow}
              accessibilityRole="button"
              accessibilityLabel={`Allow ${name} to record this call`}
            >
              <Text style={[styles.actionText, styles.actionPrimaryText]}>Allow</Text>
            </TouchableOpacity>
          </View>
        </View>
    </View>
  );
  if (inline) return lockShown ? null : card;
  return (
    <Modal visible={!lockShown} transparent animationType="fade" onRequestClose={decline} statusBarTranslucent>
      {card}
    </Modal>
  );
};

const styles = StyleSheet.create({
  button: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    paddingHorizontal: 14,
    paddingVertical: 8,
    borderRadius: 18,
    maxWidth: 230,
    backgroundColor: 'rgba(8,18,27,0.72)',
    borderWidth: StyleSheet.hairlineWidth,
    borderColor: 'rgba(255,255,255,0.25)',
  },
  buttonRecording: { backgroundColor: '#c8102e', borderColor: '#ff8a9a' },
  buttonAsking: { backgroundColor: 'rgba(5,122,151,0.85)', borderColor: '#58d8f0' },
  buttonDisabled: { opacity: 0.55 },
  buttonText: { color: '#fff', fontSize: 13, fontWeight: '600', flexShrink: 1 },
  badge: {
    flexDirection: 'row',
    alignItems: 'center',
    alignSelf: 'center',
    gap: 7,
    paddingHorizontal: 12,
    paddingVertical: 6,
    borderRadius: 16,
    backgroundColor: 'rgba(200,16,46,0.92)',
  },
  badgeCompact: { paddingHorizontal: 8, paddingVertical: 3, gap: 5, borderRadius: 10 },
  dot: { width: 9, height: 9, borderRadius: 5, backgroundColor: '#fff' },
  badgeText: { color: '#fff', fontSize: 13, fontWeight: '700' },
  badgeTextCompact: { fontSize: 11 },
  notice: {
    alignSelf: 'center',
    maxWidth: 320,
    paddingHorizontal: 12,
    paddingVertical: 7,
    borderRadius: 12,
    backgroundColor: 'rgba(8,18,27,0.82)',
  },
  noticeText: { color: '#fff', fontSize: 13, textAlign: 'center' },
  inline: { position: 'absolute', top: 0, right: 0, bottom: 0, left: 0, zIndex: 50, elevation: 50 },
  backdrop: {
    flex: 1,
    alignItems: 'center',
    justifyContent: 'center',
    padding: 24,
    backgroundColor: 'rgba(0,0,0,0.55)',
  },
  card: {
    width: '100%',
    maxWidth: 360,
    borderRadius: 18,
    padding: 20,
    backgroundColor: '#0f1d27',
    borderWidth: StyleSheet.hairlineWidth,
    borderColor: 'rgba(255,255,255,0.18)',
  },
  cardIcon: {
    width: 44,
    height: 44,
    borderRadius: 22,
    alignItems: 'center',
    justifyContent: 'center',
    marginBottom: 12,
    backgroundColor: 'rgba(6,172,206,0.15)',
  },
  title: { color: '#fff', fontSize: 18, fontWeight: '700', marginBottom: 8 },
  body: { color: 'rgba(255,255,255,0.78)', fontSize: 14, lineHeight: 20, marginBottom: 18 },
  actions: { flexDirection: 'row', justifyContent: 'flex-end', gap: 10 },
  action: {
    paddingHorizontal: 18,
    paddingVertical: 10,
    borderRadius: 12,
    borderWidth: StyleSheet.hairlineWidth,
    borderColor: 'rgba(255,255,255,0.3)',
  },
  actionPrimary: { backgroundColor: '#06acce', borderColor: '#06acce' },
  actionText: { color: '#fff', fontSize: 15, fontWeight: '600' },
  actionPrimaryText: { color: '#04212a' },
});
