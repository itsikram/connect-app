import React, { useCallback, useEffect, useRef, useState } from 'react';
import { ActivityIndicator, PanResponder, Pressable, StyleSheet, Text, useWindowDimensions, View } from 'react-native';
import * as ImagePicker from 'expo-image-picker';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import Icon from 'react-native-vector-icons/FontAwesome5';
import { useModernToast } from '../../contexts/ModernToastContext';
import api from '../../lib/api';
import { canCapture, importPicture, isCovered, onVideo, startRecording, stopRecording, takePicture, type Picture } from '../../lib/bugReport/native';
import { pageInfo, watchErrors } from '../../lib/bugReport/pageInfo';
import { newReportId, newShotFile, VIDEO_FILE } from '../../lib/bugReport/reportStore';
import { keepButtonPlace, onBugRequest, useReporterState, type BugRequest, type ButtonPlace } from '../../lib/bugReport/reporterState';
import { clock, type BugReport } from '../../lib/bugReport/reportText';
import { navigate } from '../../lib/navigationService';
import { getScreenShareState } from '../../lib/screenShare';
import BugReportEditor, { type Draft } from './BugReportEditor';

const SIZE = 48;
const DRAG_PX = 6;
const MENU_WIDTH = 236;
const WAIT_SECONDS = 3;

const sleep = (ms: number) => new Promise<void>(resolve => setTimeout(resolve, ms));
const within = (value: number, low: number, high: number) => Math.min(Math.max(value, low), high);
const messageOf = (error: any, otherwise: string) => (error?.code === 'protected' ? String(error.message) : otherwise);

type ButtonProps = {
  busy: boolean;
  waiting: number;
  recordingSince: number | null;
  onPicture: () => void;
  onLater: () => void;
  onVideo: () => void;
  onNote: () => void;
  onList: () => void;
};

const MenuItem = ({ icon, label, hint, onPress }: { icon: string; label: string; hint?: string; onPress: () => void }) => (
  <Pressable
    onPress={onPress}
    accessibilityRole="menuitem"
    accessibilityLabel={label}
    accessibilityHint={hint}
    style={({ pressed }) => [styles.item, pressed && styles.pressed]}
  >
    <Icon name={icon} size={17} color="#3cc6e2" style={styles.itemIcon} />
    <View style={styles.itemWords}>
      <Text style={styles.itemText}>{label}</Text>
      {hint ? <Text style={styles.itemHint}>{hint}</Text> : null}
    </View>
  </Pressable>
);

const BugButton = ({ busy, waiting, recordingSince, onPicture, onLater, onVideo: record, onNote, onList }: ButtonProps) => {
  const insets = useSafeAreaInsets();
  const window = useWindowDimensions();
  const kept = useReporterState().place;
  const [moving, setMoving] = useState<ButtonPlace | null>(null);
  const [open, setOpen] = useState(false);
  const [, tick] = useState(0);
  const place = moving || kept;
  const room = Math.max(1, window.height - insets.top - insets.bottom - SIZE);
  const top = insets.top + place.y * room;

  useEffect(() => {
    if (!recordingSince) return undefined;
    setOpen(false);
    const timer = setInterval(() => tick(n => n + 1), 500);
    return () => clearInterval(timer);
  }, [recordingSince]);

  const latest = useRef({ kept, room, width: window.width, top: insets.top });
  latest.current = { kept, room, width: window.width, top: insets.top };
  const pan = useRef(
    PanResponder.create({
      // Only a drag; a press stays a press.
      onMoveShouldSetPanResponderCapture: (_, { dx, dy }) => Math.hypot(dx, dy) > DRAG_PX,
      onPanResponderGrant: () => setOpen(false),
      onPanResponderMove: (_, { moveX, moveY }) => setMoving(placeAt(moveX, moveY)),
      onPanResponderRelease: (_, { moveX, moveY }) => {
        keepButtonPlace(placeAt(moveX, moveY));
        setMoving(null);
      },
      onPanResponderTerminate: () => setMoving(null),
    }),
  ).current;
  function placeAt(x: number, y: number): ButtonPlace {
    const now = latest.current;
    return { side: x < now.width / 2 ? 'left' : 'right', y: within((y - SIZE / 2 - now.top) / now.room, 0, 1) };
  }

  const choose = (action: () => void) => () => {
    setOpen(false);
    action();
  };
  const side = { [place.side]: 6 };
  const up = place.y > 0.5;
  return (
    <>
      {open ? (
        <Pressable style={StyleSheet.absoluteFill} onPress={() => setOpen(false)} accessibilityLabel="Close the bug menu" />
      ) : null}
      {open ? (
        <View
          accessibilityRole="menu"
          style={[styles.menu, side, up ? { bottom: window.height - top + 8 } : { top: top + SIZE + 8 }]}
        >
          {canCapture() ? (
            <>
              <MenuItem icon="camera" label="Picture of this screen" onPress={choose(onPicture)} />
              <MenuItem
                icon="clock"
                label={`Picture in ${WAIT_SECONDS} seconds`}
                hint="First open the window it is about"
                onPress={choose(onLater)}
              />
              <MenuItem icon="video" label="Record the screen" onPress={choose(record)} />
            </>
          ) : null}
          <MenuItem icon="pen" label="Write a note" onPress={choose(onNote)} />
          <MenuItem icon="list" label="My reports" onPress={choose(onList)} />
        </View>
      ) : null}
      <View style={[styles.button, side, { top }]} {...pan.panHandlers}>
        {recordingSince ? (
          <Pressable style={[styles.round, styles.recording]} onPress={stopRecording} accessibilityRole="button" accessibilityLabel="Stop the video">
            <View style={styles.stop} />
            <Text style={styles.time}>{clock(Date.now() - recordingSince)}</Text>
          </Pressable>
        ) : (
          <Pressable
            style={styles.round}
            onPress={() => setOpen(now => !now)}
            disabled={busy || waiting > 0}
            accessibilityRole="button"
            accessibilityLabel="Report a bug"
            accessibilityState={{ expanded: open, busy }}
          >
            {waiting ? (
              <Text style={styles.time}>{waiting}</Text>
            ) : busy ? (
              <ActivityIndicator color="#fff" />
            ) : (
              <Icon name={open ? 'times' : 'bug'} size={19} color="#fff" />
            )}
          </Pressable>
        )}
      </View>
    </>
  );
};

type Props = { myId: string; on: boolean; locked: boolean; first: BugRequest | null };

const BugReporter = ({ myId, on, locked, first }: Props) => {
  const { showToast } = useModernToast();
  const [busy, setBusy] = useState(false);
  const [waiting, setWaiting] = useState(0);
  const [hidden, setHidden] = useState(false);
  const [recordingSince, setRecordingSince] = useState<number | null>(null);
  const [draft, setDraft] = useState<Draft | null>(null);
  const state = useRef({ working: false, recording: false, alive: true, locked });
  state.current.locked = locked;
  const draftRef = useRef<Draft | null>(null);
  draftRef.current = draft;
  const videoInfo = useRef<Awaited<ReturnType<typeof pageInfo>> | null>(null);

  useEffect(() => {
    if (on) watchErrors(api);
  }, [on]);

  const newReport = useCallback(
    (extra: Awaited<ReturnType<typeof pageInfo>>): BugReport => ({
      id: newReportId(),
      ownerId: myId,
      createdAt: Date.now(),
      note: '',
      shots: [],
      ...extra,
    }),
    [myId],
  );

  /** iPhone shows nothing over an open sheet: the editor waits until it is closed. */
  const edit = useCallback(async (next: Draft) => {
    while (state.current.alive && (await isCovered())) await sleep(300);
    if (state.current.alive) setDraft(next);
  }, []);

  const openPicture = useCallback(
    (picture: Picture, info: Awaited<ReturnType<typeof pageInfo>>) => {
      const report = newReport(info);
      const file = newShotFile();
      report.shots = [{ file, w: picture.w, h: picture.h, marks: [] }];
      return edit({ report, files: { [file]: picture.uri }, elements: picture.elements });
    },
    [edit, newReport],
  );

  const run = useCallback(
    async (work: () => Promise<void>, failure: string) => {
      const now = state.current;
      if (now.working || now.recording || now.locked || draftRef.current) return;
      now.working = true;
      setBusy(true);
      try {
        await work();
      } catch (error: any) {
        // Saying no to the phone's own question is not a fault.
        if (error?.code !== 'cancelled') {
          console.warn('Bug report:', error);
          showToast({ type: 'error', title: 'Bug report', message: messageOf(error, failure) });
        }
      } finally {
        now.working = false;
        if (now.alive) setBusy(false);
      }
    },
    [showToast],
  );

  const picture = useCallback(
    (seconds: number) =>
      run(async () => {
        try {
          for (let left = seconds; left > 0; left -= 1) {
            setWaiting(left);
            await sleep(1000);
          }
          if (state.current.locked || !state.current.alive) return;
          setWaiting(0);
          setHidden(true);
          const info = await pageInfo();
          // Until the button is really gone from the screen.
          await sleep(150);
          const taken = await takePicture();
          setHidden(false);
          await openPicture(taken, info);
        } finally {
          setWaiting(0);
          setHidden(false);
        }
      }, 'This screen can’t be copied. Take a screenshot and choose it in Bug reports.'),
    [openPicture, run],
  );

  const choosePicture = useCallback(
    () =>
      run(async () => {
        const result = await ImagePicker.launchImageLibraryAsync({ mediaTypes: ['images'], quality: 0.95 });
        const asset = result.canceled ? null : result.assets?.[0];
        if (!asset) return;
        const info = await pageInfo();
        await openPicture(await importPicture(asset), { ...info, page: 'a picture I chose (see the picture)' });
      }, 'This picture can’t be opened.'),
    [openPicture, run],
  );

  const note = useCallback(
    () => run(async () => edit({ report: newReport(await pageInfo()), files: {}, elements: [] }), 'The note could not be opened.'),
    [edit, newReport, run],
  );

  const record = useCallback(
    () =>
      run(async () => {
        if (getScreenShareState() !== 'idle') {
          showToast({ type: 'warning', title: 'You are sharing your screen', message: 'Stop sharing first, then record.' });
          return;
        }
        videoInfo.current = await pageInfo();
        await startRecording();
        state.current.recording = true;
        setRecordingSince(Date.now());
      }, 'The video could not be started.'),
    [run, showToast],
  );

  useEffect(() => {
    const now = state.current;
    now.alive = true;
    const off = onVideo(async video => {
      now.recording = false;
      setRecordingSince(null);
      const info = videoInfo.current;
      if (!video.uri || !info) {
        showToast({ type: 'error', title: 'Bug report', message: video.error || 'The video could not be recorded.' });
        return;
      }
      // The page where it began, the errors until now.
      const report = newReport({ ...info, errors: (await pageInfo()).errors });
      report.video = { durationMs: video.durationMs || 0 };
      await edit({ report, files: { [VIDEO_FILE]: video.uri }, elements: [] });
    });
    return () => {
      now.alive = false;
      off();
      if (now.recording) stopRecording();
    };
  }, [edit, newReport, showToast]);

  const onRequest = useCallback(
    (request: BugRequest) => {
      if (request.kind === 'video') record();
      else if (request.kind === 'note') note();
      else if (request.kind === 'choose') choosePicture();
      else if (request.kind === 'edit' && !draftRef.current) setDraft({ report: request.report, files: {}, elements: [], saved: true });
    },
    [choosePicture, note, record],
  );
  const handler = useRef(onRequest);
  handler.current = onRequest;
  useEffect(() => {
    // The request this was loaded for.
    if (first) handler.current(first);
    return onBugRequest(request => handler.current(request));
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const openList = useCallback(() => {
    setDraft(null);
    navigate('Menu', { screen: 'BugReports' });
  }, []);

  return (
    <>
      {(on || recordingSince || waiting) && !hidden && !draft && !locked ? (
        <View style={styles.layer} pointerEvents="box-none">
          <BugButton
            busy={busy}
            waiting={waiting}
            recordingSince={recordingSince}
            onPicture={() => picture(0)}
            onLater={() => picture(WAIT_SECONDS)}
            onVideo={record}
            onNote={note}
            onList={openList}
          />
        </View>
      ) : null}
      {draft ? <BugReportEditor key={draft.report.id} draft={draft} hidden={locked} onClose={() => setDraft(null)} /> : null}
    </>
  );
};

const styles = StyleSheet.create({
  layer: { ...StyleSheet.absoluteFill, zIndex: 9999, elevation: 30 },
  button: { position: 'absolute' },
  round: {
    minWidth: SIZE,
    height: SIZE,
    borderRadius: SIZE / 2,
    borderWidth: 1,
    borderColor: 'rgba(255, 255, 255, 0.3)',
    backgroundColor: 'rgba(10, 70, 90, 0.9)',
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 8,
  },
  recording: { backgroundColor: '#c81e3a', paddingHorizontal: 16 },
  stop: { width: 13, height: 13, borderRadius: 3, backgroundColor: '#fff' },
  time: { color: '#fff', fontSize: 15, fontWeight: '700', fontVariant: ['tabular-nums'] },
  menu: {
    position: 'absolute',
    width: MENU_WIDTH,
    padding: 6,
    borderRadius: 16,
    borderWidth: 1,
    borderColor: 'rgba(255, 255, 255, 0.16)',
    backgroundColor: '#0c1d25',
  },
  item: { flexDirection: 'row', alignItems: 'center', gap: 12, minHeight: 46, paddingHorizontal: 12, paddingVertical: 6, borderRadius: 11 },
  pressed: { backgroundColor: 'rgba(255, 255, 255, 0.1)' },
  itemIcon: { width: 22, textAlign: 'center' },
  itemWords: { flex: 1 },
  itemText: { color: '#eef4f7', fontSize: 15, fontWeight: '600' },
  itemHint: { color: '#a9bcc5', fontSize: 12, marginTop: 1 },
});

export default BugReporter;
