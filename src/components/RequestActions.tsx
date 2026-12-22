import React, { useState } from 'react';
import { Alert, Pressable, StyleSheet, Text, View } from 'react-native';
import { useDispatch } from 'react-redux';
import { connectAPI } from '../lib/api';
import ConnectCacheManager from '../utils/connectCacheManager';
import { applyRelationship, fetchChatList } from '../reducers/chatReducer';
import type { AppDispatch } from '../store';

type Props = { personId: string; name: string; myId: string; colors: any };

/** Accept / Delete on the row of someone who sent me a connect request. */
const RequestActions = ({ personId, name, myId, colors }: Props) => {
  const [busy, setBusy] = useState(false);
  const dispatch = useDispatch<AppDispatch>();

  const answer = async (accept: boolean) => {
    if (busy) return;
    setBusy(true);
    try {
      // Accepted as the relation the sender asked for.
      if (accept) await connectAPI.acceptConnectRequest(personId, []);
      else await connectAPI.deleteConnectRequest(personId);
      dispatch(
        applyRelationship({
          event: { actorId: myId, targetId: personId, status: accept ? 'connects' : 'none' },
          myId,
        }),
      );
      ConnectCacheManager.removeProfile(myId, 'requests', personId).catch(() => {});
    } catch (error: any) {
      Alert.alert('Connect request', error?.response?.data?.message || 'That did not work. Please try again.');
    } finally {
      setBusy(false);
      dispatch(fetchChatList(myId)); // it may have been answered elsewhere
    }
  };

  const button = (label: string, accept: boolean, style: any, color: string) => (
    <Pressable
      onPress={() => answer(accept)}
      disabled={busy}
      hitSlop={6}
      accessibilityRole="button"
      accessibilityLabel={accept ? `Accept ${name}` : `Delete the request of ${name}`}
      style={({ pressed }) => [styles.button, style, (pressed || busy) && styles.dim]}
    >
      <Text style={[styles.label, { color }]}>{label}</Text>
    </Pressable>
  );

  return (
    <View style={styles.row}>
      {button('Accept', true, { backgroundColor: colors.primary }, colors.onPrimary || colors.text.inverse)}
      {button('Delete', false, { backgroundColor: colors.surface.secondary }, colors.text.primary)}
    </View>
  );
};

const styles = StyleSheet.create({
  row: { flexDirection: 'row', gap: 6 },
  button: { minHeight: 32, paddingHorizontal: 13, borderRadius: 16, justifyContent: 'center' },
  dim: { opacity: 0.6 },
  label: { fontSize: 13, fontWeight: '600' },
});

export default RequestActions;
