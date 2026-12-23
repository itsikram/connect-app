import React from 'react';
import { View, Text, TouchableOpacity, StyleSheet } from 'react-native';
import { SEAT_THEME, THEME } from './constants';
import { LudoIcon, type LudoIconName } from './LudoIcons';

interface GameHeaderProps {
  gameStarted: boolean;
  playWithComputer: boolean;
  gameId: string | null;
  onStartGame: () => void;
  onResetGame?: () => void;
  onExitGame: () => void;
  canPause?: boolean;
  pauseDisabled?: boolean;
  onPauseGame?: () => void;
  subtitle?: string;
  soundsEnabled?: boolean;
  onToggleSounds?: () => void;
}

const IconButton: React.FC<{
  icon: LudoIconName;
  label: string;
  onPress: () => void;
  testID?: string;
  disabled?: boolean;
  tone?: 'plain' | 'danger' | 'on';
}> = ({ icon, label, onPress, testID, disabled, tone = 'plain' }) => (
  <TouchableOpacity
    style={[styles.iconBtn, tone === 'danger' && styles.iconBtnDanger, tone === 'on' && styles.iconBtnOn, disabled && { opacity: 0.45 }]}
    onPress={onPress}
    disabled={disabled}
    testID={testID}
    accessibilityRole="button"
    accessibilityLabel={label}
    hitSlop={{ top: 6, bottom: 6, left: 4, right: 4 }}
  >
    <LudoIcon name={icon} size={19} color={tone === 'danger' ? '#FFB3B8' : tone === 'on' ? THEME.accent : THEME.text} />
  </TouchableOpacity>
);

/** Top bar of the Ludo menu and of a board: what you are playing and the main controls. */
export const GameHeader: React.FC<GameHeaderProps> = ({
  gameStarted,
  playWithComputer,
  gameId,
  onResetGame,
  onExitGame,
  canPause,
  pauseDisabled,
  onPauseGame,
  subtitle: subtitleOverride,
  soundsEnabled,
  onToggleSounds,
}) => {
  const inGame = Boolean(gameId) || gameStarted;
  const subtitle =
    subtitleOverride ||
    (gameStarted ? (gameId ? 'Online match' : playWithComputer ? 'Vs computer' : 'Local match') : 'Classic board game');

  return (
    <View style={styles.header}>
      {!inGame ? (
        <IconButton icon="back" label="Close Ludo" onPress={onExitGame} testID="ludo-header-back" />
      ) : null}
      <View style={styles.brand}>
        <View style={styles.mark}>
          {SEAT_THEME.map((seat) => (
            <View key={seat.name} style={[styles.markCell, { backgroundColor: seat.base }]} />
          ))}
        </View>
        <View style={{ flexShrink: 1 }}>
          <Text style={styles.title} numberOfLines={1}>
            Ludo
          </Text>
          <Text style={styles.subtitle} numberOfLines={1}>
            {subtitle}
          </Text>
        </View>
      </View>
      <View style={styles.actions}>
        {onToggleSounds ? (
          <IconButton
            icon={soundsEnabled ? 'soundOn' : 'soundOff'}
            label={soundsEnabled ? 'Turn sound off' : 'Turn sound on'}
            onPress={onToggleSounds}
            tone={soundsEnabled ? 'on' : 'plain'}
            testID="ludo-sound"
          />
        ) : null}
        {inGame && canPause && onPauseGame ? (
          <IconButton icon="pause" label="Pause this game" onPress={onPauseGame} disabled={pauseDisabled} testID="ludo-pause" />
        ) : null}
        {inGame && onResetGame ? <IconButton icon="restart" label="Restart" onPress={onResetGame} testID="ludo-restart" /> : null}
        {inGame ? <IconButton icon="exit" label="Leave this game" onPress={onExitGame} tone="danger" testID="ludo-leave" /> : null}
      </View>
    </View>
  );
};

const styles = StyleSheet.create({
  header: {
    width: '100%',
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
    paddingHorizontal: 14,
    paddingTop: 10,
    paddingBottom: 10,
    backgroundColor: 'rgba(10, 17, 28, 0.9)',
    borderBottomWidth: StyleSheet.hairlineWidth,
    borderBottomColor: THEME.borderStrong,
  },
  brand: { flexDirection: 'row', alignItems: 'center', gap: 10, flex: 1, minWidth: 0 },
  mark: {
    width: 36,
    height: 36,
    borderRadius: 11,
    backgroundColor: '#FFFFFF',
    flexDirection: 'row',
    flexWrap: 'wrap',
    alignContent: 'center',
    justifyContent: 'center',
    gap: 3,
    padding: 6,
  },
  markCell: { width: 10, height: 10, borderRadius: 3.5 },
  title: { fontSize: 19, fontWeight: '800', color: THEME.text, letterSpacing: -0.3 },
  subtitle: { fontSize: 11.5, color: THEME.muted, marginTop: 1 },
  actions: { flexDirection: 'row', alignItems: 'center', gap: 8 },
  iconBtn: {
    width: 38,
    height: 38,
    borderRadius: 19,
    alignItems: 'center',
    justifyContent: 'center',
    backgroundColor: THEME.surface,
    borderWidth: 1,
    borderColor: THEME.border,
  },
  iconBtnOn: { borderColor: 'rgba(18, 200, 234, 0.45)', backgroundColor: 'rgba(18, 200, 234, 0.1)' },
  iconBtnDanger: { borderColor: 'rgba(240, 97, 109, 0.4)', backgroundColor: 'rgba(240, 97, 109, 0.14)' },
});
