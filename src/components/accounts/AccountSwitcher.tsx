import React, { useContext, useEffect, useRef, useState } from 'react';
import {
  AppState,
  DeviceEventEmitter,
  NativeModules,
  Pressable,
  ScrollView,
  StyleSheet,
  Text,
  TouchableOpacity,
  View,
} from 'react-native';
import { useNavigation } from '@react-navigation/native';
import Icon from 'react-native-vector-icons/MaterialIcons';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { AuthContext } from '../../contexts/AuthContext';
import { useTheme } from '../../contexts/ThemeContext';
import { useToast } from '../../contexts/ToastContext';
import { withAlpha } from '../../theme/glass';
import {
  MAX_ACCOUNTS,
  findAccountByProfile,
  isForOtherAccount,
  useAccounts,
} from '../../lib/accountVault';
import {
  OPEN_FOR_ACCOUNT_EVENT,
  OPEN_SWITCHER_EVENT,
  dropPendingOpen,
  requestAccountOpen,
  type AccountOpenRequest,
} from '../../lib/accountOpen';
import {
  refreshAccountSummaries,
  registerAccountsForPush,
  renewAccounts,
} from '../../lib/accountSessions';
import { useAppLockShown } from '../../lib/appLockState';
import { clearPendingIncomingCall } from '../../lib/pendingIncomingCall';
import { stopIncomingCallAlert } from '../../lib/incomingCallAlerts';
import GlassSheetFill, { useGlassFillColor } from '../glass/GlassSheetFill';
import Modal from '../SystemBarsModal';
import AccountRow from './AccountRow';
import { ADD_ACCOUNT_SCREEN, useOpenAccount } from './useOpenAccount';

// The app's own requests go first.
const SYNC_DELAY_MS = 6000;
const SUMMARY_ON_RETURN_MS = 2 * 60 * 1000;

const SwitcherSheet = ({ onClose }: { onClose: () => void }) => {
  const { accounts, active, others, canAdd } = useAccounts();
  const { colors } = useTheme();
  const insets = useSafeAreaInsets();
  const navigation = useNavigation<any>();
  const openAccount = useOpenAccount();
  const background = useGlassFillColor(colors.background.primary);

  useEffect(() => {
    refreshAccountSummaries();
  }, []);

  const go = (screen: string, params?: object) => {
    onClose();
    navigation.navigate(screen, params);
  };

  return (
    <Modal visible transparent statusBarTranslucent animationType="slide" onRequestClose={onClose}>
      <View style={styles.backdrop}>
        <Pressable
          style={StyleSheet.absoluteFill}
          onPress={onClose}
          accessibilityRole="button"
          accessibilityLabel="Close"
        />
        <View style={[styles.sheet, { backgroundColor: background }]} accessibilityViewIsModal>
          <GlassSheetFill />
          <ScrollView contentContainerStyle={[styles.body, { paddingBottom: insets.bottom + 20 }]}>
            <View style={styles.head}>
              <Text
                style={[styles.title, { color: colors.text.primary }]}
                accessibilityRole="header"
              >
                {others.length ? 'Switch account' : 'Your accounts'}
              </Text>
              <TouchableOpacity
                onPress={onClose}
                hitSlop={12}
                accessibilityRole="button"
                accessibilityLabel="Close"
              >
                <Icon name="close" size={24} color={colors.text.secondary} />
              </TouchableOpacity>
            </View>
            {accounts.map(account => (
              <AccountRow
                key={account.userId}
                account={account}
                active={account.userId === active?.userId}
                onSelect={picked => {
                  onClose();
                  openAccount(picked);
                }}
              />
            ))}
            <TouchableOpacity
              style={[styles.add, !canAdd && styles.disabled]}
              onPress={() => go(ADD_ACCOUNT_SCREEN)}
              disabled={!canAdd}
              accessibilityRole="button"
              accessibilityState={{ disabled: !canAdd }}
            >
              <View style={[styles.addIcon, { backgroundColor: withAlpha(colors.primary, 0.14) }]}>
                <Icon name="add" size={24} color={colors.primary} />
              </View>
              <Text style={[styles.addText, { color: colors.text.primary }]}>
                Add another account
              </Text>
            </TouchableOpacity>
            {canAdd ? null : (
              <Text style={[styles.note, { color: colors.text.secondary }]}>
                You can stay logged in to {MAX_ACCOUNTS} accounts. Log out of one to add another.
              </Text>
            )}
            <TouchableOpacity
              style={styles.manage}
              onPress={() => go('Menu', { screen: 'Settings', params: { tab: 'account' } })}
              accessibilityRole="button"
            >
              <Text style={[styles.manageText, { color: colors.primary }]}>Manage accounts</Text>
            </TouchableOpacity>
          </ScrollView>
        </View>
      </View>
    </Modal>
  );
};

/**
 * Mounted once for the whole app: the switcher itself, opening the right
 * account for a tapped call or notification, and what keeps the stored
 * accounts up to date.
 */
export default function AccountSwitcher() {
  const { user, switchAccount, switchNotice } = useContext(AuthContext) as any;
  const { showError, showInfo } = useToast();
  const appLocked = useAppLockShown();
  const [open, setOpen] = useState(false);
  const signedIn = Boolean(user);

  useEffect(() => {
    const sub = DeviceEventEmitter.addListener(OPEN_SWITCHER_EVENT, () => setOpen(true));
    return () => sub.remove();
  }, []);

  // App lock covers the app; the sheet is a window of its own and would stay
  // on top of it.
  useEffect(() => {
    if (appLocked) setOpen(false);
  }, [appLocked]);

  const handlers = useRef({ showError, switchAccount });
  handlers.current = { showError, switchAccount };
  const opening = useRef(false);
  useEffect(() => {
    const onOpenFor = async ({ accountId, call }: AccountOpenRequest) => {
      const account = findAccountByProfile(accountId);
      if (!account || opening.current) return;
      opening.current = true;
      // Not "unlocked": anyone can tap a notification, so App lock asks again.
      const result = await handlers.current.switchAccount(account.userId, { unlocked: false });
      opening.current = false;
      if (result.success) return;
      await dropPendingOpen();
      if (call) {
        await clearPendingIncomingCall(call.channelName);
        await stopIncomingCallAlert(call.channelName);
      }
      if (result.error) handlers.current.showError(result.error);
    };
    const openSub = DeviceEventEmitter.addListener(OPEN_FOR_ACCOUNT_EVENT, onOpenFor);

    // Tapped notifications Android drew without this code running.
    const checkNative = async () => {
      const raw = await NativeModules.CallNotificationModule?.consumePendingAccountOpen?.();
      const data = raw ? JSON.parse(raw) : null;
      if (isForOtherAccount(data)) requestAccountOpen({ accountId: String(data.accountId), data });
    };
    const stateSub = AppState.addEventListener('change', state => {
      if (state === 'active') checkNative().catch(() => {});
    });
    return () => {
      openSub.remove();
      stateSub.remove();
    };
  }, []);

  const noticeName = switchNotice?.name;
  useEffect(() => {
    if (signedIn && noticeName) showInfo(`You're now using Connect as ${noticeName}`);
    // showInfo is a new function on every render; this is said once.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [signedIn, noticeName]);

  useEffect(() => {
    if (!signedIn) return undefined;
    const timer = setTimeout(async () => {
      await renewAccounts();
      refreshAccountSummaries();
      registerAccountsForPush();
    }, SYNC_DELAY_MS);
    let lastSeen = Date.now();
    const sub = AppState.addEventListener('change', state => {
      if (state !== 'active' || Date.now() - lastSeen < SUMMARY_ON_RETURN_MS) return;
      lastSeen = Date.now();
      refreshAccountSummaries();
    });
    return () => {
      clearTimeout(timer);
      sub.remove();
    };
  }, [signedIn]);

  return open && signedIn && !appLocked ? <SwitcherSheet onClose={() => setOpen(false)} /> : null;
}

const styles = StyleSheet.create({
  backdrop: { flex: 1, justifyContent: 'flex-end', backgroundColor: 'rgba(0,0,0,0.5)' },
  sheet: { borderTopLeftRadius: 28, borderTopRightRadius: 28, maxHeight: '85%', overflow: 'hidden' },
  body: { paddingHorizontal: 12, paddingTop: 18 },
  head: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingHorizontal: 10,
    marginBottom: 8,
  },
  title: { fontSize: 21, fontWeight: '800' },
  add: {
    minHeight: 60,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 12,
    paddingHorizontal: 10,
  },
  disabled: { opacity: 0.5 },
  addIcon: {
    width: 44,
    height: 44,
    borderRadius: 22,
    alignItems: 'center',
    justifyContent: 'center',
  },
  addText: { fontSize: 16, fontWeight: '600' },
  note: { fontSize: 13, lineHeight: 18, paddingHorizontal: 10, marginTop: 2 },
  manage: { alignSelf: 'center', paddingVertical: 12, paddingHorizontal: 16, marginTop: 4 },
  manageText: { fontSize: 15, fontWeight: '700' },
});
