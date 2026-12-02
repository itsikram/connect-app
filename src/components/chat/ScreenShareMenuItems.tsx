import React from 'react';
import { Alert, Text, TouchableOpacity, View } from 'react-native';
import Icon from 'react-native-vector-icons/MaterialIcons';
import {
  SCREEN_SHARE_UNSUPPORTED_MESSAGE,
  canShareScreen,
  requestScreenShare,
  shareScreenWith,
} from '../../lib/screenShare';

type Props = {
  peerId?: string | null;
  peerName?: string;
  peerPic?: string;
  themeColors: any;
  /** Closes the options menu. */
  onClose: () => void;
};

const ACCENT = '#00a884';

/**
 * "Share screen" and "Request screen share" rows for the chat's options
 * menu (same look as the menu's other rows).
 */
export default function ScreenShareMenuItems({ peerId, peerName, peerPic, themeColors, onClose }: Props) {
  if (!peerId) return null;
  const supported = canShareScreen();
  const rows = [
    {
      key: 'share-screen',
      icon: 'screen-share',
      title: 'Share screen',
      subtitle: supported
        ? `Start a call and share your screen with ${peerName || 'them'}`
        : 'Not available on this device',
      dimmed: !supported,
      onPress: () => {
        onClose();
        if (!supported) {
          Alert.alert('Screen sharing', SCREEN_SHARE_UNSUPPORTED_MESSAGE);
          return;
        }
        shareScreenWith({ peerId: String(peerId), peerName, peerPic });
      },
    },
    {
      key: 'request-screen-share',
      icon: 'connected-tv',
      title: 'Request screen share',
      subtitle: `Ask ${peerName || 'them'} to share their screen`,
      dimmed: false,
      onPress: () => {
        onClose();
        requestScreenShare({ peerId: String(peerId), peerName, peerPic });
      },
    },
  ];
  return (
    <>
      {rows.map((row) => (
        <TouchableOpacity
          key={row.key}
          accessibilityRole="button"
          accessibilityLabel={row.title}
          style={{
            flexDirection: 'row',
            alignItems: 'center',
            paddingVertical: 15,
            borderBottomWidth: 1,
            borderBottomColor: themeColors?.border?.primary,
            opacity: row.dimmed ? 0.55 : 1,
          }}
          onPress={row.onPress}
        >
          <View
            style={{
              width: 40,
              height: 40,
              borderRadius: 20,
              backgroundColor: `${ACCENT}15`,
              alignItems: 'center',
              justifyContent: 'center',
              marginRight: 15,
            }}
          >
            <Icon name={row.icon} size={20} color={ACCENT} />
          </View>
          <View style={{ flex: 1 }}>
            <Text style={{ fontSize: 16, fontWeight: '500', color: themeColors?.text?.primary }}>
              {row.title}
            </Text>
            <Text style={{ fontSize: 12, color: themeColors?.text?.secondary, marginTop: 2 }}>
              {row.subtitle}
            </Text>
          </View>
        </TouchableOpacity>
      ))}
    </>
  );
}
