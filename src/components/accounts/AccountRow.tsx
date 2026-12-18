import React from 'react';
import { Pressable, StyleSheet, Text, View } from 'react-native';
import Icon from 'react-native-vector-icons/MaterialIcons';
import { useTheme } from '../../contexts/ThemeContext';
import { withAlpha } from '../../theme/glass';
import type { Account } from '../../lib/accountVault';
import ProfileImage from '../ProfileImage';
import CountBadge from './CountBadge';

export const accountName = (account?: { name?: string } | null) =>
  account?.name || 'Connect account';

export const AccountAvatar = ({
  account,
  size = 44,
}: {
  account?: { avatar?: string } | null;
  size?: number;
}) => (
  <ProfileImage
    uri={account?.avatar}
    pixelSize={size * 2}
    style={{ width: size, height: size, borderRadius: size / 2 }}
  />
);

const detailOf = (account: Account, active: boolean) => {
  if (active) return 'In use now';
  if (account.expired) return 'Log in again to use';
  return account.username ? `@${account.username}` : 'Tap to switch';
};

type AccountRowProps = {
  account: Account;
  active?: boolean;
  disabled?: boolean;
  onSelect: (account: Account) => void;
  /** A button next to the account, such as "Log out". */
  children?: React.ReactNode;
};

/** One account: picture, name, and a tick, unread count or "log in again". */
const AccountRow = ({ account, active = false, disabled, onSelect, children }: AccountRowProps) => {
  const { colors } = useTheme();
  const name = accountName(account);
  const unread = !active && !account.expired ? account.unread || 0 : 0;
  const label = active
    ? `${name}, in use now`
    : `${account.expired ? 'Log in again as' : 'Switch to'} ${name}${unread ? `, ${unread} new` : ''}`;
  return (
    <View style={styles.item}>
      <Pressable
        onPress={() => onSelect(account)}
        disabled={disabled || active}
        accessibilityRole="button"
        accessibilityLabel={label}
        accessibilityState={{ selected: active, disabled: Boolean(disabled) || active }}
        style={({ pressed }) => [
          styles.row,
          pressed && { backgroundColor: withAlpha(colors.text.primary, 0.06) },
        ]}
      >
        <View style={account.expired && !active ? styles.faded : undefined}>
          <AccountAvatar account={account} />
        </View>
        <View style={styles.copy}>
          <Text style={[styles.name, { color: colors.text.primary }]} numberOfLines={1}>
            {name}
          </Text>
          <Text
            style={[styles.detail, { color: active ? colors.primary : colors.text.secondary }]}
            numberOfLines={1}
          >
            {detailOf(account, active)}
          </Text>
        </View>
        {active ? <Icon name="check-circle" size={22} color={colors.primary} /> : null}
        <CountBadge count={unread} />
      </Pressable>
      {children}
    </View>
  );
};

const styles = StyleSheet.create({
  item: { flexDirection: 'row', alignItems: 'center' },
  row: {
    flex: 1,
    minWidth: 0,
    minHeight: 64,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 12,
    paddingHorizontal: 10,
    paddingVertical: 8,
    borderRadius: 14,
  },
  faded: { opacity: 0.55 },
  copy: { flex: 1, minWidth: 0 },
  name: { fontSize: 16, fontWeight: '700' },
  detail: { fontSize: 13, marginTop: 1 },
});

export default AccountRow;
