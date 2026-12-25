import React, { useCallback, useEffect, useRef, useState } from 'react';
import { ActivityIndicator, Animated, Easing, ScrollView, StyleSheet, Text, TextInput, TouchableOpacity, View } from 'react-native';
import Modal from '../../components/SystemBarsModal';
import ProfileImage from '../../components/ProfileImage';
import KeyboardSafeView from '../../components/KeyboardSafeView';
import { SEAT_THEME, THEME } from './constants';
import { LudoIcon } from './LudoIcons';
import { getLanSession, lanNetwork, otherLanGame, useGuestTap, type LanIdentity, type LanNetwork, type LanRoom, type LanSession } from './lan';

/** What one way of hosting a game looks like on the Host tab. */
export interface NearbyChoice {
  id: string;
  label: string;
  sub?: string;
  testID: string;
  /** What the hosting phone creates the game with. */
  setup: Record<string, any>;
}

/** The game the sheet is for: its words, and how it is hosted. */
export interface NearbyGame {
  session: () => LanSession;
  /** Start of every test id. */
  id: string;
  /** The sound of a button. */
  click: string;
  question: string;
  choices: NearbyChoice[];
  /** Id of the choice picked at first. */
  first: string;
  steps: string[];
  seatColor: (player: { color: string }, index: number) => string;
}

const LUDO_NEARBY: NearbyGame = {
  session: getLanSession,
  id: 'ludo',
  click: 'buttonClick',
  question: 'How many players?',
  choices: [2, 3, 4].map((count) => ({
    id: String(count),
    label: String(count),
    sub: 'players',
    testID: `ludo-nearby-count-${count}`,
    setup: { playerCount: count, seats: [] },
  })),
  first: '4',
  steps: [
    'You get a room on this phone.',
    'Friends on the same Wi-Fi open Ludo, tap Nearby and pick your game.',
    'Seats nobody takes can be played by the computer.',
  ],
  seatColor: (player, index) => player.color || SEAT_THEME[index].base,
};

interface NearbySheetProps {
  /** Ludo when none is given. */
  game?: NearbyGame;
  visible: boolean;
  me: LanIdentity;
  onClose: () => void;
  /** Open the board of a nearby match (taking a seat when `take` is set). */
  onOpenGame: (gameId: string, take: boolean) => void;
  playSound?: (kind: string) => void;
}

/** Rings spreading out from the middle while the phone looks for games. */
const Radar: React.FC<{ active: boolean }> = ({ active }) => {
  const wave = useRef(new Animated.Value(0)).current;
  useEffect(() => {
    if (!active) {
      wave.stopAnimation();
      wave.setValue(0);
      return undefined;
    }
    const loop = Animated.loop(Animated.timing(wave, { toValue: 1, duration: 1800, easing: Easing.out(Easing.quad), useNativeDriver: true }));
    loop.start();
    return () => loop.stop();
  }, [active, wave]);
  return (
    <View style={styles.radar}>
      {[0, 0.5].map((shift) => {
        const phase = Animated.modulo(Animated.add(wave, shift), 1);
        return (
          <Animated.View
            key={shift}
            style={[
              styles.radarRing,
              {
                opacity: active ? phase.interpolate({ inputRange: [0, 0.1, 1], outputRange: [0, 0.7, 0] }) : 0,
                transform: [{ scale: phase.interpolate({ inputRange: [0, 1], outputRange: [0.45, 1.7] }) }],
              },
            ]}
          />
        );
      })}
      <View style={styles.radarCore}>
        <LudoIcon name="nearby" size={26} color={THEME.onAccent} />
      </View>
    </View>
  );
};

/**
 * Play on the local network: host a match on this phone, or join one that
 * another phone on the same Wi-Fi (or on its hotspot) is hosting. No internet
 * is used.
 */
export const NearbySheet: React.FC<NearbySheetProps> = ({ game = LUDO_NEARBY, visible, me, onClose, onOpenGame, playSound }) => {
  const lan = game.session();
  const other = visible ? otherLanGame(lan) : null;
  const [tab, setTab] = useState<'join' | 'host'>('join');
  const [rooms, setRooms] = useState<LanRoom[]>([]);
  const [scanning, setScanning] = useState(false);
  const [network, setNetwork] = useState<LanNetwork | null>(null);
  const [code, setCode] = useState('');
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState('');
  const [choice, setChoice] = useState(game.first);
  const aliveRef = useRef(false);
  const busyRef = useRef(false);

  const scan = useCallback(async () => {
    if (!lan.supported) return;
    setScanning(true);
    const [net, found] = await Promise.all([lanNetwork(), lan.findRooms(me).catch(() => ({ rooms: [] as LanRoom[], onNetwork: false }))]);
    if (!aliveRef.current) return;
    setNetwork(net);
    setRooms(found.rooms);
    if (found.rooms.length) setMessage('');
    setScanning(false);
  }, [lan, me]);

  // Keep looking while the Join tab is open.
  useEffect(() => {
    if (!visible) return undefined;
    aliveRef.current = true;
    setMessage('');
    lanNetwork().then((net) => aliveRef.current && setNetwork(net));
    if (tab !== 'join' || !lan.supported) return () => void (aliveRef.current = false);
    let timer: ReturnType<typeof setTimeout> | null = null;
    const loop = async () => {
      if (!busyRef.current) await scan();
      if (aliveRef.current) timer = setTimeout(loop, 2500);
    };
    loop();
    return () => {
      aliveRef.current = false;
      if (timer) clearTimeout(timer);
    };
  }, [visible, tab, lan.supported, scan]);

  const working = (on: boolean) => {
    busyRef.current = on;
    setBusy(on);
  };

  // Tap phones together (NFC): the host's phone hands over its room.
  const tap = useGuestTap({
    active: visible && tab === 'join' && lan.supported,
    me,
    lan,
    game: lan.game,
    onBusy: (on) => {
      working(on);
      if (on) {
        setMessage('');
        playSound?.(game.click);
      }
    },
    onJoined: (gameId, take) => {
      onClose();
      onOpenGame(gameId, take);
    },
    onMessage: (text) => {
      playSound?.('error');
      setMessage(text);
    },
  });

  if (!visible) return null;

  const join = async (room: Pick<LanRoom, 'ip' | 'port' | 'gameId' | 'member'>) => {
    if (busy) return;
    working(true);
    setMessage('');
    playSound?.(game.click);
    const result = await lan.joinRoom(me, room);
    working(false);
    if (!result.ok || !result.gameId) {
      playSound?.('error');
      setMessage(result.message || "Couldn't join that game.");
      return;
    }
    onClose();
    onOpenGame(result.gameId, !room.member);
  };

  const joinByCode = async () => {
    const typed = code.trim();
    if (!typed || busy) return;
    working(true);
    setMessage('');
    const room = await lan.findByCode(me, typed).catch(() => null);
    working(false);
    if (!room) {
      playSound?.('error');
      setMessage(`No game found in room ${typed}. Check the number and that both phones are on the same Wi-Fi.`);
      return;
    }
    join(room);
  };

  const host = async () => {
    if (busy) return;
    working(true);
    setMessage('');
    playSound?.(game.click);
    const result = await lan.hostGame(me, (game.choices.find((one) => one.id === choice) || game.choices[0]).setup);
    working(false);
    if (!result.ok || !result.gameId) {
      playSound?.('error');
      setMessage(result.message || "Couldn't start a nearby game.");
      return;
    }
    onClose();
    onOpenGame(result.gameId, false);
  };

  const offNetwork = Boolean(network && !network.ips.length);
  const where = network?.hotspot ? 'your hotspot' : network?.ssid ? `Wi-Fi “${network.ssid}”` : network?.ips.length ? 'this Wi-Fi' : '';

  return (
    <Modal visible transparent animationType="slide" onRequestClose={onClose}>
      <KeyboardSafeView force>
      <View style={styles.backdrop}>
        <TouchableOpacity style={StyleSheet.absoluteFill} onPress={onClose} accessibilityLabel="Close" activeOpacity={1} />
        <View style={styles.sheet} testID={`${game.id}-nearby-sheet`}>
          <View style={styles.grabber} />
          <View style={styles.head}>
            <View style={{ flex: 1 }}>
              <Text style={styles.title}>Play nearby</Text>
              <Text style={styles.sub}>
                {where ? `On ${where}. No internet needed.` : 'Phones on the same Wi-Fi or hotspot. No internet needed.'}
              </Text>
            </View>
            <TouchableOpacity style={styles.close} onPress={onClose} accessibilityLabel="Close">
              <LudoIcon name="close" size={18} color={THEME.text} />
            </TouchableOpacity>
          </View>

          {!lan.supported ? (
            <View style={styles.empty}>
              <LudoIcon name="phone" size={34} color={THEME.muted} />
              <Text style={styles.emptyTitle}>Not available here</Text>
              <Text style={styles.emptyCopy}>Nearby games need the Connect app installed on a phone. Update Connect and try again.</Text>
            </View>
          ) : (
            <>
              <View style={styles.tabs}>
                {(['join', 'host'] as const).map((key) => (
                  <TouchableOpacity
                    key={key}
                    style={[styles.tab, tab === key && styles.tabOn]}
                    onPress={() => {
                      setTab(key);
                      setMessage('');
                    }}
                    testID={`${game.id}-nearby-tab-${key}`}
                  >
                    <Text style={[styles.tabText, tab === key && styles.tabTextOn]}>{key === 'join' ? 'Join a game' : 'Host a game'}</Text>
                  </TouchableOpacity>
                ))}
              </View>

              {other ? (
                <View style={styles.warn} testID={`${game.id}-nearby-other`}>
                  <LudoIcon name="nearby" size={18} color={THEME.warn} />
                  <Text style={styles.warnText}>
                    This phone is in a nearby {other.game.title} game. It ends when you start or join another one.
                  </Text>
                </View>
              ) : null}

              {offNetwork ? (
                <View style={styles.warn}>
                  <LudoIcon name="nearby" size={18} color={THEME.warn} />
                  <Text style={styles.warnText}>
                    This phone isn't on Wi-Fi. Join the same Wi-Fi as your friends, or turn on your hotspot and let them connect to it.
                  </Text>
                </View>
              ) : null}

              {tab === 'join' ? (
                <ScrollView style={styles.body} keyboardShouldPersistTaps="handled" contentContainerStyle={{ paddingBottom: 8 }}>
                  {rooms.length === 0 ? (
                    <View style={styles.searching}>
                      <Radar active={scanning || !offNetwork} />
                      <Text style={styles.emptyTitle}>{offNetwork ? 'No network' : 'Looking for games…'}</Text>
                      <Text style={styles.emptyCopy}>
                        Ask a friend to tap Nearby, then Host a game. Their game shows up here in a few seconds.
                      </Text>
                    </View>
                  ) : (
                    rooms.map((room) => (
                      <TouchableOpacity
                        key={`${room.ip}:${room.port}:${room.gameId}`}
                        style={styles.room}
                        onPress={() => join(room)}
                        disabled={busy}
                        testID={`${game.id}-nearby-room-${room.gameId}`}
                      >
                        {room.hostAvatar ? (
                          <ProfileImage uri={room.hostAvatar} pixelSize={96} style={styles.roomAvatar} />
                        ) : (
                          <View style={[styles.roomAvatar, styles.roomAvatarFallback]}>
                            <Text style={styles.roomInitial}>{room.hostName.charAt(0).toUpperCase()}</Text>
                          </View>
                        )}
                        <View style={{ flex: 1 }}>
                          <Text style={styles.roomTitle} numberOfLines={1}>
                            {room.hostName}'s game
                          </Text>
                          <Text style={styles.roomSub} numberOfLines={1}>
                            {room.member
                              ? 'You have a seat here'
                              : `${room.joined} of ${room.playerCount} joined · ${room.open} seat${room.open === 1 ? '' : 's'} free`}
                          </Text>
                          <View style={styles.roomDots}>
                            {room.players.map((player, i) => (
                              <View
                                key={i}
                                style={[
                                  styles.roomDot,
                                  { borderColor: game.seatColor(player, i) },
                                  player.kind !== 'open' && { backgroundColor: game.seatColor(player, i) },
                                ]}
                              />
                            ))}
                          </View>
                        </View>
                        <View style={styles.joinPill}>
                          <Text style={styles.joinPillText}>{room.member ? 'Rejoin' : 'Join'}</Text>
                        </View>
                      </TouchableOpacity>
                    ))
                  )}

                  {tap.mode ? (
                    <View style={styles.tapRow} testID={`${game.id}-nearby-tap`}>
                      <View style={styles.tapIcon}>
                        <LudoIcon name="tap" size={22} color={THEME.accent} />
                      </View>
                      <View style={{ flex: 1, minWidth: 0 }}>
                        <Text style={styles.tapTitle}>Tap phones to join</Text>
                        <Text style={styles.tapCopy}>
                          {tap.mode === 'off'
                            ? 'NFC is switched off on this phone.'
                            : tap.mode === 'scan'
                              ? "Tap the button, then hold your iPhone against the host's Android phone."
                              : "Hold the back of this phone against the back of the host's phone."}
                        </Text>
                      </View>
                      {tap.mode === 'ready' ? (
                        <View style={styles.tapReady}>
                          <View style={styles.tapDot} />
                          <Text style={styles.tapReadyText}>Ready</Text>
                        </View>
                      ) : (
                        <TouchableOpacity
                          style={[styles.tapBtn, (busy || tap.scanning) && { opacity: 0.5 }]}
                          onPress={tap.mode === 'off' ? tap.openSettings : tap.scan}
                          disabled={busy || tap.scanning}
                          testID={`${game.id}-nearby-tap-button`}
                        >
                          <Text style={styles.tapBtnText}>{tap.mode === 'off' ? 'Turn on' : 'Tap now'}</Text>
                        </TouchableOpacity>
                      )}
                    </View>
                  ) : tap.sideload ? (
                    <Text style={styles.hint}>Tap to join (NFC) isn't part of this iPhone build. Pick the game from the list or use the room number.</Text>
                  ) : null}

                  <Text style={styles.label}>Or enter the room number</Text>
                  <View style={styles.codeRow}>
                    <TextInput
                      style={styles.codeInput}
                      value={code}
                      onChangeText={(text) => {
                        setCode(text.replace(/[^0-9.:]/g, '').slice(0, 21));
                        setMessage('');
                      }}
                      placeholder="e.g. 23"
                      placeholderTextColor={THEME.muted}
                      keyboardType="numbers-and-punctuation"
                      returnKeyType="go"
                      onSubmitEditing={joinByCode}
                      testID={`${game.id}-nearby-code`}
                    />
                    <TouchableOpacity
                      style={[styles.codeBtn, (!code.trim() || busy) && { opacity: 0.5 }]}
                      onPress={joinByCode}
                      disabled={!code.trim() || busy}
                      testID={`${game.id}-nearby-code-join`}
                    >
                      <Text style={styles.primaryText}>Join</Text>
                    </TouchableOpacity>
                  </View>
                  <Text style={styles.hint}>The host sees the room number on their waiting screen.</Text>
                </ScrollView>
              ) : (
                <View style={styles.body}>
                  <Text style={styles.label}>{game.question}</Text>
                  <View style={styles.counts}>
                    {game.choices.map(({ id, label, sub, testID }) => (
                      <TouchableOpacity
                        key={id}
                        style={[styles.count, choice === id && styles.countOn]}
                        onPress={() => setChoice(id)}
                        accessibilityState={{ selected: choice === id }}
                        testID={testID}
                      >
                        <Text style={[styles.countText, label.length > 2 && { fontSize: 16 }, choice === id && styles.countTextOn]}>{label}</Text>
                        {sub ? <Text style={[styles.countSub, choice === id && { color: THEME.onAccent }]}>{sub}</Text> : null}
                      </TouchableOpacity>
                    ))}
                  </View>
                  <View style={styles.steps}>
                    {game.steps.map((line, i) => (
                      <View key={i} style={styles.step}>
                        <View style={styles.stepNum}>
                          <Text style={styles.stepNumText}>{i + 1}</Text>
                        </View>
                        <Text style={styles.stepText}>{line}</Text>
                      </View>
                    ))}
                  </View>
                  <TouchableOpacity
                    style={[styles.primary, (busy || offNetwork) && { opacity: 0.55 }]}
                    onPress={host}
                    disabled={busy || offNetwork}
                    testID={`${game.id}-nearby-host`}
                  >
                    {busy ? <ActivityIndicator color={THEME.onAccent} /> : <Text style={styles.primaryText}>Create room</Text>}
                  </TouchableOpacity>
                </View>
              )}

              {message ? (
                <Text style={styles.message} testID={`${game.id}-nearby-message`}>
                  {message}
                </Text>
              ) : null}
            </>
          )}
        </View>
      </View>
      </KeyboardSafeView>
    </Modal>
  );
};

const styles = StyleSheet.create({
  backdrop: { flex: 1, justifyContent: 'flex-end', backgroundColor: 'rgba(4, 8, 14, 0.72)' },
  sheet: {
    maxHeight: '88%',
    backgroundColor: THEME.bgElevated,
    borderTopLeftRadius: 28,
    borderTopRightRadius: 28,
    borderWidth: 1,
    borderBottomWidth: 0,
    borderColor: THEME.borderStrong,
    paddingHorizontal: 18,
    paddingBottom: 26,
  },
  grabber: { alignSelf: 'center', width: 40, height: 4, borderRadius: 2, backgroundColor: THEME.borderStrong, marginTop: 8, marginBottom: 12 },
  head: { flexDirection: 'row', alignItems: 'flex-start', gap: 12, marginBottom: 14 },
  title: { color: THEME.text, fontSize: 22, fontWeight: '800', letterSpacing: -0.3 },
  sub: { color: THEME.muted, fontSize: 13, marginTop: 3, lineHeight: 18 },
  close: {
    width: 36,
    height: 36,
    borderRadius: 18,
    alignItems: 'center',
    justifyContent: 'center',
    backgroundColor: THEME.surface,
    borderWidth: 1,
    borderColor: THEME.border,
  },
  tabs: { flexDirection: 'row', padding: 4, borderRadius: 16, backgroundColor: THEME.surface, marginBottom: 14 },
  tab: { flex: 1, minHeight: 42, borderRadius: 12, alignItems: 'center', justifyContent: 'center' },
  tabOn: { backgroundColor: THEME.accent },
  tabText: { color: THEME.muted, fontWeight: '700', fontSize: 14 },
  tabTextOn: { color: THEME.onAccent, fontWeight: '800' },
  warn: {
    flexDirection: 'row',
    gap: 10,
    alignItems: 'flex-start',
    padding: 12,
    borderRadius: 14,
    backgroundColor: 'rgba(245, 184, 31, 0.12)',
    borderWidth: 1,
    borderColor: 'rgba(245, 184, 31, 0.4)',
    marginBottom: 12,
  },
  warnText: { flex: 1, color: THEME.text, fontSize: 13, lineHeight: 18 },
  body: { flexGrow: 0 },
  searching: { alignItems: 'center', paddingVertical: 10 },
  radar: { width: 120, height: 120, alignItems: 'center', justifyContent: 'center', marginBottom: 6 },
  radarRing: { position: 'absolute', width: 70, height: 70, borderRadius: 35, borderWidth: 2, borderColor: THEME.accent },
  radarCore: { width: 56, height: 56, borderRadius: 28, backgroundColor: THEME.accent, alignItems: 'center', justifyContent: 'center' },
  empty: { alignItems: 'center', paddingVertical: 22, gap: 6 },
  emptyTitle: { color: THEME.text, fontWeight: '800', fontSize: 16 },
  emptyCopy: { color: THEME.muted, fontSize: 13, lineHeight: 19, textAlign: 'center', maxWidth: 300, marginTop: 4 },
  room: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 12,
    padding: 12,
    borderRadius: 18,
    backgroundColor: THEME.surface,
    borderWidth: 1,
    borderColor: THEME.border,
    marginBottom: 8,
  },
  roomAvatar: { width: 46, height: 46, borderRadius: 23 },
  roomAvatarFallback: { backgroundColor: THEME.accent, alignItems: 'center', justifyContent: 'center' },
  roomInitial: { color: THEME.onAccent, fontWeight: '800', fontSize: 18 },
  roomTitle: { color: THEME.text, fontWeight: '800', fontSize: 15 },
  roomSub: { color: THEME.muted, fontSize: 12.5, marginTop: 2 },
  roomDots: { flexDirection: 'row', gap: 5, marginTop: 6 },
  roomDot: { width: 10, height: 10, borderRadius: 5, borderWidth: 1.5 },
  joinPill: { paddingHorizontal: 16, minHeight: 38, borderRadius: 12, backgroundColor: THEME.accent, alignItems: 'center', justifyContent: 'center' },
  joinPillText: { color: THEME.onAccent, fontWeight: '800' },
  label: { color: THEME.muted, fontSize: 12, fontWeight: '800', letterSpacing: 0.8, textTransform: 'uppercase', marginTop: 14, marginBottom: 8 },
  codeRow: { flexDirection: 'row', gap: 8 },
  codeInput: {
    flex: 1,
    minWidth: 0,
    minHeight: 48,
    borderRadius: 14,
    paddingHorizontal: 14,
    color: THEME.text,
    fontSize: 18,
    fontWeight: '700',
    letterSpacing: 1,
    backgroundColor: THEME.surface,
    borderWidth: 1,
    borderColor: THEME.border,
  },
  codeBtn: { minWidth: 84, borderRadius: 14, backgroundColor: THEME.accent, alignItems: 'center', justifyContent: 'center' },
  hint: { color: THEME.muted, fontSize: 12, marginTop: 8 },
  tapRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 12,
    marginTop: 12,
    padding: 12,
    borderRadius: 16,
    backgroundColor: 'rgba(18, 200, 234, 0.08)',
    borderWidth: 1,
    borderColor: 'rgba(18, 200, 234, 0.35)',
  },
  tapIcon: {
    width: 40,
    height: 40,
    borderRadius: 20,
    alignItems: 'center',
    justifyContent: 'center',
    backgroundColor: 'rgba(18, 200, 234, 0.14)',
  },
  tapTitle: { color: THEME.text, fontWeight: '800', fontSize: 14 },
  tapCopy: { color: THEME.muted, fontSize: 12.5, lineHeight: 17, marginTop: 2 },
  tapReady: { flexDirection: 'row', alignItems: 'center', gap: 6 },
  tapDot: { width: 8, height: 8, borderRadius: 4, backgroundColor: THEME.success },
  tapReadyText: { color: THEME.success, fontWeight: '800', fontSize: 12 },
  tapBtn: { minHeight: 36, paddingHorizontal: 14, borderRadius: 12, backgroundColor: THEME.accent, alignItems: 'center', justifyContent: 'center' },
  tapBtnText: { color: THEME.onAccent, fontWeight: '800', fontSize: 13 },
  counts: { flexDirection: 'row', gap: 8 },
  count: {
    flex: 1,
    paddingVertical: 12,
    borderRadius: 16,
    alignItems: 'center',
    backgroundColor: THEME.surface,
    borderWidth: 1,
    borderColor: THEME.border,
  },
  countOn: { backgroundColor: THEME.accent, borderColor: THEME.accent },
  countText: { color: THEME.text, fontSize: 22, fontWeight: '800' },
  countTextOn: { color: THEME.onAccent },
  countSub: { color: THEME.muted, fontSize: 11.5, marginTop: 1 },
  steps: { marginTop: 16, gap: 10 },
  step: { flexDirection: 'row', gap: 10, alignItems: 'flex-start' },
  stepNum: { width: 22, height: 22, borderRadius: 11, backgroundColor: THEME.surfaceHover, alignItems: 'center', justifyContent: 'center' },
  stepNumText: { color: THEME.text, fontWeight: '800', fontSize: 12 },
  stepText: { flex: 1, color: THEME.muted, fontSize: 13.5, lineHeight: 19 },
  primary: { marginTop: 18, minHeight: 50, borderRadius: 16, backgroundColor: THEME.accent, alignItems: 'center', justifyContent: 'center' },
  primaryText: { color: THEME.onAccent, fontWeight: '800', fontSize: 15 },
  message: {
    marginTop: 12,
    color: '#FFC9CD',
    fontSize: 13,
    lineHeight: 18,
    textAlign: 'center',
    padding: 10,
    borderRadius: 12,
    overflow: 'hidden',
    backgroundColor: 'rgba(240, 97, 109, 0.14)',
  },
});
