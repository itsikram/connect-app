// Seats are still free: a link, invitations, or a room for phones nearby.
import React from 'react';
import { StyleSheet, Text, View } from 'react-native';
import { ChessIcon } from '../chess/icons';
import { Cover } from '../chess/tableParts';
import { C } from '../chess/theme';
import { Avatar, Btn } from '../chess/ui';
import type { LanStatus, useHostTap } from '../ludo/lan';
import { CONFIG } from './config';
import { words } from './shared';
import type { ParlorKey, ParlorPlayer } from './types';

export const WaitingRoom: React.FC<{
  game: ParlorKey;
  nearby: boolean;
  isHost: boolean;
  busy: boolean;
  players: ParlorPlayer[];
  mySeat: number;
  status: Pick<LanStatus, 'code'>;
  hostTap: ReturnType<typeof useHostTap>;
  onShare: () => void;
  onInvite: (seat: number) => void;
  onComputer: () => void;
  onCancel: () => void;
  /** Its room ID, in a game on the server. */
  room?: React.ReactNode;
}> = ({ game, nearby, isHost, busy, players, mySeat, status, hostTap, onShare, onInvite, onComputer, onCancel, room }) => {
  const { title } = CONFIG[game];
  const free = players.filter((player) => player.kind === 'open').length;
  return (
    <Cover
      testID={`${game}-lobby`}
      title={free === 1 ? 'Waiting for one more player' : `Waiting for ${free} players`}
      text={
        nearby
          ? `On the same Wi-Fi, open ${title}, tap Nearby and pick this game${hostTap.mode === 'ready' ? ', or hold the phones together' : ''}.`
          : 'The game starts when every seat is taken.'
      }
      art={
        nearby && status.code ? (
          <View style={styles.code} testID={`${game}-room-code`} accessible accessibilityLabel={`Room ${status.code}`}>
            <Text style={styles.codeLabel}>Room</Text>
            <Text style={styles.codeText}>{status.code}</Text>
          </View>
        ) : null
      }
    >
      {room}
      {players.map((player) => {
        const open = player.kind === 'open';
        const invited = player.invited;
        const name = player.seat === mySeat ? 'You' : open ? (invited ? words.firstName(invited.name) : 'Free seat') : words.firstName(player.name);
        return (
          <View key={player.seat} style={styles.seat} testID={`${game}-lobby-seat-${player.seat}`}>
            <Avatar player={open && invited ? { name: invited.name, avatar: invited.avatar } : player} size={30} />
            <Text style={styles.name} numberOfLines={1}>
              {name}
              {open && invited ? <Text style={styles.sub}>  invited</Text> : null}
            </Text>
            {open && isHost && !nearby && (
              <Btn small label={invited ? 'Change' : 'Invite'} onPress={() => onInvite(player.seat)} testID={`${game}-invite-seat-${player.seat}`} />
            )}
          </View>
        );
      })}
      {nearby && hostTap.mode === 'ready' ? (
        <View style={styles.tap} testID={`${game}-room-tap`}>
          <ChessIcon name="tap" size={18} color={C.accent} />
          <Text style={styles.tapText}>Ready for a tap (NFC)</Text>
        </View>
      ) : nearby && hostTap.mode ? (
        <Btn
          label={hostTap.mode === 'off' ? 'Turn on NFC' : 'Invite by tap'}
          onPress={hostTap.mode === 'off' ? hostTap.openSettings : hostTap.invite}
          disabled={hostTap.scanning}
          testID={`${game}-room-tap`}
        />
      ) : null}
      {!nearby && !room && <Btn tone="main" label="Share the link" onPress={onShare} testID={`${game}-share-link`} />}
      {isHost && <Btn label="Start with computers" disabled={busy} onPress={onComputer} testID={`${game}-play-computer`} />}
      <Btn tone="quiet" label={isHost ? 'Cancel game' : 'Leave'} disabled={busy} onPress={onCancel} testID={`${game}-cancel`} />
    </Cover>
  );
};

const styles = StyleSheet.create({
  code: { minWidth: 116, paddingHorizontal: 18, paddingVertical: 6, borderRadius: 18, alignItems: 'center', backgroundColor: 'rgba(18, 200, 234, 0.13)' },
  codeLabel: { color: C.accent2, fontSize: 12, fontWeight: '800' },
  codeText: { color: C.text, fontSize: 30, fontWeight: '800' },
  seat: { minHeight: 36, flexDirection: 'row', alignItems: 'center', gap: 10 },
  name: { flex: 1, minWidth: 0, color: C.text, fontSize: 15, fontWeight: '700' },
  sub: { color: C.muted, fontSize: 12.5 },
  tap: { minHeight: 36, flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: 8 },
  tapText: { color: C.accent2, fontSize: 14, fontWeight: '700' },
});
