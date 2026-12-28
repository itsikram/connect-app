import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  ActivityIndicator,
  Alert,
  FlatList,
  Image,
  Keyboard,
  Linking,
  PanResponder,
  Pressable,
  ScrollView,
  StyleSheet,
  Text,
  TextInput,
  View,
  useWindowDimensions,
} from 'react-native';
import { useNavigation, useRoute } from '@react-navigation/native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import Icon from 'react-native-vector-icons/MaterialIcons';
import { useSelector } from 'react-redux';
import {
  MINIMIZED_CALL_BAR_HEIGHT,
  MINIMIZED_CALL_BAR_TOP_GAP,
} from '../components/MinimizedCallBar';
import ScreenHeader from '../components/ScreenHeader';
import { SKELETON_HIDDEN, SkeletonBlock, SkeletonCircle, SkeletonText } from '../components/skeleton/Skeleton';
import { useCallMinimize } from '../contexts/CallMinimizeContext';
import { useTheme } from '../contexts/ThemeContext';
import useChatPhoto from '../hooks/useChatPhoto';
import useListPlayer from '../hooks/useListPlayer';
import useSharedMedia from '../hooks/useSharedMedia';
import { sizedImage } from '../lib/imageUrl';
import { openInApp } from '../lib/linkText';
import { loadDriveChatFile, shareDriveChatFile } from '../lib/privateChatFiles';
import {
  countByKind,
  fileTypeLabel,
  groupByMonth,
  isPlayable,
  linkPath,
  searchSharedMedia,
  shortDate,
  type SharedFileType,
  type SharedItem,
  type SharedKind,
} from '../lib/sharedMedia';
import { withAlpha } from '../theme/glass';

const TABS: { id: SharedKind; label: string; one: string; many: string; icon: string }[] = [
  { id: 'images', label: 'Photos', one: 'photo', many: 'photos', icon: 'image' },
  { id: 'files', label: 'Files', one: 'file', many: 'files', icon: 'description' },
  { id: 'links', label: 'Links', one: 'link', many: 'links', icon: 'link' },
];
// The server sends this many of the newest attachments, and as many messages with links
const SERVER_LIMIT = 200;
const GAP = 3;
const SWIPE_DISTANCE = 60;
// The phone's own back gesture starts this close to the screen's edge
const EDGE = 32;
// Very large text settings still fit in the tabs and the header
const MAX_FONT_SCALE = 1.3;

const FILE_ICONS: Record<SharedFileType, string> = {
  voice: 'mic',
  music: 'music-note',
  video: 'movie',
  pdf: 'picture-as-pdf',
  archive: 'archive',
  file: 'description',
};

/** The theme's colours under the names this screen uses, plus one per sort of file. */
const useColors = () => {
  const { colors, isDarkMode } = useTheme();
  return useMemo(
    () => ({
      background: colors.background.primary,
      surface: isDarkMode ? colors.surface.primary : colors.background.tertiary,
      line: colors.border.primary,
      text: colors.text.primary,
      muted: colors.text.secondary,
      accent: colors.primary,
      onAccent: colors.onPrimary,
      soft: withAlpha(colors.primary, isDarkMode ? 0.16 : 0.12),
      tones: {
        voice: colors.primary,
        music: colors.primary,
        video: colors.primary,
        pdf: colors.primary,
        archive: colors.primary,
        file: colors.primary,
      } as Record<SharedFileType, string>,
    }),
    [colors, isDarkMode],
  );
};
type Colors = ReturnType<typeof useColors>;

const joined = (...parts: (string | false | null | undefined)[]) => parts.filter(Boolean).join(' · ');

const clock = (seconds: number) => {
  const whole = Math.max(Math.floor(seconds || 0), 0);
  return `${Math.floor(whole / 60)}:${String(whole % 60).padStart(2, '0')}`;
};

const openAddress = (url: string) => {
  if (openInApp(url)) return;
  Linking.openURL(url).catch(() =>
    Alert.alert('Could not open it', 'No app on this phone could open this.'),
  );
};

const PhotoTile = ({ item, size, label, colors, onOpen }: {
  item: SharedItem;
  size: number;
  label: string;
  colors: Colors;
  onOpen: () => void;
}) => {
  const { uri, failed: driveFailed } = useChatPhoto(item.url, url => sizedImage(url, size));
  const [failed, setFailed] = useState(false);
  const missing = failed || driveFailed;

  return (
    <Pressable
      onPress={onOpen}
      accessibilityRole="imagebutton"
      accessibilityLabel={missing ? `${label}, not available` : label}
      style={({ pressed }) => [
        styles.center,
        { width: size, height: size, backgroundColor: colors.surface, opacity: pressed ? 0.75 : 1 },
      ]}
    >
      {missing ? <Icon name="image" size={26} color={colors.muted} /> : null}
      {!missing && uri ? (
        <Image source={{ uri }} style={styles.fill} resizeMode="cover" onError={() => setFailed(true)} />
      ) : null}
    </Pressable>
  );
};

const Row = ({ colors, icon, tone, letter, title, detail, path, action, busy, disabled, label, role = 'button', onPress }: {
  colors: Colors;
  icon?: string;
  tone?: string;
  letter?: string;
  title: string;
  detail: string;
  path?: string;
  action: string;
  busy?: boolean;
  disabled?: boolean;
  label?: string;
  role?: 'button' | 'link';
  onPress: () => void;
}) => (
  <Pressable
    onPress={onPress}
    disabled={disabled}
    accessibilityRole={role}
    accessibilityLabel={label || joined(title, detail)}
    accessibilityState={{ busy: !!busy, disabled: !!disabled }}
    android_ripple={{ color: colors.surface }}
    style={({ pressed }) => [styles.row, pressed && { backgroundColor: colors.surface }]}
  >
    <View style={[styles.rowIcon, styles.center, { backgroundColor: colors.surface }]}>
      {letter ? (
        <Text style={[styles.rowLetter, { color: colors.accent }]} maxFontSizeMultiplier={1}>
          {letter}
        </Text>
      ) : (
        <Icon name={icon || 'description'} size={24} color={tone || colors.accent} />
      )}
    </View>
    <View style={styles.rowText}>
      <Text style={[styles.rowTitle, { color: colors.text }]} numberOfLines={2}>
        {title}
      </Text>
      {path ? (
        <Text style={[styles.rowDetail, { color: colors.muted }]} numberOfLines={1}>
          {path}
        </Text>
      ) : null}
      {detail ? (
        <Text style={[styles.rowDetail, { color: colors.muted }]} numberOfLines={2}>
          {detail}
        </Text>
      ) : null}
    </View>
    <View style={[styles.rowAction, styles.center, { backgroundColor: colors.soft }]}>
      {busy ? (
        <ActivityIndicator size="small" color={colors.accent} />
      ) : (
        <Icon name={action} size={22} color={colors.accent} />
      )}
    </View>
  </Pressable>
);

type Player = ReturnType<typeof useListPlayer>;

const AudioRow = ({ item, about, player, colors }: {
  item: SharedItem;
  about: string;
  player: Player;
  colors: Colors;
}) => {
  const status = player.key === item.key ? player.status : 'idle';
  const time =
    player.duration > 0 ? `${clock(player.time)} / ${clock(player.duration)}` : clock(player.time);
  const detail = {
    idle: about,
    loading: 'Loading…',
    playing: time,
    paused: time,
    failed: 'This phone could not play it',
  }[status];

  return (
    <Row
      colors={colors}
      icon={FILE_ICONS[item.type || 'voice']}
      tone={colors.tones[item.type || 'voice']}
      title={item.name}
      detail={detail}
      action={status === 'playing' ? 'pause' : 'play-arrow'}
      busy={status === 'loading'}
      label={joined(`${status === 'playing' ? 'Pause' : 'Play'} ${item.name}`, about)}
      onPress={() => player.toggle(item)}
    />
  );
};

// Private Drive files need the signed-in request, so no other app can open their address.
const PrivateFileRow = ({ item, about, colors }: { item: SharedItem; about: string; colors: Colors }) => {
  const [status, setStatus] = useState<'idle' | 'busy' | 'failed'>('idle');

  const open = async () => {
    setStatus('busy');
    try {
      const file = await loadDriveChatFile(item.url);
      // The app it is shared with may still be reading it
      setTimeout(file.dispose, 60000);
      await shareDriveChatFile(file);
      setStatus('idle');
    } catch {
      setStatus('failed');
    }
  };

  return (
    <Row
      colors={colors}
      icon={FILE_ICONS.file}
      title={item.name}
      detail={{ idle: about, busy: 'Downloading…', failed: 'Not available. Tap to try again' }[status]}
      action="file-download"
      busy={status === 'busy'}
      disabled={status === 'busy'}
      onPress={open}
    />
  );
};

const PillButton = ({ colors, label, icon, quiet, onPress }: {
  colors: Colors;
  label: string;
  icon?: string;
  quiet?: boolean;
  onPress: () => void;
}) => (
  <Pressable
    onPress={onPress}
    accessibilityRole="button"
    style={({ pressed }) => [
      styles.pill,
      styles.center,
      { backgroundColor: quiet ? colors.soft : colors.accent, opacity: pressed ? 0.75 : 1 },
    ]}
  >
    {icon ? <Icon name={icon} size={19} color={quiet ? colors.accent : colors.onAccent} /> : null}
    <Text style={[styles.pillText, { color: quiet ? colors.accent : colors.onAccent }]}>{label}</Text>
  </Pressable>
);

const Notice = ({ colors, icon, title, text, children }: {
  colors: Colors;
  icon: string;
  title: string;
  text: string;
  children?: React.ReactNode;
}) => (
  <ScrollView
    contentContainerStyle={styles.notice}
    keyboardShouldPersistTaps="handled"
    keyboardDismissMode="on-drag"
  >
    <View style={[styles.noticeIcon, styles.center, { backgroundColor: colors.soft }]}>
      <Icon name={icon} size={38} color={colors.accent} />
    </View>
    <Text style={[styles.noticeTitle, { color: colors.text }]} accessibilityRole="header">
      {title}
    </Text>
    <Text style={[styles.noticeText, { color: colors.muted }]}>{text}</Text>
    <View style={styles.noticeActions}>{children}</View>
  </ScrollView>
);

const Loading = ({ kind, tile, columns }: { kind: SharedKind; tile: number; columns: number }) => (
  <View style={styles.loading} accessible accessibilityLabel="Loading" accessibilityState={{ busy: true }}>
    <View {...SKELETON_HIDDEN}>
    {kind === 'images' ? (
      Array.from({ length: 6 }, (_, row) => (
        <View key={row} style={styles.photos}>
          {Array.from({ length: columns }, (__, index) => (
            <SkeletonBlock key={index} width={tile} height={tile} borderRadius={0} />
          ))}
        </View>
      ))
    ) : (
      Array.from({ length: 7 }, (_, index) => (
        <View key={index} style={styles.row}>
          <SkeletonBlock width={48} height={48} borderRadius={14} />
          {/* Same line boxes as rowTitle and rowDetail. */}
          <View style={styles.rowText}>
            <SkeletonText width={index % 2 === 0 ? '68%' : '54%'} fontSize={16} lineHeight={21} />
            <SkeletonText width={index % 3 === 0 ? '34%' : '42%'} fontSize={14} lineHeight={19} />
          </View>
          <SkeletonCircle size={40} />
        </View>
      ))
    )}
    </View>
  </View>
);

type ListRow =
  | { type: 'month'; key: string; label: string }
  | { type: 'photos'; key: string; items: { item: SharedItem; index: number }[] }
  | { type: 'item'; key: string; item: SharedItem }
  | { type: 'end'; key: string };

/** Everything two people sent each other in a chat: photos, files and links. */
const SharedMediaScreen = () => {
  const navigation = useNavigation<any>();
  const { connectId, connectName = '' } = (useRoute().params || {}) as {
    connectId: string;
    connectName?: string;
  };
  const colors = useColors();
  const insets = useSafeAreaInsets();
  const { width: screenWidth } = useWindowDimensions();
  const { minimizedCalls } = useCallMinimize();
  const myId = useSelector((state: any) => state.profile?._id);

  const { items, loading, error, retry } = useSharedMedia(connectId);
  const [tab, setTab] = useState<SharedKind>('images');
  const [term, setTerm] = useState('');
  const [typing, setTyping] = useState(false);
  const player = useListPlayer();
  const stopPlayer = player.stop;
  const listRef = useRef<FlatList<ListRow>>(null);

  const width = screenWidth - insets.left - insets.right;
  const columns = width >= 560 ? 5 : 3;
  const tile = (width - GAP * (columns - 1)) / columns;

  const firstName = connectName.trim().split(/\s+/)[0];
  const search = term.trim();
  const found = useMemo(() => searchSharedMedia(items, term), [items, term]);
  const counts = useMemo(() => countByKind(found), [found]);
  const shown = useMemo(() => found.filter(item => item.kind === tab), [found, tab]);
  const activeTab = TABS.find(one => one.id === tab)!;

  // Photos and files share the server's limit, links have their own
  const isLinks = tab === 'links';
  const reachedLimit = useMemo(
    () => items.filter(item => (item.kind === 'links') === isLinks).length >= SERVER_LIMIT,
    [items, isLinks],
  );

  const rows = useMemo(() => {
    const list: ListRow[] = [];
    groupByMonth(shown).forEach(group => {
      list.push({ type: 'month', key: `month:${group.label}`, label: group.label });
      if (tab !== 'images') {
        group.items.forEach(({ item }) => list.push({ type: 'item', key: item.key, item }));
        return;
      }
      for (let i = 0; i < group.items.length; i += columns) {
        const photos = group.items.slice(i, i + columns);
        list.push({ type: 'photos', key: photos[0].item.key, items: photos });
      }
    });
    if (reachedLimit && !search) list.push({ type: 'end', key: 'end' });
    return list;
  }, [shown, tab, columns, reachedLimit, search]);
  const monthRows = useMemo(
    () => rows.flatMap((row, index) => (row.type === 'month' ? [index] : [])),
    [rows],
  );

  const showTab = (id: SharedKind) => {
    if (id === tab) return;
    setTab(id);
    stopPlayer();
  };

  useEffect(() => {
    listRef.current?.scrollToOffset({ offset: 0, animated: false });
  }, [term]);

  const about = (item: SharedItem) =>
    joined(
      item.senderId && (String(item.senderId) === String(myId) ? 'You' : firstName),
      shortDate(item.timestamp),
    );

  const openPhoto = (index: number) => {
    Keyboard.dismiss();
    navigation.navigate('SharedPhoto', {
      photos: shown.map(item => ({ key: item.key, url: item.url, caption: about(item) })),
      index,
    });
  };

  // Swiping sideways over the list goes to the tab next door
  const swipeTo = useRef<(step: 1 | -1) => void>(() => {});
  swipeTo.current = step => {
    const next = TABS[TABS.indexOf(activeTab) + step];
    if (next) showTab(next.id);
  };
  const screen = useRef(screenWidth);
  screen.current = screenWidth;
  const startX = useRef(0);
  const swipe = useRef(
    PanResponder.create({
      onStartShouldSetPanResponderCapture: event => {
        startX.current = event.nativeEvent.pageX;
        return false;
      },
      onMoveShouldSetPanResponder: (_, { dx, dy, numberActiveTouches }) =>
        numberActiveTouches === 1 &&
        startX.current > EDGE &&
        startX.current < screen.current - EDGE &&
        Math.abs(dx) > 16 &&
        Math.abs(dx) > Math.abs(dy) * 2,
      onPanResponderRelease: (_, { dx, dy }) => {
        if (Math.abs(dx) < SWIPE_DISTANCE || Math.abs(dx) < Math.abs(dy) * 2) return;
        swipeTo.current(dx < 0 ? 1 : -1);
      },
    }),
  ).current;

  const renderItem = (item: SharedItem) => {
    const details = about(item);
    if (item.kind === 'links') {
      return (
        <Row
          colors={colors}
          letter={item.name.charAt(0).toUpperCase()}
          title={item.name}
          path={linkPath(item.url)}
          detail={details}
          action="open-in-new"
          role="link"
          onPress={() => openAddress(item.url)}
        />
      );
    }
    if (isPlayable(item)) return <AudioRow item={item} about={details} player={player} colors={colors} />;
    if (item.isPrivate) return <PrivateFileRow item={item} about={details} colors={colors} />;
    const type = item.type || 'file';
    return (
      <Row
        colors={colors}
        icon={FILE_ICONS[type]}
        tone={colors.tones[type]}
        title={item.name}
        detail={joined(fileTypeLabel(item), details)}
        action="open-in-new"
        onPress={() => openAddress(item.url)}
      />
    );
  };

  const renderRow = ({ item: row }: { item: ListRow }) => {
    if (row.type === 'month') {
      return (
        <Text
          accessibilityRole="header"
          style={[styles.month, { backgroundColor: colors.background, color: colors.text }]}
        >
          {row.label}
        </Text>
      );
    }
    if (row.type === 'end') {
      return (
        <Text style={[styles.end, { color: colors.muted }]}>
          Only the newest {activeTab.many} are shown here.
        </Text>
      );
    }
    if (row.type === 'item') return <View style={styles.rowWrap}>{renderItem(row.item)}</View>;
    return (
      <View style={styles.photos}>
        {row.items.map(({ item, index }) => (
          <PhotoTile
            key={item.key}
            item={item}
            size={tile}
            colors={colors}
            label={joined('Photo', about(item))}
            onOpen={() => openPhoto(index)}
          />
        ))}
      </View>
    );
  };

  // Nothing in this tab: point to the tabs that do have something
  const elsewhere = TABS.filter(one => one.id !== tab && counts[one.id] > 0).map(one => (
    <PillButton
      key={one.id}
      colors={colors}
      quiet
      icon={one.icon}
      label={`See ${counts[one.id]} ${counts[one.id] === 1 ? one.one : one.many}`}
      onPress={() => showTab(one.id)}
    />
  ));

  const renderList = () => {
    if (loading) return <Loading kind={tab} tile={tile} columns={columns} />;
    if (error) {
      return (
        <Notice
          colors={colors}
          icon="warning"
          title="Couldn’t load shared media"
          text="Check your internet connection, then try again."
        >
          <PillButton colors={colors} label="Try again" onPress={retry} />
        </Notice>
      );
    }
    if (shown.length === 0 && search) {
      return (
        <Notice
          colors={colors}
          icon="search"
          title={`No ${activeTab.many} found`}
          text={`No ${activeTab.many} match “${search}”.`}
        >
          {elsewhere}
          <PillButton colors={colors} quiet label="Clear search" onPress={() => setTerm('')} />
        </Notice>
      );
    }
    if (shown.length === 0) {
      return (
        <Notice
          colors={colors}
          icon={activeTab.icon}
          title={`No ${activeTab.many} yet`}
          text={`${activeTab.label} you and ${firstName || 'your connect'} send each other will show up here.`}
        >
          {elsewhere}
        </Notice>
      );
    }
    return (
      <FlatList
        // A list of its own for each tab, so each one starts at the top
        key={`${tab}:${columns}`}
        ref={listRef}
        data={rows}
        extraData={player}
        keyExtractor={row => row.key}
        renderItem={renderRow}
        stickyHeaderIndices={monthRows}
        initialNumToRender={14}
        contentContainerStyle={{ paddingBottom: insets.bottom + 24 }}
        keyboardShouldPersistTaps="handled"
        keyboardDismissMode="on-drag"
      />
    );
  };

  const callBar =
    minimizedCalls.length > 0 ? MINIMIZED_CALL_BAR_TOP_GAP + MINIMIZED_CALL_BAR_HEIGHT : 0;

  return (
    <View
      style={[
        styles.screen,
        {
          backgroundColor: colors.background,
          paddingTop: insets.top + callBar,
          paddingLeft: insets.left,
          paddingRight: insets.right,
        },
      ]}
    >
      <ScreenHeader
        title="Shared media"
        subtitle={connectName ? `You and ${connectName}` : 'In this chat'}
        style={styles.header}
      />
      <View
        style={[
          styles.search,
          { backgroundColor: colors.surface, borderColor: typing ? colors.accent : colors.surface },
        ]}
      >
        <Icon name="search" size={22} color={colors.muted} />
        <TextInput
          value={term}
          onChangeText={setTerm}
          onFocus={() => setTyping(true)}
          onBlur={() => setTyping(false)}
          placeholder="Search shared media"
          placeholderTextColor={colors.muted}
          accessibilityLabel="Search shared media"
          returnKeyType="search"
          autoCorrect={false}
          autoCapitalize="none"
          selectionColor={colors.accent}
          maxFontSizeMultiplier={MAX_FONT_SCALE}
          style={[styles.searchInput, { color: colors.text }]}
        />
        {term ? (
          <Pressable
            onPress={() => setTerm('')}
            accessibilityRole="button"
            accessibilityLabel="Clear search"
            style={[styles.searchClear, styles.center]}
          >
            <Icon name="close" size={20} color={colors.muted} />
          </Pressable>
        ) : null}
      </View>
      <View style={[styles.tabs, { borderBottomColor: colors.line }]} accessibilityRole="tablist">
        {TABS.map(one => {
          const active = one.id === tab;
          const color = active ? colors.accent : colors.muted;
          const known = !loading && !error;
          return (
            <Pressable
              key={one.id}
              onPress={() => showTab(one.id)}
              accessibilityRole="tab"
              accessibilityState={{ selected: active }}
              accessibilityLabel={known ? `${one.label}, ${counts[one.id]}` : one.label}
              style={[styles.tab, styles.center]}
            >
              {/* On the smallest phones the words and numbers matter more */}
              {width >= 360 ? <Icon name={one.icon} size={19} color={color} /> : null}
              <Text style={[styles.tabText, { color }]} numberOfLines={1} maxFontSizeMultiplier={MAX_FONT_SCALE}>
                {one.label}
              </Text>
              {known ? (
                <View style={[styles.count, { backgroundColor: active ? colors.soft : colors.surface }]}>
                  <Text style={[styles.countText, { color }]} maxFontSizeMultiplier={1.1}>
                    {counts[one.id]}
                  </Text>
                </View>
              ) : null}
              {active ? <View style={[styles.tabLine, { backgroundColor: colors.accent }]} /> : null}
            </Pressable>
          );
        })}
      </View>
      <View style={styles.list} {...swipe.panHandlers}>
        {renderList()}
      </View>
    </View>
  );
};

const styles = StyleSheet.create({
  center: { alignItems: 'center', justifyContent: 'center' },
  fill: { width: '100%', height: '100%' },
  screen: { flex: 1 },
  header: { paddingHorizontal: 12 },

  search: {
    flexDirection: 'row',
    alignItems: 'center',
    height: 46,
    marginTop: 4,
    marginHorizontal: 16,
    marginBottom: 6,
    paddingLeft: 13,
    borderWidth: 1,
    borderRadius: 23,
  },
  searchInput: { flex: 1, height: 44, marginLeft: 8, paddingVertical: 0, paddingRight: 12, fontSize: 16 },
  searchClear: { width: 46, height: 44 },

  tabs: { flexDirection: 'row', borderBottomWidth: 1 },
  tab: { flex: 1, flexDirection: 'row', gap: 6, minHeight: 48, paddingHorizontal: 4 },
  tabText: { flexShrink: 1, fontSize: 15, fontWeight: '600' },
  tabLine: {
    position: 'absolute',
    right: 12,
    bottom: -1,
    left: 12,
    height: 3,
    borderTopLeftRadius: 3,
    borderTopRightRadius: 3,
  },
  count: { minWidth: 22, paddingHorizontal: 6, paddingVertical: 1, borderRadius: 11, alignItems: 'center' },
  countText: { fontSize: 12, lineHeight: 18, fontWeight: '600', fontVariant: ['tabular-nums'] },

  list: { flex: 1 },
  month: { paddingTop: 14, paddingHorizontal: 16, paddingBottom: 8, fontSize: 15, lineHeight: 20, fontWeight: '700' },
  photos: { flexDirection: 'row', gap: GAP, marginBottom: GAP },
  end: { paddingTop: 20, paddingHorizontal: 24, paddingBottom: 4, fontSize: 14, textAlign: 'center' },

  rowWrap: { paddingHorizontal: 8 },
  row: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 14,
    minHeight: 68,
    paddingVertical: 10,
    paddingHorizontal: 8,
    borderRadius: 14,
    overflow: 'hidden',
  },
  rowIcon: { width: 48, height: 48, borderRadius: 14 },
  rowLetter: { fontSize: 20, fontWeight: '700' },
  rowText: { flex: 1, minWidth: 0, gap: 2 },
  rowTitle: { fontSize: 16, lineHeight: 21, fontWeight: '600' },
  rowDetail: { fontSize: 14, lineHeight: 19, fontVariant: ['tabular-nums'] },
  rowAction: { width: 40, height: 40, borderRadius: 20 },

  loading: { flex: 1, paddingTop: 42, overflow: 'hidden' },

  notice: { alignItems: 'center', paddingTop: 72, paddingHorizontal: 32, paddingBottom: 40 },
  noticeIcon: { width: 84, height: 84, marginBottom: 18, borderRadius: 42 },
  noticeTitle: { fontSize: 19, lineHeight: 25, fontWeight: '700', textAlign: 'center' },
  noticeText: { maxWidth: 300, marginTop: 8, fontSize: 16, lineHeight: 23, textAlign: 'center' },
  noticeActions: { flexDirection: 'row', flexWrap: 'wrap', justifyContent: 'center', gap: 10, marginTop: 22 },
  pill: { flexDirection: 'row', gap: 8, minHeight: 48, paddingHorizontal: 24, borderRadius: 24 },
  pillText: { fontSize: 16, fontWeight: '600' },
});

export default SharedMediaScreen;
