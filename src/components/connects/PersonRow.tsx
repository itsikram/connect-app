import React from 'react';
import { ActivityIndicator, StyleSheet, Text, TouchableOpacity, View } from 'react-native';
import Icon from 'react-native-vector-icons/MaterialIcons';
import ProfileImage from '../ProfileImage';
import VerifiedName from '../VerifiedName';
import { useTheme } from '../../contexts/ThemeContext';

/**
 * One person in the Connects lists: photo, name, one line that says where
 * things stand, and the actions on the right. The website has the same row
 * (web/src/components/connect/CGI.js), so both look and read alike.
 */

export const PERSON_AVATAR = 48;
export const PERSON_BUTTON_HEIGHT = 34;

export type PersonAction = {
  key: string;
  label: string;
  /** primary: filled accent; ghost: soft grey; icon: just the icon (needs `icon`). */
  kind: 'primary' | 'ghost' | 'icon';
  icon?: string;
  accessibilityLabel?: string;
  onPress: () => void;
};

type Props = {
  name: string;
  verified?: boolean;
  profilePic?: string;
  status: string;
  /** Status in the accent colour, with an optional icon before it. */
  highlight?: boolean;
  statusIcon?: string;
  actions: PersonAction[];
  /** Key of the action that is under way (shows a spinner in it). */
  busy?: string | null;
  /** Another action anywhere in the list is under way. */
  disabled?: boolean;
  onOpenProfile: () => void;
  openDisabled?: boolean;
  /** Line between this row and the one above it. */
  divider?: boolean;
};

const PersonRow: React.FC<Props> = ({
  name,
  verified,
  profilePic,
  status,
  highlight,
  statusIcon,
  actions,
  busy,
  disabled,
  onOpenProfile,
  openDisabled,
  divider,
}) => {
  const { colors } = useTheme();
  const accent = colors.primary;
  const statusColor = highlight ? accent : colors.text.secondary;

  return (
    <View
      style={[
        styles.row,
        divider && { borderTopWidth: StyleSheet.hairlineWidth, borderTopColor: colors.border.primary },
      ]}
    >
      <TouchableOpacity
        style={styles.person}
        onPress={onOpenProfile}
        disabled={openDisabled}
        accessibilityRole="link"
        accessibilityLabel={`${name}, ${status}. Open profile`}
      >
        <View style={[styles.avatar, { backgroundColor: colors.surface.secondary }]}>
          <ProfileImage uri={profilePic} pixelSize={144} style={styles.avatarImage} />
        </View>
        <View style={styles.info}>
          <VerifiedName
            name={name}
            verified={verified}
            numberOfLines={1}
            textStyle={[styles.name, { color: colors.text.primary }]}
          />
          <View style={styles.statusRow}>
            {statusIcon ? <Icon name={statusIcon} size={13} color={statusColor} /> : null}
            <Text numberOfLines={1} style={[styles.status, { color: statusColor }]}>
              {status}
            </Text>
          </View>
        </View>
      </TouchableOpacity>

      <View style={styles.actions}>
        {actions.map(action => {
          const working = busy === action.key;
          const primary = action.kind === 'primary';
          const iconOnly = action.kind === 'icon';
          const ink = primary
            ? colors.text.inverse
            : iconOnly
              ? colors.text.secondary
              : colors.text.primary;
          return (
            <TouchableOpacity
              key={action.key}
              onPress={action.onPress}
              disabled={disabled || Boolean(busy)}
              accessibilityRole="button"
              accessibilityLabel={action.accessibilityLabel ?? action.label}
              accessibilityState={{ disabled: disabled || Boolean(busy), busy: working }}
              hitSlop={iconOnly ? { top: 6, bottom: 6, left: 4, right: 4 } : undefined}
              style={[
                styles.button,
                primary && { backgroundColor: accent },
                action.kind === 'ghost' && { backgroundColor: colors.surface.secondary },
                iconOnly && styles.iconButton,
                (disabled || Boolean(busy)) && !working && styles.dimmed,
              ]}
            >
              {working ? (
                <ActivityIndicator size="small" color={ink} />
              ) : iconOnly ? (
                <Icon name={action.icon || 'close'} size={20} color={ink} />
              ) : (
                <>
                  {action.icon ? <Icon name={action.icon} size={16} color={ink} /> : null}
                  <Text style={[styles.buttonLabel, { color: ink }]}>{action.label}</Text>
                </>
              )}
            </TouchableOpacity>
          );
        })}
      </View>
    </View>
  );
};

const styles = StyleSheet.create({
  row: {
    flexDirection: 'row',
    alignItems: 'center',
    paddingVertical: 10,
    gap: 10,
  },
  person: {
    flex: 1,
    minWidth: 0,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 12,
  },
  avatar: {
    width: PERSON_AVATAR,
    height: PERSON_AVATAR,
    borderRadius: PERSON_AVATAR / 2,
    overflow: 'hidden',
  },
  avatarImage: {
    width: '100%',
    height: '100%',
  },
  info: {
    flex: 1,
    minWidth: 0,
    gap: 2,
  },
  name: {
    fontSize: 15,
    fontWeight: '600',
    lineHeight: 20,
    textTransform: 'capitalize',
  },
  statusRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4,
  },
  status: {
    flexShrink: 1,
    fontSize: 13,
    lineHeight: 17,
  },
  actions: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
  },
  button: {
    height: PERSON_BUTTON_HEIGHT,
    minWidth: 64,
    paddingHorizontal: 14,
    borderRadius: PERSON_BUTTON_HEIGHT / 2,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 5,
  },
  iconButton: {
    width: PERSON_BUTTON_HEIGHT,
    minWidth: PERSON_BUTTON_HEIGHT,
    paddingHorizontal: 0,
  },
  buttonLabel: {
    fontSize: 13,
    fontWeight: '700',
  },
  dimmed: {
    opacity: 0.55,
  },
});

export default PersonRow;
