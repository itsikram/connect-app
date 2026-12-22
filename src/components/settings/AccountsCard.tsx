import React, { useContext, useEffect } from 'react';
import { StyleSheet, View } from 'react-native';
import { glassAlert } from '../glass/GlassAlert';
import { useNavigation } from '@react-navigation/native';
import { AuthContext } from '../../contexts/AuthContext';
import { useToast } from '../../contexts/ToastContext';
import { refreshAccountSummaries } from '../../lib/accountSessions';
import { MAX_ACCOUNTS, useAccounts, type Account } from '../../lib/accountVault';
import AccountRow, { accountName } from '../accounts/AccountRow';
import { ADD_ACCOUNT_SCREEN, useOpenAccount } from '../accounts/useOpenAccount';
import { SettingsButton, SettingsCard, SettingsRow } from './settingsUi';

const confirmLogout = (message: string, onConfirm: () => void) =>
  glassAlert('Log out', message, [
    { text: 'Cancel', style: 'cancel' },
    { text: 'Log out', style: 'destructive', onPress: onConfirm },
  ]);

/** Settings → Account: the accounts signed in on this phone. */
const AccountsCard = () => {
  const { logout, removeAccount } = useContext(AuthContext) as any;
  const { showSuccess } = useToast();
  const { accounts, active, others, canAdd } = useAccounts();
  const openAccount = useOpenAccount();
  const navigation = useNavigation<any>();

  useEffect(() => {
    refreshAccountSummaries();
  }, []);

  const remove = (account: Account) => {
    const name = accountName(account);
    const go = async () => {
      if (await removeAccount(account.userId)) showSuccess(`Logged out of ${name}`);
    };
    if (account.expired) go();
    else confirmLogout(`Log out of ${name} on this phone?`, go);
  };

  return (
    <SettingsCard title="Accounts on this phone">
      {accounts.map(account => {
        const isActive = account.userId === active?.userId;
        return (
          <View key={account.userId} style={styles.account}>
            <AccountRow account={account} active={isActive} onSelect={openAccount}>
              {isActive ? null : (
                <SettingsButton
                  title={account.expired ? 'Remove' : 'Log out'}
                  onPress={() => remove(account)}
                  accessibilityLabel={`${account.expired ? 'Remove' : 'Log out of'} ${accountName(account)}`}
                />
              )}
            </AccountRow>
          </View>
        );
      })}
      <SettingsRow
        label="Add another account"
        tip={`Stay logged in to up to ${MAX_ACCOUNTS} accounts and switch between them without a password. Anyone who can use this phone can open them.`}
        note={canAdd ? undefined : 'Log out of one to add another'}
      >
        <SettingsButton
          title="Add"
          onPress={() => navigation.navigate(ADD_ACCOUNT_SCREEN)}
          disabled={!canAdd}
          accessibilityLabel="Add another account"
        />
      </SettingsRow>
      {others.length ? (
        <SettingsRow label="Log out of all accounts">
          <SettingsButton
            title="Log out all"
            tone="danger"
            onPress={() =>
              confirmLogout('Log out of every account on this phone?', () => logout({ all: true }))
            }
          />
        </SettingsRow>
      ) : null}
    </SettingsCard>
  );
};

const styles = StyleSheet.create({
  // The row brings its own padding; this lines it up with the rows below.
  account: { marginLeft: -10 },
});

export default AccountsCard;
