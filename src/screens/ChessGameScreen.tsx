import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { StatusBar, StyleSheet, Text, View } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { useFocusEffect, useIsFocused, useNavigation, useRoute } from '@react-navigation/native';
import { useSelector } from 'react-redux';
import { useReduceMotion } from '../components/glass/motion';
import { useChessGame } from '../contexts/ChessGameContext';
import { ChessMenu, type ChessScreenProps } from '../lib/chess/ChessMenu';
import { ChessTable } from '../lib/chess/ChessTable';
import { C } from '../lib/chess/theme';
import { useChessAudio } from '../lib/chess/useChessAudio';
import { useChessInvites } from '../lib/chess/useChessInvites';
import type { RootState } from '../store';

const NOTICE_MS = 5000;

/**
 * Chess in the Menu stack. Route params:
 *   gameId        the game on screen; without it this is the chess menu
 *   acceptInvite  opened from an invite: take the seat
 * Each game is its own screen (`push`), so Back returns to the chess menu.
 */
const ChessGameScreen = () => {
  const navigation = useNavigation<any>();
  const route = useRoute<any>();
  const { setChessGameActive } = useChessGame();
  const gameId: string | null = route.params?.gameId || null;
  const acceptInvite = Boolean(route.params?.acceptInvite);

  // Full screen while chess is focused: the tab bar hides.
  useFocusEffect(
    useCallback(() => {
      setChessGameActive(true);
      return () => setChessGameActive(false);
    }, [setChessGameActive]),
  );

  const onOpenGame = useCallback<ChessScreenProps['onOpenGame']>(
    (id, options = {}) => {
      const params = { gameId: id, acceptInvite: Boolean(options.acceptInvite) };
      if (options.replace) navigation.replace('ChessGame', params);
      else navigation.push('ChessGame', params);
    },
    [navigation],
  );
  const onShowMenu = useCallback(() => {
    const state = navigation.getState?.();
    const previous = state?.routes?.[state.index - 1];
    if (previous?.name === 'ChessGame' && !previous.params?.gameId) navigation.goBack();
    else navigation.replace('ChessGame', { gameId: null });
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
  const { soundsEnabled, toggleSounds, playSound } = useChessAudio();
  const sound = useMemo(() => ({ enabled: soundsEnabled, toggle: toggleSounds, play: playSound }), [soundsEnabled, toggleSounds, playSound]);
  const focused = useIsFocused();
  const invites = useChessInvites({ me, currentGameId: gameId, focused, playSound });
  const reduceMotion = useReduceMotion();

  const [notice, setNoticeText] = useState('');
  const timer = useRef<ReturnType<typeof setTimeout> | undefined>(undefined);
  const setNotice = useCallback((text: string) => {
    clearTimeout(timer.current);
    setNoticeText(text || '');
    if (text) timer.current = setTimeout(() => setNoticeText(''), NOTICE_MS);
  }, []);
  useEffect(() => () => clearTimeout(timer.current), []);

  const shared: ChessScreenProps = { me, myProfile, sound, invites, notice, setNotice, reduceMotion, focused, onOpenGame, onShowMenu, onExit, onShareWin };
  return (
    <SafeAreaView style={styles.root} edges={['top', 'bottom']}>
      <StatusBar barStyle="light-content" />
      {!me ? (
        <View style={styles.message}>
          <Text style={styles.text}>Sign in to play chess.</Text>
        </View>
      ) : gameId ? (
        <ChessTable key={gameId} gameId={gameId} acceptInvite={acceptInvite} {...shared} />
      ) : (
        <ChessMenu {...shared} />
      )}
    </SafeAreaView>
  );
};

export default ChessGameScreen;

const styles = StyleSheet.create({
  root: { flex: 1, backgroundColor: C.bg },
  message: { flex: 1, alignItems: 'center', justifyContent: 'center', padding: 24 },
  text: { color: C.text, fontSize: 18, fontWeight: '700' },
});
