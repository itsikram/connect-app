import React, { useEffect } from 'react';
import { ActivityIndicator, Pressable, ScrollView, StyleSheet, Text, View } from 'react-native';
import KeyboardSafeView from '../../components/KeyboardSafeView';
import type { LanStatus, useHostTap } from '../ludo/lan';
import { ChessIcon } from './icons';
import { C } from './theme';
import { Avatar, Btn } from './ui';
import type { ChessInvite, ChessPlayer, GameName } from './types';

// What stands around a game's table and has nothing to do with the game itself:
// chess and carrom share it.

const TITLE: Record<GameName, string> = { chess: 'Chess', carrom: 'Carrom', police: 'Chor Police', callbreak: 'Call Break', pool: '8 Ball Pool' };
// How a game is named after "Back to".
const BACK: Record<GameName, string> = { chess: 'chess', carrom: 'carrom', police: 'Chor Police', callbreak: 'Call Break', pool: 'pool' };

/** The screen stays on while a table is open. */
export const useKeepAwake = (tag: string) => {
  useEffect(() => {
    let keepAwake: any = null;
    try {
      keepAwake = require('expo-keep-awake');
      Promise.resolve(keepAwake.activateKeepAwakeAsync?.(tag)).catch(() => {});
    } catch {
      keepAwake = null;
    }
    return () => {
      try {
        Promise.resolve(keepAwake?.deactivateKeepAwake?.(tag)).catch(() => {});
      } catch {
        // Not available here.
      }
    };
  }, [tag]);
};

/** A page without a table: still opening, or gone. */
export const Message: React.FC<{ title: string; text?: string; busy?: boolean; onBack: () => void; testID?: string; game?: GameName }> = ({
  title,
  text,
  busy,
  onBack,
  testID,
  game = 'chess',
}) => (
  <View style={styles.message} testID={testID}>
    {busy ? <ActivityIndicator size="large" color={C.accent} /> : <ChessIcon name="game-list" size={38} color={C.muted} />}
    <Text style={styles.messageTitle}>{title}</Text>
    {Boolean(text) && <Text style={styles.messageText}>{text}</Text>}
    <Btn tone={busy ? 'plain' : 'main'} label={`Back to ${BACK[game]}`} onPress={onBack} testID={`${game}-to-menu`} style={{ marginTop: 10, minWidth: 180 }} />
  </View>
);

/** Height of the header over the table. */
const HEADER = 56;

/** A card over the whole table: the waiting room, a pause, a lost connection. */
export const Cover: React.FC<{ title: string; text?: string; art: React.ReactNode; testID: string; children?: React.ReactNode }> = ({
  title,
  text,
  art,
  testID,
  children,
}) => (
  <View style={styles.cover} testID={testID}>
    <KeyboardSafeView nested extraOffset={HEADER}>
      {/* Moves only when large system text makes the card taller than the screen, or the keyboard is open. */}
      <ScrollView contentContainerStyle={styles.coverIn} bounces={false} overScrollMode="never" showsVerticalScrollIndicator={false} keyboardShouldPersistTaps="handled">
        <View style={styles.coverCard}>
          {art}
          <Text style={styles.coverTitle} accessibilityRole="header">
            {title}
          </Text>
          {Boolean(text) && <Text style={styles.coverText}>{text}</Text>}
          <View style={styles.coverActions}>{children}</View>
        </View>
      </ScrollView>
    </KeyboardSafeView>
  </View>
);

export const Reconnecting: React.FC<{ slow: boolean; nearby: boolean; onBack: () => void; game?: GameName }> = ({ slow, nearby, onBack, game = 'chess' }) => (
  <Cover
    testID={`${game}-reconnecting`}
    title={slow ? 'Slow connection' : 'Reconnecting…'}
    text={nearby ? 'Keep both phones on the same Wi-Fi or hotspot.' : 'Your game is safe and goes on from here.'}
    art={<ActivityIndicator size="large" color={C.accent} />}
  >
    <Btn label={`Back to ${BACK[game]}`} onPress={onBack} />
  </Cover>
);

export const Paused: React.FC<{
  /** Who paused, when it wasn't this player. */
  by: string | null;
  isMember: boolean;
  busy: boolean;
  onResume: () => void;
  onExit: () => void;
  game?: GameName;
}> = ({ by, isMember, busy, onResume, onExit, game = 'chess' }) => (
  <Cover
    testID={`${game}-paused`}
    title="Paused"
    text={by === null ? 'The game is saved. Pick it up whenever you like.' : `${by} paused the game.`}
    art={<ChessIcon name="pause" size={44} color={C.accent} />}
  >
    {isMember && <Btn tone="main" label="Resume" busy={busy} onPress={onResume} testID={`${game}-resume`} />}
    <Btn label={isMember ? 'Save and exit' : `Back to ${BACK[game]}`} onPress={onExit} testID={`${game}-save-exit`} />
  </Cover>
);

/** Nobody sits on the other side yet: a link, an invitation, or a room for a phone nearby. */
export const WaitingRoom: React.FC<{
  nearby: boolean;
  isHost: boolean;
  busy: boolean;
  /** The free seat, and who is invited to it. */
  seat?: ChessPlayer;
  status: Pick<LanStatus, 'code'>;
  hostTap: ReturnType<typeof useHostTap>;
  onShare: () => void;
  onInvite: () => void;
  onComputer: () => void;
  onCancel: () => void;
  /** Its room ID, in a game on the server. */
  room?: React.ReactNode;
  game?: GameName;
}> = ({ nearby, isHost, busy, seat, status, hostTap, onShare, onInvite, onComputer, onCancel, room, game = 'chess' }) => {
  const invited = seat?.invited;
  const title = TITLE[game];
  return (
    <Cover
      testID={`${game}-lobby`}
      title={invited ? `Waiting for ${invited.name || 'your connect'}` : 'Waiting for a player'}
      text={
        nearby
          ? hostTap.mode === 'ready'
            ? `Your friend opens ${title} on the same Wi-Fi, taps Nearby and picks your game, or holds their phone against yours.`
            : `Your friend opens ${title} on the same Wi-Fi, taps Nearby and picks your game.`
          : invited
            ? 'They get a notification. The game starts when they join.'
            : `${room ? 'Share the room ID' : 'Send the link'}. The game starts when someone joins.`
      }
      art={
        nearby && status.code ? (
          <View style={styles.code} testID={`${game}-room-code`} accessible accessibilityLabel={`Room ${status.code}`}>
            <Text style={styles.codeLabel}>Room</Text>
            <Text style={styles.codeText}>{status.code}</Text>
          </View>
        ) : room && !invited ? null : (
          <Avatar player={invited ? { name: invited.name, avatar: invited.avatar } : seat} size={room ? 56 : 72} />
        )
      }
    >
      {room}
      {nearby && hostTap.mode === 'ready' ? (
        <View style={styles.tap} testID={`${game}-room-tap`}>
          <ChessIcon name="tap" size={18} color={C.accent} />
          <Text style={styles.tapText}>Ready for a tap (NFC)</Text>
        </View>
      ) : nearby && hostTap.mode ? (
        <Btn
          tone="main"
          label={hostTap.mode === 'off' ? 'Turn on NFC' : 'Invite by tap'}
          onPress={hostTap.mode === 'off' ? hostTap.openSettings : hostTap.invite}
          disabled={hostTap.scanning}
          testID={`${game}-room-tap`}
        />
      ) : null}
      {!nearby && !room && <Btn tone="main" label="Share the link" onPress={onShare} testID={`${game}-share-link`} />}
      {isHost && !nearby && <Btn label={invited ? 'Change player' : 'Invite a connect'} onPress={onInvite} testID={`${game}-invite-connect`} />}
      {isHost && <Btn label="Play computer" disabled={busy} onPress={onComputer} testID={`${game}-play-computer`} />}
      <Btn tone="quiet" label="Cancel game" disabled={busy} onPress={onCancel} testID={`${game}-cancel`} />
    </Cover>
  );
};

/** Something the player can answer, on one line: an offer, or an opponent who is away. */
export const Banner: React.FC<{ text: string; testID: string; children: React.ReactNode }> = ({ text, testID, children }) => (
  <View style={styles.banner} testID={testID} accessibilityLiveRegion="polite">
    <Text style={styles.bannerText} numberOfLines={2}>
      {text}
    </Text>
    {children}
  </View>
);

/** One line over the table that goes away by itself, or with a tap. */
export const Notice: React.FC<{ text: string; onClose: () => void; game?: GameName }> = ({ text, onClose, game = 'chess' }) => (
  <Pressable style={styles.notice} onPress={onClose} accessibilityRole="alert" testID={`${game}-notice`}>
    <Text style={styles.noticeText}>{text}</Text>
  </Pressable>
);

/** An invitation that arrives while another game is on screen. */
export const LiveInvite: React.FC<{ invite: ChessInvite; onDecline: () => void; onAccept: () => void; game?: GameName }> = ({
  invite,
  onDecline,
  onAccept,
  game = 'chess',
}) => (
  <View style={[styles.notice, styles.invite]} testID={`${game}-live-invite`}>
    <Avatar player={{ name: invite.name, avatar: invite.avatar }} size={36} />
    <Text style={[styles.noticeText, { flex: 1 }]} numberOfLines={2}>
      {invite.name || 'A connect'} invited you to play
    </Text>
    <Btn small tone="quiet" label="Decline" onPress={onDecline} testID={`${game}-live-decline`} />
    <Btn small tone="main" label="Play" onPress={onAccept} testID={`${game}-live-accept`} />
  </View>
);

const styles = StyleSheet.create({
  banner: {
    alignSelf: 'stretch',
    minHeight: 48,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 7,
    paddingLeft: 13,
    paddingRight: 6,
    borderRadius: 15,
    borderWidth: 1,
    borderColor: 'rgba(18, 200, 234, 0.4)',
    backgroundColor: 'rgba(18, 200, 234, 0.12)',
  },
  bannerText: { flex: 1, minWidth: 0, color: C.text, fontSize: 13.5, fontWeight: '700' },
  cover: { ...StyleSheet.absoluteFill, zIndex: 20, backgroundColor: 'rgba(8, 15, 25, 0.74)' },
  coverIn: { flexGrow: 1, alignItems: 'center', justifyContent: 'center', padding: 18 },
  coverCard: { width: '100%', maxWidth: 340, alignItems: 'center', padding: 22, borderRadius: 24, borderWidth: 1, borderColor: C.line2, backgroundColor: C.raised },
  coverTitle: { color: C.text, fontSize: 20, fontWeight: '800', textAlign: 'center', marginTop: 14 },
  coverText: { color: C.muted, fontSize: 14, lineHeight: 20, textAlign: 'center', marginTop: 6 },
  coverActions: { alignSelf: 'stretch', gap: 9, marginTop: 18 },
  code: { minWidth: 116, paddingHorizontal: 18, paddingVertical: 10, borderRadius: 18, alignItems: 'center', backgroundColor: 'rgba(18, 200, 234, 0.13)' },
  codeLabel: { color: C.accent2, fontSize: 12, fontWeight: '800' },
  codeText: { color: C.text, fontSize: 34, fontWeight: '800' },
  tap: { minHeight: 44, flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: 8 },
  tapText: { color: C.accent2, fontSize: 14, fontWeight: '700' },
  notice: {
    position: 'absolute',
    top: 4,
    left: 12,
    right: 12,
    zIndex: 30,
    padding: 12,
    borderRadius: 15,
    borderWidth: 1,
    borderColor: 'rgba(245, 184, 31, 0.45)',
    backgroundColor: '#2A2A25',
  },
  noticeText: { color: '#FFE7B0', fontSize: 14, fontWeight: '600' },
  invite: { flexDirection: 'row', alignItems: 'center', gap: 8, borderColor: 'rgba(18, 200, 234, 0.5)', backgroundColor: '#13303F' },
  message: { flex: 1, alignItems: 'center', justifyContent: 'center', padding: 28, gap: 10 },
  messageTitle: { color: C.text, fontSize: 20, fontWeight: '800', textAlign: 'center' },
  messageText: { color: C.muted, fontSize: 14.5, lineHeight: 21, textAlign: 'center', maxWidth: 320 },
});
