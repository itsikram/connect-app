// Pass and play: nobody's chit or cards are shown until the phone is in their hands.
import React from 'react';
import { StyleSheet, View } from 'react-native';
import { Cover } from '../chess/tableParts';
import { Avatar, Btn } from '../chess/ui';
import { Chit } from './art';
import { words } from './shared';
import type { ParlorKey, ParlorPlayer } from './types';

export const PassCover: React.FC<{
  game: ParlorKey;
  player: ParlorPlayer;
  /** What the phone is passed for. */
  text: string;
  yes: string;
  /** Chor Police: the player's chit, once they asked to see it. */
  chit?: string | null;
  onDone: () => void;
}> = ({ game, player, text, yes, chit, onDone }) => (
  <View style={styles.cover}>
    <Cover
      testID={`${game}-pass`}
      title={chit ? `You are the ${words.ROLE_NAMES[chit]}` : `Pass the phone to ${player.kind === 'local' ? player.name : words.firstName(player.name)}`}
      text={chit ? 'Remember it, then hide it.' : text}
      art={chit ? <Chit role={chit} size={104} /> : <Avatar player={player} size={72} />}
    >
      <Btn tone="main" label={yes} onPress={onDone} testID={`${game}-pass-yes`} />
    </Cover>
  </View>
);

// Nothing of the table shows through.
const styles = StyleSheet.create({ cover: { ...StyleSheet.absoluteFill, zIndex: 20, backgroundColor: '#0A111C' } });
