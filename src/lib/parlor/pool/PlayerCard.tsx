// A player, the group they play and the balls of it that are down.
import React, { memo } from 'react';
import { StyleSheet, Text, View } from 'react-native';
import { C } from '../../chess/theme';
import { ballColor } from './art';

const GROUP_TEXT: Record<string, string> = { solid: 'Solids', stripe: 'Stripes' };

/** `down` is a text ("1,3,5") so that the card is drawn again only when it changes. */
export const PlayerCard = memo(({ seat, name, group, down, active, away }: { seat: number; name: string; group: string | null; down: string; active: boolean; away: boolean }) => {
  const balls = down ? down.split(',').map(Number) : [];
  const line = away ? 'Away' : group ? GROUP_TEXT[group] : 'Open table';
  return (
    <View
      style={[styles.card, active && styles.active]}
      testID={`pool-player-${seat}`}
      accessible
      accessibilityLabel={`${name}. ${line}. ${group ? `${balls.length} of 7 down.` : ''}${active ? ' Playing now.' : ''}`}
    >
      <Text style={styles.name} numberOfLines={1} maxFontSizeMultiplier={1.2}>
        {name}
        <Text style={[styles.group, away && { color: C.warn }]}>{`  ${line}`}</Text>
      </Text>
      <View style={styles.tray}>
        {Array.from({ length: 7 }, (_, i) => {
          const id = balls[i];
          return (
            <View key={i} testID={id ? `pool-tray-${seat}-${id}` : undefined} style={[styles.slot, id !== undefined && { backgroundColor: id > 8 ? '#F4F1E8' : ballColor(id), borderColor: ballColor(id) }]}>
              {id > 8 && <View style={[styles.band, { backgroundColor: ballColor(id) }]} />}
            </View>
          );
        })}
      </View>
    </View>
  );
});
PlayerCard.displayName = 'PlayerCard';

const styles = StyleSheet.create({
  card: { flex: 1, height: 44, paddingHorizontal: 8, justifyContent: 'center', gap: 4, borderRadius: 13, borderWidth: 1.5, borderColor: C.line, backgroundColor: C.raised },
  active: { borderColor: C.accent, backgroundColor: '#12303F' },
  name: { color: C.text, fontSize: 13, fontWeight: '800' },
  group: { color: C.muted, fontSize: 11.5, fontWeight: '600' },
  tray: { flexDirection: 'row', gap: 3 },
  slot: { width: 13, height: 13, borderRadius: 7, borderWidth: 1, borderColor: C.line2, alignItems: 'center', justifyContent: 'center', overflow: 'hidden' },
  band: { width: 13, height: 7 },
});
