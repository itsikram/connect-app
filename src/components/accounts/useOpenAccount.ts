import { useCallback, useContext } from 'react';
import { useNavigation } from '@react-navigation/native';
import { AuthContext } from '../../contexts/AuthContext';
import { useToast } from '../../contexts/ToastContext';
import type { Account } from '../../lib/accountVault';

/** Login and sign-up while an account is in use (App.tsx). */
export const ADD_ACCOUNT_SCREEN = 'AddAccount';
export const CREATE_ACCOUNT_SCREEN = 'CreateAccount';

/** Opens a stored account, or the login screen for one that needs its password. */
export const useOpenAccount = () => {
  const { switchAccount } = useContext(AuthContext) as any;
  const { showError } = useToast();
  const navigation = useNavigation<any>();
  return useCallback(
    async (account: Account) => {
      const result = await switchAccount(account.userId);
      if (result.success) return;
      if (result.code === 'expired') {
        navigation.navigate(ADD_ACCOUNT_SCREEN, { email: account.user?.email || '' });
      } else if (result.error) {
        showError(result.error);
      }
    },
    [navigation, showError, switchAccount],
  );
};
