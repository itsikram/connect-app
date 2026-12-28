import React, { useCallback, useContext, useEffect, useMemo, useRef, useState } from 'react';
import { StatusBar, StyleSheet } from 'react-native';
import { useFocusEffect, useIsFocused, useNavigation, useRoute } from '@react-navigation/native';
import { useSelector } from 'react-redux';
import GamePage from '../../components/GamePage';
import { useReduceMotion } from '../../components/glass/motion';
import { AuthContext } from '../../contexts/AuthContext';
import { useParlorGame } from '../../contexts/ParlorGameContext';
import type { RootState } from '../../store';
import { C } from '../chess/theme';
import { useChessInvites } from '../chess/useChessInvites';
import { leaveGame } from '../leaveGame';
import { CONFIG } from './config';
import { ParlorMenu } from './ParlorMenu';
import { ParlorTable } from './ParlorTable';
import type { ParlorScreenProps } from './screenProps';
import type { ParlorKey, TableProps } from './types';
import { useParlorAudio } from './useParlorAudio';

const NOTICE_MS = 5000;

/**
 * Who is at this phone. The stored sign-in is enough: without internet the
 * profile may never have loaded, and games on this phone must still open.
 */
const useIdentity = () => {
  const profile = useSelector((state: RootState) => state.profile) as any;
  const { user } = useContext(AuthContext) as any;
  const stored = typeof user?.profile === 'string' ? user.profile : user?.profile?._id;
  return {
    me: user ? String(profile?._id || stored || '') : '',
    myName: String(profile?.fullName || [user?.firstName, user?.surname].filter(Boolean).join(' ')),
    myAvatar: profile?.profilePic || null,
    myCover: profile?.coverPic || null,
  };
};

/**
 * Chor Police, Call Break or 8 Ball Pool in the Menu stack. Route params:
 *   gameId        the game on screen; without it this is the game's menu
 *   acceptInvite  opened from an invite: take the seat
 * Each game is its own screen (`push`), so Back returns to the menu.
 */
export const ParlorScreen: React.FC<{ game: ParlorKey; Table: React.FC<TableProps<any>> }> = ({ game, Table }) => {
  const { screen } = CONFIG[game];
  const navigation = useNavigation<any>();
  const route = useRoute<any>();
  const { setParlorGameActive } = useParlorGame();
  const gameId: string | null = route.params?.gameId || null;
  const acceptInvite = Boolean(route.params?.acceptInvite);

  // Full screen while the game is focused: the tab bar hides.
  useFocusEffect(
    useCallback(() => {
      setParlorGameActive(true);
      return () => setParlorGameActive(false);
    }, [setParlorGameActive]),
  );
  // On the pool table a drag from the edge is an aim, not the iPhone's swipe back.
  useEffect(() => {
    navigation.setOptions({ gestureEnabled: !(gameId && game === 'pool') });
  }, [navigation, gameId, game]);

  const onOpenGame = useCallback<ParlorScreenProps['onOpenGame']>(
    (id, options = {}) => {
      const params = { gameId: id, acceptInvite: Boolean(options.acceptInvite) };
      if (options.replace) navigation.replace(screen, params);
      else navigation.push(screen, params);
    },
    [navigation, screen],
  );
  const onShowMenu = useCallback(() => {
    const state = navigation.getState?.();
    const previous = state?.routes?.[state.index - 1];
    if (previous?.name === screen && !previous.params?.gameId) navigation.goBack();
    else navigation.replace(screen, { gameId: null });
  }, [navigation, screen]);
  const onExit = useCallback(() => leaveGame(navigation), [navigation]);
  const onShareWin = useCallback(
    (caption: string) => navigation.navigate('Home', { screen: 'HomeMain', params: { composerCaption: caption } }),
    [navigation],
  );

  const identity = useIdentity();
  const { soundsEnabled, toggleSounds, playSound } = useParlorAudio(game);
  const sound = useMemo(() => ({ enabled: soundsEnabled, toggle: toggleSounds, play: playSound }), [soundsEnabled, toggleSounds, playSound]);
  const focused = useIsFocused();
  const invites = useChessInvites({ me: identity.me, currentGameId: gameId, focused, playSound, game });
  const reduceMotion = useReduceMotion();

  const [notice, setNoticeText] = useState('');
  const timer = useRef<ReturnType<typeof setTimeout> | undefined>(undefined);
  const setNotice = useCallback((text: string) => {
    clearTimeout(timer.current);
    setNoticeText(text || '');
    if (text) timer.current = setTimeout(() => setNoticeText(''), NOTICE_MS);
  }, []);
  useEffect(() => () => clearTimeout(timer.current), []);

  const shared: ParlorScreenProps = { game, ...identity, sound, invites, notice, setNotice, reduceMotion, focused, onOpenGame, onShowMenu, onExit, onShareWin };
  return (
    <GamePage style={styles.root}>
      {focused && <StatusBar barStyle="light-content" />}
      {gameId ? <ParlorTable key={gameId} gameId={gameId} acceptInvite={acceptInvite} Table={Table} {...shared} /> : <ParlorMenu {...shared} />}
    </GamePage>
  );
};

const styles = StyleSheet.create({ root: { flex: 1, backgroundColor: C.bg } });
