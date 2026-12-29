import React, { memo, useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  ActivityIndicator,
  AppState,
  FlatList,
  Image,
  Linking,
  Platform,
  Pressable,
  StyleSheet,
  Text,
  TextInput,
  View,
} from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import Icon from 'react-native-vector-icons/MaterialIcons';
import KeyboardSafeView from './KeyboardSafeView';
import Modal from './SystemBarsModal';
import { useWatchTokens } from '../theme/watchTokens';
import {
  chooseMoreVideos,
  listPhoneVideos,
  PhoneVideo,
  toPickedVideos,
  VideoAccess,
  videoAccess,
  watchPhoneVideos,
} from '../lib/phoneVideos';
import {
  lengthOf,
  MAX_VIDEOS_AT_ONCE,
  PickedVideo,
  pickWithPhonePicker,
  titleFromFileName,
} from '../lib/playerVideoFiles';

type Props = {
  visible: boolean;
  onClose: () => void;
  /** The chosen videos, in the order they were tapped. */
  onAdd: (videos: PickedVideo[]) => void;
  /** Ids (PickedVideo) of videos that are in the list already. */
  addedIds: ReadonlySet<string>;
};

const ROW_HEIGHT = 74;

const countOf = (count: number) => `${count} video${count === 1 ? '' : 's'}`;

type RowProps = {
  video: PhoneVideo;
  /** Its place among the chosen ones, from 1; 0 when it is not chosen. */
  place: number;
  added: boolean;
  onPress: (id: string) => void;
  t: ReturnType<typeof useWatchTokens>;
};

const VideoRow = memo(({ video, place, added, onPress, t }: RowProps) => (
  <Pressable
    style={({ pressed }) => [
      styles.row,
      place > 0 && { backgroundColor: t.primarySoft },
      pressed && !place && { backgroundColor: t.overlay },
      added && styles.added,
    ]}
    // Dimmed as one picture: Android else dims each part, and what is under the
    // thumbnail shows through it.
    needsOffscreenAlphaCompositing={added}
    onPress={() => onPress(video.id)}
    disabled={added}
    accessibilityRole="checkbox"
    accessibilityLabel={titleFromFileName(video.name)}
    accessibilityState={{ checked: added || place > 0, disabled: added }}
  >
    <View style={[styles.thumb, { backgroundColor: t.chipBg }]}>
      <Icon name="movie" size={20} color={t.muted} />
      <Image source={{ uri: video.id }} style={StyleSheet.absoluteFill} resizeMode="cover" />
      {video.seconds > 0 ? (
        <View style={styles.length}>
          <Text style={styles.lengthText}>{lengthOf(video.seconds)}</Text>
        </View>
      ) : null}
    </View>
    <View style={styles.rowInfo}>
      <Text style={[styles.rowTitle, { color: t.text }]} numberOfLines={2}>
        {titleFromFileName(video.name)}
      </Text>
      {added ? <Text style={[styles.rowMeta, { color: t.muted }]}>In Up next</Text> : null}
    </View>
    {added ? (
      <Icon name="check" size={22} color={t.muted} />
    ) : (
      <View
        style={[
          styles.tick,
          { borderColor: t.muted },
          place > 0 && { borderColor: t.primary, backgroundColor: t.primary },
        ]}
      >
        {place > 0 ? <Text style={[styles.tickText, { color: t.ctaText }]}>{place}</Text> : null}
      </View>
    )}
  </Pressable>
));

type Stage = 'loading' | 'list' | 'access' | 'failed';

function PickerPage({ onClose, onAdd, addedIds }: Omit<Props, 'visible'>) {
  const t = useWatchTokens();
  const insets = useSafeAreaInsets();
  const [stage, setStage] = useState<Stage>('loading');
  const [access, setAccess] = useState<VideoAccess>('all');
  const [videos, setVideos] = useState<PhoneVideo[]>([]);
  const [query, setQuery] = useState('');
  const [chosen, setChosen] = useState<string[]>([]);
  const [busy, setBusy] = useState(false);
  const [note, setNote] = useState('');
  // Goes up with every new listing, and when the page closes: older ones stop.
  const roundRef = useRef(0);
  const stageRef = useRef(stage);
  stageRef.current = stage;

  const load = useCallback(async (ask: boolean) => {
    roundRef.current += 1;
    const round = roundRef.current;
    const isLatest = () => round === roundRef.current;
    try {
      const allowed = await videoAccess(ask);
      if (!isLatest()) return;
      setAccess(allowed);
      if (allowed === 'no' || allowed === 'never') {
        setStage('access');
        return;
      }
      let all: PhoneVideo[] = [];
      // A list that is there already is replaced in one go.
      const isFirst = stageRef.current !== 'list';
      await listPhoneVideos((found) => {
        if (!isLatest()) return false;
        all = found;
        if (isFirst) {
          setVideos(found);
          setStage('list');
        }
        return true;
      });
      if (!isLatest()) return;
      setVideos(all);
      // What is gone from the phone is no longer chosen.
      const here = new Set(all.map((video) => video.id));
      setChosen((previous) =>
        previous.every((id) => here.has(id)) ? previous : previous.filter((id) => here.has(id)),
      );
    } catch (error) {
      console.warn('Could not list the videos of this phone', error);
      // What was found so far can still be added.
      if (isLatest()) setStage((now) => (now === 'list' ? now : 'failed'));
    }
  }, []);

  useEffect(() => {
    load(true);
    // Back from the phone's settings, where access may have been given.
    const subscription = AppState.addEventListener('change', (state) => {
      if (state === 'active' && stageRef.current === 'access') load(false);
    });
    return () => {
      roundRef.current += 1;
      subscription.remove();
    };
  }, [load]);

  // An iPhone does not say when the person has finished choosing more videos.
  useEffect(() => {
    if (Platform.OS !== 'ios' || access !== 'some') return undefined;
    let closed = false;
    let stop: (() => void) | null = null;
    watchPhoneVideos(() => load(false))
      .then((remove) => {
        if (closed) remove();
        else stop = remove;
      })
      .catch(() => {});
    return () => {
      closed = true;
      stop?.();
    };
  }, [access, load]);

  const shown = useMemo(() => {
    const words = query.trim().toLowerCase();
    return words ? videos.filter((video) => video.name.toLowerCase().includes(words)) : videos;
  }, [videos, query]);
  const places = useMemo(() => new Map(chosen.map((id, index) => [id, index + 1])), [chosen]);
  const isAdded = useCallback((id: string) => addedIds.has(`phone-${id}`), [addedIds]);
  const canChooseMore = shown.some((video) => !places.has(video.id) && !isAdded(video.id));

  const chosenRef = useRef(chosen);
  chosenRef.current = chosen;
  const fullNote = `You can add ${MAX_VIDEOS_AT_ONCE} videos at a time.`;
  const toggle = useCallback(
    (id: string) => {
      const before = chosenRef.current;
      if (before.includes(id)) {
        setNote('');
        setChosen(before.filter((other) => other !== id));
      } else if (before.length >= MAX_VIDEOS_AT_ONCE) {
        setNote(fullNote);
      } else {
        setNote('');
        setChosen([...before, id]);
      }
    },
    [fullNote],
  );

  /** Everything that is shown (a search shows less), after what was chosen. */
  const chooseAll = () => {
    const more = shown
      .map((video) => video.id)
      .filter((id) => !places.has(id) && !isAdded(id));
    const next = [...chosen, ...more];
    setNote(next.length > MAX_VIDEOS_AT_ONCE ? fullNote : '');
    setChosen(next.slice(0, MAX_VIDEOS_AT_ONCE));
  };

  const add = async () => {
    if (busy || !chosen.length) return;
    setBusy(true);
    try {
      const byId = new Map(videos.map((video) => [video.id, video]));
      const wanted = chosen
        .map((id) => byId.get(id))
        .filter((video): video is PhoneVideo => !!video);
      const picked = await toPickedVideos(wanted);
      if (picked.length) {
        onAdd(picked);
        onClose();
        return;
      }
      setNote('These videos are no longer on this phone.');
      load(false);
    } catch (error) {
      console.warn('Could not add the chosen videos', error);
      setNote('Could not add the videos. Please try again.');
    }
    setBusy(false);
  };

  const usePhonePicker = async () => {
    if (busy) return;
    setBusy(true);
    setNote('');
    try {
      const picked = await pickWithPhonePicker();
      if (picked) {
        onAdd(picked);
        onClose();
        return;
      }
    } catch (error) {
      console.warn('Video pick failed', error);
      setNote('Could not add the videos. Is there enough free space on this phone?');
    }
    setBusy(false);
  };

  const chooseMore = async () => {
    try {
      await chooseMoreVideos();
      load(false);
    } catch (error) {
      console.warn('Could not open the choice of videos', error);
    }
  };

  const renderItem = useCallback(
    ({ item }: { item: PhoneVideo }) => (
      <VideoRow
        video={item}
        place={places.get(item.id) || 0}
        added={isAdded(item.id)}
        onPress={toggle}
        t={t}
      />
    ),
    [places, isAdded, toggle, t],
  );

  const renderHelp = () => (
    <View style={styles.center}>
      <View style={[styles.helpIcon, { backgroundColor: t.primarySoft }]}>
        <Icon name="video-library" size={28} color={t.primary} />
      </View>
      <Text style={[styles.helpTitle, { color: t.text }]}>
        {stage === 'access' ? 'Connect cannot see your videos' : 'Could not list your videos'}
      </Text>
      <Text style={[styles.helpText, { color: t.muted }]}>
        {stage === 'access'
          ? 'Allow access to see all videos here and play them without copying. Or choose them in your phone’s own picker.'
          : 'Try again, or choose them in your phone’s own picker.'}
      </Text>
      <Pressable
        style={[styles.button, { backgroundColor: t.primary }]}
        onPress={() => (access === 'never' && stage === 'access' ? Linking.openSettings() : load(true))}
        accessibilityRole="button"
      >
        <Text style={[styles.buttonText, { color: t.ctaText }]}>
          {stage === 'failed' ? 'Try again' : access === 'never' ? 'Open settings' : 'Allow access'}
        </Text>
      </Pressable>
      <Pressable
        style={[styles.button, { backgroundColor: t.chipBg }]}
        onPress={usePhonePicker}
        disabled={busy}
        accessibilityRole="button"
      >
        {busy ? (
          <ActivityIndicator color={t.text} />
        ) : (
          <Text style={[styles.buttonText, { color: t.text }]}>Use the phone’s picker</Text>
        )}
      </Pressable>
      {note ? <Text style={[styles.note, { color: t.error }]}>{note}</Text> : null}
    </View>
  );

  return (
    <KeyboardSafeView force style={{ backgroundColor: t.pageBg, paddingTop: insets.top }}>
      <View style={styles.header}>
        <Pressable
          style={[styles.headerBtn, { backgroundColor: t.chipBg }]}
          onPress={onClose}
          accessibilityRole="button"
          accessibilityLabel="Close"
          hitSlop={6}
        >
          <Icon name="close" size={20} color={t.text} />
        </Pressable>
        <View style={styles.headerText}>
          <Text
            style={[styles.title, { color: t.text }]}
            numberOfLines={1}
            adjustsFontSizeToFit
            minimumFontScale={0.75}
          >
            Videos on this phone
          </Text>
          <Text style={[styles.subtitle, { color: t.muted }]} numberOfLines={1}>
            {chosen.length
              ? `${chosen.length} chosen`
              : stage === 'list' && videos.length
                ? 'Tap in the order to play'
                : ' '}
          </Text>
        </View>
        {stage === 'list' && (chosen.length > 0 || canChooseMore) ? (
          <Pressable
            style={[styles.headerAction, { borderColor: t.border }]}
            onPress={() => {
              if (chosen.length) {
                setChosen([]);
                setNote('');
              } else chooseAll();
            }}
            accessibilityRole="button"
          >
            <Text style={[styles.headerActionText, { color: t.text }]}>
              {chosen.length ? 'Clear' : 'Select all'}
            </Text>
          </Pressable>
        ) : null}
      </View>

      {stage === 'loading' ? (
        <View style={styles.center}>
          <ActivityIndicator color={t.primary} />
        </View>
      ) : stage === 'list' ? (
        <>
          <View style={[styles.search, { backgroundColor: t.inputBg }]}>
            <Icon name="search" size={18} color={t.muted} />
            <TextInput
              style={[styles.searchInput, { color: t.text }]}
              placeholder="Search by name"
              placeholderTextColor={t.placeholder}
              value={query}
              onChangeText={setQuery}
              autoCorrect={false}
              returnKeyType="search"
              accessibilityLabel="Search videos on this phone"
            />
            {query ? (
              <Pressable onPress={() => setQuery('')} hitSlop={10} accessibilityLabel="Clear search">
                <Icon name="close" size={18} color={t.muted} />
              </Pressable>
            ) : null}
          </View>
          {access === 'some' ? (
            <Pressable
              style={[styles.some, { backgroundColor: t.primarySoft }]}
              onPress={chooseMore}
              accessibilityRole="button"
            >
              <Text style={[styles.someText, { color: t.text }]}>
                You let Connect see some videos only.
              </Text>
              <Text style={[styles.someAction, { color: t.primary }]}>Choose more</Text>
            </Pressable>
          ) : null}
          <FlatList
            data={shown}
            renderItem={renderItem}
            keyExtractor={(video) => video.id}
            getItemLayout={(_data, index) => ({
              length: ROW_HEIGHT,
              offset: ROW_HEIGHT * index,
              index,
            })}
            initialNumToRender={12}
            maxToRenderPerBatch={12}
            windowSize={7}
            keyboardShouldPersistTaps="handled"
            keyboardDismissMode="on-drag"
            ListEmptyComponent={
              <Text style={[styles.empty, { color: t.muted }]}>
                {query.trim() ? 'No video has that name.' : 'There are no videos on this phone.'}
              </Text>
            }
          />
          <View
            style={[
              styles.footer,
              { borderTopColor: t.border, paddingBottom: Math.max(12, insets.bottom) },
            ]}
          >
            {note ? <Text style={[styles.note, { color: t.error }]}>{note}</Text> : null}
            <Pressable
              style={[
                styles.addBtn,
                { backgroundColor: t.primary },
                (!chosen.length || busy) && styles.off,
              ]}
              onPress={add}
              disabled={!chosen.length || busy}
              accessibilityRole="button"
              accessibilityState={{ disabled: !chosen.length || busy }}
            >
              {busy ? (
                <ActivityIndicator color={t.ctaText} />
              ) : (
                <Text style={[styles.buttonText, { color: t.ctaText }]}>
                  {chosen.length ? `Add ${countOf(chosen.length)}` : 'Add videos'}
                </Text>
              )}
            </Pressable>
          </View>
        </>
      ) : (
        renderHelp()
      )}
    </KeyboardSafeView>
  );
}

/** All videos on the phone, to choose any number of them for the media player. */
export default function PhoneVideoPicker({ visible, onClose, ...page }: Props) {
  return (
    <Modal visible={visible} animationType="slide" onRequestClose={onClose} onAppLink={onClose}>
      {visible ? <PickerPage onClose={onClose} {...page} /> : null}
    </Modal>
  );
}

const styles = StyleSheet.create({
  header: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 12,
    paddingHorizontal: 16,
    paddingVertical: 12,
  },
  headerBtn: { width: 38, height: 38, borderRadius: 19, alignItems: 'center', justifyContent: 'center' },
  headerText: { flex: 1, minWidth: 0 },
  title: { fontSize: 18, fontWeight: '700' },
  subtitle: { fontSize: 12, marginTop: 2 },
  headerAction: { borderWidth: 1, borderRadius: 999, paddingHorizontal: 14, paddingVertical: 8 },
  headerActionText: { fontSize: 13, fontWeight: '700' },
  search: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    marginHorizontal: 16,
    marginBottom: 8,
    paddingHorizontal: 12,
    borderRadius: 12,
  },
  searchInput: { flex: 1, fontSize: 15, paddingVertical: 10 },
  some: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
    marginHorizontal: 16,
    marginBottom: 8,
    paddingHorizontal: 12,
    paddingVertical: 10,
    borderRadius: 12,
  },
  someText: { flex: 1, fontSize: 13 },
  someAction: { fontSize: 13, fontWeight: '700' },
  row: {
    height: ROW_HEIGHT,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 12,
    paddingHorizontal: 16,
  },
  added: { opacity: 0.55 },
  thumb: {
    width: 100,
    height: 58,
    borderRadius: 10,
    overflow: 'hidden',
    alignItems: 'center',
    justifyContent: 'center',
  },
  length: {
    position: 'absolute',
    right: 4,
    bottom: 4,
    borderRadius: 5,
    paddingHorizontal: 5,
    paddingVertical: 1,
    backgroundColor: 'rgba(0,0,0,0.7)',
  },
  lengthText: { color: '#fff', fontSize: 11, fontWeight: '600' },
  rowInfo: { flex: 1, minWidth: 0 },
  rowTitle: { fontSize: 14, fontWeight: '600', lineHeight: 19 },
  rowMeta: { fontSize: 12, marginTop: 2 },
  tick: {
    minWidth: 26,
    height: 26,
    borderRadius: 13,
    borderWidth: 2,
    paddingHorizontal: 4,
    alignItems: 'center',
    justifyContent: 'center',
  },
  tickText: { fontSize: 12, fontWeight: '800' },
  empty: { textAlign: 'center', fontSize: 14, padding: 40 },
  footer: { borderTopWidth: StyleSheet.hairlineWidth, paddingHorizontal: 16, paddingTop: 12, gap: 8 },
  addBtn: { minHeight: 50, borderRadius: 14, alignItems: 'center', justifyContent: 'center' },
  off: { opacity: 0.45 },
  note: { fontSize: 13, textAlign: 'center' },
  center: { flex: 1, alignItems: 'center', justifyContent: 'center', padding: 28, gap: 12 },
  helpIcon: { width: 64, height: 64, borderRadius: 32, alignItems: 'center', justifyContent: 'center' },
  helpTitle: { fontSize: 18, fontWeight: '700', textAlign: 'center' },
  helpText: { fontSize: 14, lineHeight: 20, textAlign: 'center', marginBottom: 6 },
  button: {
    alignSelf: 'stretch',
    minHeight: 48,
    borderRadius: 14,
    paddingHorizontal: 18,
    alignItems: 'center',
    justifyContent: 'center',
  },
  buttonText: { fontSize: 15, fontWeight: '700' },
});
