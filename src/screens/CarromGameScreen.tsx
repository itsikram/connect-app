import React, { useCallback, useContext, useEffect, useMemo, useRef, useState } from 'react';
import { StatusBar, StyleSheet, Text, View } from 'react-native';
import GamePage from '../components/GamePage';
import { useFocusEffect, useIsFocused, useNavigation, useRoute } from '@react-navigation/native';
import { useSelector } from 'react-redux';
import { useReduceMotion } from '../components/glass/motion';
import { AuthContext } from '../contexts/AuthContext';
import { useCarromGame } from '../contexts/CarromGameContext';
import { CarromMenu, type CarromScreenProps } from '../lib/carrom/CarromMenu';
import { CarromTable } from '../lib/carrom/CarromTable';
import { useCarromAudio } from '../lib/carrom/useCarromAudio';
import { Header } from '../lib/chess/Header';
import { C } from '../lib/chess/theme';
import { useChessInvites } from '../lib/chess/useChessInvites';
import type { RootState } from '../store';

const NOTICE_MS = 5000;

/**
 * Carrom in the Menu stack. Route params:
 *   gameId        the game on screen; without it this is the carrom menu
 *   acceptInvite  opened from an invite: take the seat
 * Each game is its own screen (`push`), so Back returns to the carrom menu.
 */
const CarromGameScreen = () => {
  const navigation = useNavigation<any>();
  const route = useRoute<any>();
  const { setCarromGameActive } = useCarromGame();
  const gameId: string | null = route.params?.gameId || null;
  const acceptInvite = Boolean(route.params?.acceptInvite);

  // Full screen while carrom is focused: the tab bar hides.
  useFocusEffect(
    useCallback(() => {
      setCarromGameActive(true);
      return () => setCarromGameActive(false);
    }, [setCarromGameActive]),
  );
  // On a table a drag from the edge is an aim, not the iPhone's swipe back.
  // Android's own back gesture can't be stopped here; the seat is kept then.
  useEffect(() => {
    navigation.setOptions({ gestureEnabled: !gameId });
  }, [navigation, gameId]);

  const onOpenGame = useCallback<CarromScreenProps['onOpenGame']>(
    (id, options = {}) => {
      const params = { gameId: id, acceptInvite: Boolean(options.acceptInvite) };
      if (options.replace) navigation.replace('CarromGame', params);
      else navigation.push('CarromGame', params);
    },
    [navigation],
  );
  const onShowMenu = useCallback(() => {
    const state = navigation.getState?.();
    const previous = state?.routes?.[state.index - 1];
    if (previous?.name === 'CarromGame' && !previous.params?.gameId) navigation.goBack();
    else navigation.replace('CarromGame', { gameId: null });
  }, [navigation]);
  const onExit = useCallback(() => {
    if (navigation.canGoBack?.()) navigation.popToTop();
    else navigation.navigate('MenuHome');
  }, [navigation]);
  const onShareWin = useCallback(
    (caption: string) => navigation.navigate('Home', { screen: 'HomeMain', params: { composerCaption: caption } }),
    [navigation],
  );

  const myProfile = useSelector((state: RootState) => state.profile) as any;
  const me = myProfile?._id ? String(myProfile._id) : '';
  const { user } = useContext(AuthContext);
  const { soundsEnabled, toggleSounds, playSound } = useCarromAudio();
  const sound = useMemo(() => ({ enabled: soundsEnabled, toggle: toggleSounds, play: playSound }), [soundsEnabled, toggleSounds, playSound]);
  const focused = useIsFocused();
  const invites = useChessInvites({ me, currentGameId: gameId, focused, playSound, game: 'carrom' });
  const reduceMotion = useReduceMotion();

  const [notice, setNoticeText] = useState('');
  const timer = useRef<ReturnType<typeof setTimeout> | undefined>(undefined);
  const setNotice = useCallback((text: string) => {
    clearTimeout(timer.current);
    setNoticeText(text || '');
    if (text) timer.current = setTimeout(() => setNoticeText(''), NOTICE_MS);
  }, []);
  useEffect(() => () => clearTimeout(timer.current), []);

  const shared: CarromScreenProps = { me, myProfile, sound, invites, notice, setNotice, reduceMotion, focused, onOpenGame, onShowMenu, onExit, onShareWin };
  return (
    <GamePage style={styles.root}>
      <StatusBar barStyle="light-content" />
      {!me ? (
        <>
          <Header title="Carrom" onBack={onExit} backLabel="Back to the menu" game="carrom" />
          <View style={styles.message} testID="carrom-no-profile">
            <Text style={styles.text}>{user ? 'Your profile hasn’t loaded yet' : 'Sign in to play carrom.'}</Text>
            {user && <Text style={styles.small}>Check your internet, then close Connect and open it again.</Text>}
          </View>
        </>
      ) : gameId ? (
        <CarromTable key={gameId} gameId={gameId} acceptInvite={acceptInvite} {...shared} />
      ) : (
        <CarromMenu {...shared} />
      )}
    </GamePage>
  );
};

export default CarromGameScreen;

const styles = StyleSheet.create({
  root: { flex: 1, backgroundColor: C.bg },
  message: { flex: 1, alignItems: 'center', justifyContent: 'center', padding: 24 },
  text: { color: C.text, fontSize: 18, fontWeight: '700', textAlign: 'center' },
  small: { color: C.muted, fontSize: 15, lineHeight: 21, textAlign: 'center', marginTop: 8, maxWidth: 300 },
});
