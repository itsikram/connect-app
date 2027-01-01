import React, { useCallback, useEffect, useRef, useState } from 'react';
import {
  Alert,
  Image,
  ScrollView,
  StatusBar,
  StyleSheet,
  Text,
  TextInput,
  TouchableOpacity,
  useWindowDimensions,
  View,
  type GestureResponderEvent,
  type LayoutChangeEvent,
} from 'react-native';
import Slider from '@react-native-community/slider';
import * as ImagePicker from 'expo-image-picker';
import { useVideoPlayer, VideoView } from 'expo-video';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import Icon from 'react-native-vector-icons/FontAwesome5';
import { useModernToast } from '../../contexts/ModernToastContext';
import { aroundPoint, boxOf, elementAtPoint, elementInBox, inside, type ScreenElement } from '../../lib/bugReport/marks';
import { canCapture, frameAt, importPicture, type Picture } from '../../lib/bugReport/native';
import { fileUri, newShotFile, saveReport, VIDEO_FILE } from '../../lib/bugReport/reportStore';
import { clock, type Box, type BugReport, type Mark, type Shot } from '../../lib/bugReport/reportText';
import { copyReports } from '../../lib/bugReport/sendReport';
import KeyboardSafeView from '../KeyboardSafeView';
import Modal from '../SystemBarsModal';

const TAP = 0.02; // a drag shorter than this part of the picture is a tap
const VIDEO = 'video';
const MARK = '#ff2d55';

export type Draft = {
  report: BugReport;
  /** Files not in the report's folder yet: { name: uri }. */
  files: Record<string, string>;
  /** What is on the first picture. */
  elements: ScreenElement[];
  /** Opened from the list. */
  saved?: boolean;
};

type Point = { x: number; y: number };

const placeOf = (box: Box) =>
  ({ left: `${box.x * 100}%`, top: `${box.y * 100}%`, width: `${box.w * 100}%`, height: `${box.h * 100}%` }) as const;

/** The picture with its marks; drag to draw one, tap to take what is there. */
const Stage = ({
  shot,
  uri,
  elements,
  active,
  onAdd,
}: {
  shot: Shot;
  uri: string;
  elements: ScreenElement[];
  active: number | null;
  onAdd: (mark: Mark) => void;
}) => {
  const [size, setSize] = useState({ width: 0, height: 0 });
  const [drawing, setDrawing] = useState<{ from: Point; to: Point } | null>(null);
  const from = useRef<Point | null>(null);

  // As big as fits, never cut off.
  const fit = ({ nativeEvent: { layout } }: LayoutChangeEvent) => {
    const scale = Math.min(layout.width / shot.w, layout.height / shot.h);
    setSize({ width: Math.floor(shot.w * scale), height: Math.floor(shot.h * scale) });
  };
  const point = ({ nativeEvent }: GestureResponderEvent): Point => ({
    x: inside(nativeEvent.locationX / (size.width || 1)),
    y: inside(nativeEvent.locationY / (size.height || 1)),
  });
  const end = (event: GestureResponderEvent) => {
    const start = from.current;
    from.current = null;
    setDrawing(null);
    if (!start) return;
    const to = point(event);
    const box = boxOf(start, to);
    if (box.w < TAP && box.h < TAP) {
      const element = elementAtPoint(elements, to.x, to.y);
      const { x, y, w, h } = element || aroundPoint(to, shot);
      onAdd({ x, y, w, h, text: '', on: element?.name || '' });
    } else {
      onAdd({ ...box, text: '', on: elementInBox(elements, box)?.name || '' });
    }
  };

  return (
    <View style={styles.stage} onLayout={fit}>
      <View
        style={size}
        accessible
        accessibilityLabel="What was on the screen. Drag a box around what is wrong, or tap it."
        onStartShouldSetResponder={canCapture}
        onMoveShouldSetResponder={canCapture}
        onResponderTerminationRequest={() => false}
        onResponderGrant={event => {
          const start = point(event);
          from.current = start;
          setDrawing({ from: start, to: start });
        }}
        onResponderMove={event => {
          if (from.current) setDrawing({ from: from.current, to: point(event) });
        }}
        onResponderRelease={end}
        onResponderTerminate={() => {
          from.current = null;
          setDrawing(null);
        }}
      >
        {/* Nothing in here takes the touch: its place must be the picture's. */}
        <View style={StyleSheet.absoluteFill} pointerEvents="none">
          <Image source={{ uri }} style={StyleSheet.absoluteFill} resizeMode="stretch" />
          {shot.marks.map((mark, index) => (
            <View key={index} style={[styles.mark, placeOf(mark), active === index && styles.markActive]}>
              <View style={[styles.markNumber, mark.x < 0.04 && styles.numberIn, mark.y < 0.03 && styles.numberDown]}>
                <Text style={styles.markNumberText}>{index + 1}</Text>
              </View>
            </View>
          ))}
          {drawing ? <View style={[styles.mark, styles.markDrawing, placeOf(boxOf(drawing.from, drawing.to))]} /> : null}
        </View>
      </View>
    </View>
  );
};

const VideoStage = ({ uri, durationMs, busy, onMark }: { uri: string; durationMs: number; busy: boolean; onMark: (ms: number) => void }) => {
  const player = useVideoPlayer({ uri }, created => {
    created.muted = true;
  });
  const [now, setNow] = useState(0);
  const [playing, setPlaying] = useState(false);
  const length = Math.max(0.1, durationMs / 1000);

  useEffect(() => {
    const timer = setInterval(() => {
      setPlaying(player.playing);
      if (player.playing) setNow(player.currentTime);
    }, 200);
    return () => clearInterval(timer);
  }, [player]);

  const seek = (value: number) => {
    player.pause();
    player.currentTime = value;
    setNow(value);
  };
  const toggle = () => {
    if (player.playing) {
      player.pause();
      setNow(player.currentTime);
    } else {
      if (now >= length - 0.2) player.currentTime = 0;
      player.play();
    }
    setPlaying(!playing);
  };
  return (
    <View style={styles.video}>
      <VideoView player={player} nativeControls={false} contentFit="contain" style={styles.videoView} accessibilityLabel="The video" />
      <View style={styles.videoBar}>
        <TouchableOpacity style={styles.round} onPress={toggle} accessibilityRole="button" accessibilityLabel={playing ? 'Pause' : 'Play'}>
          <Icon name={playing ? 'pause' : 'play'} size={18} color="#dbe7ec" />
        </TouchableOpacity>
        <Slider
          style={styles.slider}
          minimumValue={0}
          maximumValue={length}
          value={Math.min(now, length)}
          onValueChange={seek}
          minimumTrackTintColor="#06acce"
          maximumTrackTintColor="rgba(255, 255, 255, 0.35)"
          thumbTintColor="#06acce"
          accessibilityLabel="Moment in the video"
        />
        <Text style={styles.videoTime}>{`${clock(now * 1000)} / ${clock(durationMs)}`}</Text>
      </View>
      <TouchableOpacity
        style={[styles.primary, styles.markMoment, busy && styles.off]}
        disabled={busy}
        onPress={() => {
          const at = player.playing ? player.currentTime : now;
          player.pause();
          setNow(at);
          onMark(Math.round(at * 1000));
        }}
        accessibilityRole="button"
      >
        <Text style={styles.primaryText}>Mark this moment</Text>
      </TouchableOpacity>
    </View>
  );
};

type Props = { draft: Draft; hidden: boolean; onClose: () => void };

const BugReportEditor = ({ draft, hidden, onClose }: Props) => {
  const insets = useSafeAreaInsets();
  const narrow = useWindowDimensions().width < 360;
  const { showToast } = useModernToast();
  const [report, setReport] = useState(draft.report);
  const [view, setView] = useState<number | typeof VIDEO>(draft.report.video ? VIDEO : 0);
  const [active, setActive] = useState<number | null>(null);
  const [working, setWorking] = useState<'' | 'mark' | 'save' | 'copy'>('');
  const [problem, setProblem] = useState('');
  const files = useRef({ ...draft.files });
  const stored = useRef(Boolean(draft.saved));
  const edited = useRef(false);
  const fields = useRef<Record<number, { focus(): void } | null>>({});
  const panel = useRef<React.ComponentRef<typeof ScrollView>>(null);

  const shot = view === VIDEO ? null : report.shots[view];
  // Only words so far: no picture and no video.
  const noteOnly = !report.video && !report.shots.length;
  const canMark = canCapture();
  const uriOf = (name: string) => files.current[name] || fileUri(report, name);

  const change = useCallback((next: (now: BugReport) => BugReport) => {
    edited.current = true;
    setProblem('');
    setReport(now => ({ ...next(now), copiedAt: null }));
  }, []);
  // A changed picture has to be uploaded again.
  const changeMarks = (next: (marks: Mark[]) => Mark[]) =>
    change(now => ({
      ...now,
      shots: now.shots.map((entry, at) => (at === view ? { ...entry, marks: next(entry.marks), link: undefined } : entry)),
    }));

  const addMark = (mark: Mark) => {
    setActive(shot?.marks.length ?? 0);
    changeMarks(marks => [...marks, mark]);
  };
  // Drawing a mark goes straight on to its words.
  useEffect(() => {
    if (active != null) fields.current[active]?.focus();
  }, [active, view]);

  const addPicture = async (get: () => Promise<(Picture & { timeMs?: number }) | null>, failure: string) => {
    if (working) return;
    setWorking('mark');
    try {
      const picture = await get();
      if (!picture) return;
      const file = newShotFile();
      files.current[file] = picture.uri;
      const entry: Shot = { file, w: picture.w, h: picture.h, marks: [], timeMs: picture.timeMs };
      const next = report.shots.length;
      change(now => ({ ...now, shots: [...now.shots, entry] }));
      setActive(null);
      setView(next);
    } catch (error) {
      console.warn('Bug report picture:', error);
      setProblem(failure);
    } finally {
      setWorking('');
    }
  };
  const markMoment = (timeMs: number) =>
    addPicture(async () => ({ ...(await frameAt(uriOf(VIDEO_FILE), timeMs)), timeMs }), 'This moment can’t be copied. Try another one.');
  const choosePicture = () =>
    addPicture(async () => {
      const result = await ImagePicker.launchImageLibraryAsync({ mediaTypes: ['images'], quality: 0.95 });
      const asset = result.canceled ? null : result.assets?.[0];
      return asset ? importPicture(asset) : null;
    }, 'This picture can’t be opened.');
  const removeShot = () => {
    const at = view;
    change(now => ({ ...now, shots: now.shots.filter((_, index) => index !== at) }));
    setActive(null);
    setView(report.video ? VIDEO : 0);
  };

  const store = () => {
    saveReport(report, files.current);
    files.current = {};
    stored.current = true;
    edited.current = false;
  };
  const save = () => {
    try {
      store();
      showToast({ type: 'success', title: 'Saved in Bug reports', message: 'Copy the message when you are ready.' });
      onClose();
    } catch (error: any) {
      setProblem(error?.message || 'The report could not be saved.');
    }
  };
  const copy = async () => {
    setWorking('copy');
    setProblem('');
    try {
      store();
      const { failed } = await copyReports([report]);
      showToast(
        failed
          ? { type: 'warning', title: 'Copied, but a link is missing', message: 'The upload failed. Copy it again in Bug reports when the internet is back.' }
          : { type: 'success', title: 'Copied', message: 'Paste it where the bug gets fixed.' },
      );
      onClose();
    } catch (error: any) {
      setProblem(error?.message || 'The message could not be copied.');
      setWorking('');
    }
  };
  const close = () => {
    if (working) return;
    const worth = report.note.trim() || report.video || report.shots.some(entry => entry.marks.length);
    if (!worth || (stored.current && !edited.current)) {
      onClose();
      return;
    }
    Alert.alert(stored.current ? 'Leave without saving?' : 'Discard this report?', stored.current ? 'Your changes are lost.' : 'It is not saved yet.', [
      { text: 'Keep writing', style: 'cancel' },
      { text: stored.current ? 'Leave' : 'Discard', style: 'destructive', onPress: onClose },
    ]);
  };

  const tab = (key: string, label: string, selected: boolean, onPress: () => void) => (
    <TouchableOpacity
      key={key}
      style={[styles.tab, selected && styles.tabOn]}
      onPress={onPress}
      accessibilityRole="tab"
      accessibilityState={{ selected }}
    >
      <Text style={[styles.tabText, selected && styles.tabTextOn]}>{label}</Text>
    </TouchableOpacity>
  );

  return (
    <Modal visible={!hidden} animationType="slide" onRequestClose={close}>
      <StatusBar barStyle="light-content" />
      <KeyboardSafeView force style={[styles.editor, { paddingTop: insets.top, paddingBottom: insets.bottom }]}>
        <View style={styles.top}>
          <TouchableOpacity style={styles.plain} onPress={close} disabled={!!working} accessibilityRole="button">
            <Text style={styles.plainText}>{draft.saved ? 'Close' : 'Discard'}</Text>
          </TouchableOpacity>
          <View style={styles.spacer} />
          <TouchableOpacity style={styles.plain} onPress={save} disabled={!!working} accessibilityRole="button" accessibilityLabel="Save for later">
            <Text style={styles.plainText}>{narrow ? 'Save' : 'Save for later'}</Text>
          </TouchableOpacity>
          <TouchableOpacity
            style={[styles.primary, !!working && styles.off]}
            onPress={copy}
            disabled={!!working}
            accessibilityRole="button"
            accessibilityState={{ busy: working === 'copy' }}
          >
            <Text style={styles.primaryText}>{working === 'copy' ? 'Uploading…' : 'Copy message'}</Text>
          </TouchableOpacity>
        </View>
        {problem ? (
          <Text style={styles.problem} accessibilityRole="alert">
            {problem}
          </Text>
        ) : null}

        {report.video || report.shots.length > 1 ? (
          <ScrollView horizontal style={styles.tabs} contentContainerStyle={styles.tabsIn} showsHorizontalScrollIndicator={false} keyboardShouldPersistTaps="handled">
            {report.video ? tab(VIDEO, 'Video', view === VIDEO, () => setView(VIDEO)) : null}
            {report.shots.map((entry, index) =>
              tab(entry.file, entry.timeMs != null ? clock(entry.timeMs) : `Picture ${index + 1}`, view === index, () => {
                setActive(null);
                setView(index);
              }),
            )}
          </ScrollView>
        ) : null}

        {view === VIDEO && report.video ? (
          <VideoStage uri={uriOf(VIDEO_FILE)} durationMs={report.video.durationMs} busy={!!working} onMark={markMoment} />
        ) : shot ? (
          <Stage
            key={shot.file}
            shot={shot}
            uri={uriOf(shot.file)}
            elements={shot.file === draft.report.shots[0]?.file ? draft.elements : []}
            active={active}
            onAdd={addMark}
          />
        ) : null}

        <ScrollView
          ref={panel}
          style={[styles.panel, noteOnly && styles.panelNote]}
          contentContainerStyle={styles.panelIn}
          keyboardShouldPersistTaps="handled"
          onContentSizeChange={() => active != null && active === (shot?.marks.length ?? 0) - 1 && panel.current?.scrollTo({ y: active * 70 })}
        >
          {shot ? (
            <>
              <Text style={styles.hint}>
                {!canMark
                  ? 'Describe what is wrong on the picture. Marks need the installed app.'
                  : shot.marks.length
                    ? 'Draw another mark, or tap a part of the picture.'
                    : 'Drag a box around what is wrong, or tap it. Then type.'}
              </Text>
              {shot.marks.map((mark, index) => (
                <View key={index} style={styles.row}>
                  <View style={styles.number}>
                    <Text style={styles.markNumberText}>{index + 1}</Text>
                  </View>
                  <TextInput
                    ref={node => {
                      fields.current[index] = node;
                    }}
                    style={[styles.input, styles.rowInput]}
                    multiline
                    value={mark.text}
                    placeholder="What should be different?"
                    placeholderTextColor="#8fa3ad"
                    accessibilityLabel={`Text of mark ${index + 1}`}
                    onFocus={() => setActive(index)}
                    onChangeText={text => changeMarks(marks => marks.map((entry, at) => (at === index ? { ...entry, text } : entry)))}
                  />
                  <TouchableOpacity
                    style={styles.round}
                    onPress={() => {
                      setActive(null);
                      changeMarks(marks => marks.filter((_, at) => at !== index));
                    }}
                    accessibilityRole="button"
                    accessibilityLabel={`Remove mark ${index + 1}`}
                  >
                    <Icon name="trash" size={16} color="#dbe7ec" />
                  </TouchableOpacity>
                </View>
              ))}
            </>
          ) : noteOnly ? null : (
            <Text style={styles.hint}>
              Stop where it goes wrong and press “Mark this moment”. Claude can look at pictures but not at a video, so mark at least one
              moment.
            </Text>
          )}
          <TextInput
            style={[styles.input, noteOnly && styles.noteInput]}
            multiline
            autoFocus={noteOnly}
            value={report.note}
            placeholder={noteOnly ? 'What is wrong, and what should happen instead?' : 'About the whole page (optional)'}
            placeholderTextColor="#8fa3ad"
            accessibilityLabel={noteOnly ? 'The note' : 'About the whole page'}
            onFocus={() => setActive(null)}
            onChangeText={note => change(now => ({ ...now, note }))}
          />
          <View style={styles.more}>
            <TouchableOpacity style={styles.plain} onPress={choosePicture} disabled={!!working} accessibilityRole="button">
              <Icon name="image" size={15} color="#dbe7ec" />
              <Text style={styles.plainText}>Add a picture</Text>
            </TouchableOpacity>
            {shot ? (
              <TouchableOpacity style={styles.plain} onPress={removeShot} disabled={!!working} accessibilityRole="button">
                <Text style={styles.danger}>{shot.timeMs != null ? 'Remove this moment' : 'Remove this picture'}</Text>
              </TouchableOpacity>
            ) : null}
          </View>
          {noteOnly ? null : (
            <Text style={styles.hint}>
              {`“Copy message” uploads ${report.video ? 'the video and pictures' : 'the picture'}. Anyone who has the link in the message can open it.`}
            </Text>
          )}
        </ScrollView>
      </KeyboardSafeView>
    </Modal>
  );
};

const styles = StyleSheet.create({
  editor: { backgroundColor: '#0c1317' },
  top: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4,
    paddingHorizontal: 8,
    paddingVertical: 7,
    borderBottomWidth: StyleSheet.hairlineWidth,
    borderBottomColor: 'rgba(255, 255, 255, 0.2)',
  },
  spacer: { flex: 1 },
  plain: { flexDirection: 'row', alignItems: 'center', gap: 8, minHeight: 44, paddingHorizontal: 10 },
  plainText: { color: '#dbe7ec', fontSize: 15, fontWeight: '600' },
  danger: { color: '#ff8b9c', fontSize: 15, fontWeight: '600' },
  primary: { minHeight: 44, paddingHorizontal: 16, borderRadius: 22, backgroundColor: '#057a97', alignItems: 'center', justifyContent: 'center' },
  primaryText: { color: '#fff', fontSize: 15, fontWeight: '700' },
  off: { opacity: 0.55 },
  problem: { paddingHorizontal: 14, paddingVertical: 8, backgroundColor: '#4a1420', color: '#ffd5dc', fontSize: 14 },
  tabs: { flexGrow: 0 },
  tabsIn: { gap: 6, paddingHorizontal: 10, paddingTop: 8 },
  tab: { minHeight: 38, justifyContent: 'center', paddingHorizontal: 14, borderRadius: 19, borderWidth: 1, borderColor: 'rgba(255, 255, 255, 0.2)' },
  tabOn: { borderColor: '#057a97', backgroundColor: '#057a97' },
  tabText: { color: '#dbe7ec', fontSize: 13, fontWeight: '600' },
  tabTextOn: { color: '#fff' },
  stage: { flex: 1, minHeight: 90, margin: 10, alignItems: 'center', justifyContent: 'center' },
  mark: { position: 'absolute', borderWidth: 3, borderColor: MARK, borderRadius: 4 },
  markActive: { backgroundColor: 'rgba(255, 45, 85, 0.14)' },
  markDrawing: { borderStyle: 'dashed' },
  markNumber: {
    position: 'absolute',
    left: -14,
    top: -14,
    width: 24,
    height: 24,
    borderRadius: 12,
    borderWidth: 2,
    borderColor: '#fff',
    backgroundColor: MARK,
    alignItems: 'center',
    justifyContent: 'center',
  },
  numberIn: { left: 0 },
  numberDown: { top: 0 },
  markNumberText: { color: '#fff', fontSize: 12, fontWeight: '700' },
  video: { flex: 1, minHeight: 150 },
  videoView: { flex: 1, backgroundColor: '#000' },
  videoBar: { flexDirection: 'row', alignItems: 'center', paddingHorizontal: 8 },
  slider: { flex: 1, height: 40 },
  videoTime: { color: '#dbe7ec', fontSize: 13, paddingHorizontal: 8, fontVariant: ['tabular-nums'] },
  markMoment: { alignSelf: 'center', marginBottom: 10 },
  round: { width: 44, height: 44, alignItems: 'center', justifyContent: 'center' },
  panel: { flexGrow: 0, maxHeight: '46%', borderTopWidth: StyleSheet.hairlineWidth, borderTopColor: 'rgba(255, 255, 255, 0.2)', backgroundColor: '#111b21' },
  panelNote: { flexGrow: 1, maxHeight: '100%' },
  panelIn: { gap: 8, padding: 12 },
  hint: { color: '#b4c4cc', fontSize: 13, lineHeight: 18 },
  row: { flexDirection: 'row', alignItems: 'flex-start', gap: 8 },
  number: { width: 24, height: 24, marginTop: 11, borderRadius: 12, backgroundColor: MARK, alignItems: 'center', justifyContent: 'center' },
  input: {
    minHeight: 46,
    maxHeight: 130,
    paddingHorizontal: 12,
    paddingVertical: 11,
    borderWidth: 1,
    borderColor: 'rgba(255, 255, 255, 0.2)',
    borderRadius: 10,
    backgroundColor: '#0c1317',
    color: '#eef4f7',
    fontSize: 16,
    textAlignVertical: 'top',
  },
  rowInput: { flex: 1 },
  noteInput: { minHeight: 180, maxHeight: 360 },
  more: { flexDirection: 'row', flexWrap: 'wrap' },
});

export default BugReportEditor;
