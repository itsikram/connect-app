import React, { useState } from 'react';
import { ActivityIndicator, StyleSheet, Text, TouchableOpacity } from 'react-native';
import Icon from 'react-native-vector-icons/MaterialIcons';
import { connectAPI } from '../../lib/api';
import { useTheme } from '../../contexts/ThemeContext';
import { glassFill } from '../../theme/glass';
import { FeedMenuRow, FeedSheet } from '../post/PostFeedControls';
import { useReport } from './useReport';

/** "More" on someone's profile: report the profile, or block and unblock the person. */
const ProfileSafetyButton = ({ profileId, name }: { profileId: string; name: string }) => {
  const { colors } = useTheme();
  const [open, setOpen] = useState(false);
  // null while the server is asked.
  const [blocked, setBlocked] = useState<boolean | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const report = useReport({ onBlocked: () => setBlocked(true) });

  const show = async () => {
    setOpen(true);
    setError('');
    try {
      const response = await connectAPI.getBlockStatus(profileId);
      setBlocked(Boolean(response.data?.iBlocked));
    } catch (_) {
      setBlocked((known) => known ?? false);
    }
  };

  const toggleBlock = async () => {
    if (busy || blocked === null) return;
    setBusy(true);
    setError('');
    try {
      await (blocked ? connectAPI.unblockUser(profileId) : connectAPI.blockUser(profileId));
      setBlocked(!blocked);
    } catch (problem: any) {
      setError(problem?.response?.data?.message || 'Check your connection and try again.');
    } finally {
      setBusy(false);
    }
  };

  return (
    <>
      <TouchableOpacity
        style={[styles.button, { backgroundColor: glassFill(colors.surface.secondary) }]}
        onPress={() => void show()}
        accessibilityRole="button"
        accessibilityLabel={`Report or block ${name}`}
      >
        <Icon name="more-horiz" size={22} color={colors.text.secondary} />
      </TouchableOpacity>
      {open ? (
        <FeedSheet title={name} onClose={() => setOpen(false)}>
          <FeedMenuRow
            icon="flag"
            title="Report profile"
            subtitle="Tell us what is wrong with it"
            onPress={() => {
              setOpen(false);
              report.open({ kind: 'profile', profileId, name });
            }}
            danger
          />
          {blocked === null || busy ? (
            <ActivityIndicator style={styles.busy} color={colors.primary} />
          ) : (
            <FeedMenuRow
              icon={blocked ? 'check-circle' : 'block'}
              title={blocked ? `Unblock ${name}` : `Block ${name}`}
              subtitle={
                blocked ? 'Let them message and call you again' : "They can't message or call you"
              }
              onPress={() => void toggleBlock()}
              danger={!blocked}
              last
            />
          )}
          {error ? (
            <Text style={[styles.error, { color: colors.status.error }]}>{error}</Text>
          ) : null}
        </FeedSheet>
      ) : null}
      {report.sheet}
    </>
  );
};

const styles = StyleSheet.create({
  button: { width: 44, height: 44, borderRadius: 22, alignItems: 'center', justifyContent: 'center' },
  busy: { paddingVertical: 24 },
  error: { fontSize: 14, paddingHorizontal: 20, paddingTop: 4 },
});

export default ProfileSafetyButton;
