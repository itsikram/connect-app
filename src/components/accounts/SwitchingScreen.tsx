import React from 'react';
import { ActivityIndicator, StyleSheet, Text, View } from 'react-native';
import { useTheme } from '../../contexts/ThemeContext';
import { AccountAvatar, accountName } from './AccountRow';

/** Takes the place of every screen while another account opens. */
const SwitchingScreen = ({ account }: { account: { name?: string; avatar?: string } }) => {
  const { colors } = useTheme();
  return (
    <View
      style={[styles.screen, { backgroundColor: colors.background.primary }]}
      accessibilityLiveRegion="assertive"
    >
      <AccountAvatar account={account} size={84} />
      <Text style={[styles.text, { color: colors.text.primary }]}>Opening {accountName(account)}…</Text>
      <ActivityIndicator color={colors.primary} />
    </View>
  );
};

const styles = StyleSheet.create({
  screen: { flex: 1, alignItems: 'center', justifyContent: 'center', gap: 18, padding: 24 },
  text: { fontSize: 18, fontWeight: '700', textAlign: 'center' },
});

export default SwitchingScreen;
