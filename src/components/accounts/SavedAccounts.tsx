import React, { useContext, useEffect } from 'react';
import { Alert, StyleSheet, Text, TouchableOpacity, View } from 'react-native';
import Icon from 'react-native-vector-icons/Ionicons';
import { AuthContext } from '../../contexts/AuthContext';
import { useTheme } from '../../contexts/ThemeContext';
import { useAccounts, type Account } from '../../lib/accountVault';
import { refreshAccountSummaries } from '../../lib/accountSessions';
import AccountRow, { accountName } from './AccountRow';

/**
 * On the login screen: accounts still signed in on this phone. Shown when the
 * one in use ended by itself (its session ran out), so the others are one tap
 * away. `onSignInAgain` gets an account that needs its password.
 */
const SavedAccounts = ({
  onSignInAgain,
  disabled,
  background,
}: {
  onSignInAgain: (account: Account) => void;
  disabled?: boolean;
  background: string;
}) => {
  const { switchAccount, removeAccount } = useContext(AuthContext) as any;
  const { accounts } = useAccounts();
  const { colors } = useTheme();

  useEffect(() => {
    refreshAccountSummaries();
  }, []);

  if (accounts.length === 0) return null;

  const pick = async (account: Account) => {
    // Nobody was signed in here, so App lock asks if it is on.
    const result = await switchAccount(account.userId, { unlocked: false });
    if (!result.success) onSignInAgain(account);
  };

  const remove = (account: Account) => {
    if (account.expired) {
      removeAccount(account.userId);
      return;
    }
    Alert.alert('Log out', `Log out of ${accountName(account)} on this phone?`, [
      { text: 'Cancel', style: 'cancel' },
      { text: 'Log out', style: 'destructive', onPress: () => removeAccount(account.userId) },
    ]);
  };

  return (
    <View style={styles.section}>
      <View
        style={[styles.list, { backgroundColor: background, borderColor: colors.border.secondary }]}
      >
        {accounts.map(account => (
          <AccountRow key={account.userId} account={account} onSelect={pick} disabled={disabled}>
            <TouchableOpacity
              onPress={() => remove(account)}
              disabled={disabled}
              style={styles.remove}
              accessibilityRole="button"
              accessibilityLabel={`Remove ${accountName(account)} from this phone`}
            >
              <Icon name="close" size={20} color={colors.text.secondary} />
            </TouchableOpacity>
          </AccountRow>
        ))}
      </View>
      <Text style={[styles.or, { color: colors.text.secondary }]}>or log in to another account</Text>
    </View>
  );
};

const styles = StyleSheet.create({
  section: { width: '100%', alignItems: 'center' },
  list: { width: '100%', borderWidth: 1, borderRadius: 18, padding: 4 },
  remove: { width: 44, height: 44, alignItems: 'center', justifyContent: 'center' },
  or: { fontSize: 13, fontWeight: '500', marginTop: 14, marginBottom: 12 },
});

export default SavedAccounts;
