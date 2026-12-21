import { useCallback, useContext } from 'react';
import { Alert } from 'react-native';
import { AuthContext } from '../contexts/AuthContext';
import { useAccounts } from '../lib/accountVault';

/** Asks before logging out of the account in use. */
const useAskLogout = () => {
  const { logout } = useContext(AuthContext);
  const { others } = useAccounts();

  return useCallback(() => {
    const next = others.filter((a) => !a.expired).sort((a, b) => b.usedAt - a.usedAt)[0];
    Alert.alert(
      'Log out',
      next
        ? `You will need to sign in again to use this account. Connect opens ${next.name || 'your other account'} next.`
        : 'You will need to sign in again to use your account.',
      [
        { text: 'Cancel', style: 'cancel' },
        { text: 'Log out', style: 'destructive', onPress: () => logout() },
      ],
    );
  }, [logout, others]);
};

export default useAskLogout;
