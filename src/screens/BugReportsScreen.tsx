import React, { useCallback, useEffect, useState } from 'react';
import { Alert, FlatList, Image, SafeAreaView, StatusBar, StyleSheet, Switch, Text, TouchableOpacity, View } from 'react-native';
import Icon from 'react-native-vector-icons/FontAwesome5';
import { useSelector } from 'react-redux';
import type { RootState } from '../store';
import ScreenHeader from '../components/ScreenHeader';
import { useTabBarScroll } from '../contexts/HeaderVisibilityContext';
import { useModernToast } from '../contexts/ModernToastContext';
import { useTheme } from '../contexts/ThemeContext';
import { canCapture } from '../lib/bugReport/native';
import { requestBugReport, setBugButtonOn, useReporterState } from '../lib/bugReport/reporterState';
import { clearOldCache, deleteReport, fileUri, listReports, onReportsChanged } from '../lib/bugReport/reportStore';
import { clock, markCount, reportSummary, type BugReport } from '../lib/bugReport/reportText';
import { copyPicture, copyReports, shareReport } from '../lib/bugReport/sendReport';

const formatWhen = (at: number) =>
  new Date(at).toLocaleString([], { day: 'numeric', month: 'short', hour: 'numeric', minute: '2-digit' });

const kindOf = (report: BugReport) => {
  const marks = markCount(report);
  if (marks) return marks === 1 ? '1 mark' : `${marks} marks`;
  return report.video ? 'video' : report.shots.length ? 'picture' : 'note';
};

/** Menu > Bug reports (same as the website's /bug-reports): the switch for the bug button, and what was reported. */
const BugReportsScreen = () => {
  const tabBarScroll = useTabBarScroll();
  const { colors, isDarkMode } = useTheme();
  const { showToast } = useModernToast();
  const myId = useSelector((state: RootState) => String((state.profile as any)?._id || ''));
  const { allowed, on } = useReporterState();
  const [reports, setReports] = useState<BugReport[]>([]);
  const [copying, setCopying] = useState<string | null>(null);

  useEffect(() => {
    clearOldCache();
    const load = () => {
      try {
        setReports(listReports(myId));
      } catch (error) {
        console.warn('Bug reports:', error);
      }
    };
    load();
    return onReportsChanged(load);
  }, [myId]);

  const attempt = async (id: string, work: () => Promise<void>, failure: string) => {
    if (copying) return;
    setCopying(id);
    try {
      await work();
    } catch (error) {
      console.warn('Bug reports:', error);
      showToast({ type: 'error', title: failure, message: 'Try it again.' });
    } finally {
      setCopying(null);
    }
  };
  const copy = (list: BugReport[], id: string) =>
    attempt(
      id,
      async () => {
        const { failed } = await copyReports(list);
        showToast(
          failed
            ? { type: 'warning', title: 'Copied, but a link is missing', message: 'The upload failed. Try again, or share the picture.' }
            : {
                type: 'success',
                title: 'Copied',
                message: list.length === 1 ? 'Paste it where the bug gets fixed.' : `${list.length} bugs in one message.`,
              },
        );
      },
      'The message could not be copied',
    );
  const copyImage = (report: BugReport) =>
    attempt(
      `${report.id}-picture`,
      async () => {
        await copyPicture(report);
        showToast({ type: 'success', title: 'Picture copied', message: 'Paste it into the chat.' });
      },
      'The picture could not be copied',
    );
  const share = (report: BugReport, what: 'picture' | 'video') =>
    attempt(`${report.id}-share`, () => shareReport(report, what), `The ${what} could not be shared`);
  const remove = (report: BugReport) =>
    Alert.alert('Delete this report?', 'It is deleted from this phone. This can’t be undone.', [
      { text: 'Cancel', style: 'cancel' },
      { text: 'Delete', style: 'destructive', onPress: () => deleteReport(report) },
    ]);

  const primary = { color: colors.text.primary };
  const muted = { color: colors.text.secondary };
  const card = { backgroundColor: colors.surface.secondary, borderColor: colors.border.primary };
  const fresh = reports.filter(report => !report.copiedAt);

  const action = (label: string, icon: string, onPress: () => void, danger = false) => (
    <TouchableOpacity style={styles.action} onPress={onPress} disabled={!!copying} accessibilityRole="button" accessibilityLabel={label}>
      <Icon name={icon} size={14} color={danger ? colors.status.error : colors.text.primary} />
      <Text style={[styles.actionText, { color: danger ? colors.status.error : colors.text.primary }]}>{label}</Text>
    </TouchableOpacity>
  );
  const start = (label: string, icon: string, onPress: () => void) => (
    <TouchableOpacity style={[styles.start, card]} onPress={onPress} accessibilityRole="button" accessibilityLabel={label}>
      <Icon name={icon} size={18} color={colors.primary} />
      <Text style={[styles.startText, primary]}>{label}</Text>
    </TouchableOpacity>
  );

  const renderItem = ({ item }: { item: BugReport }) => {
    const shot = item.shots[0];
    return (
      <View style={[styles.card, card]}>
        <TouchableOpacity style={styles.row} onPress={() => requestBugReport({ kind: 'edit', report: item })} accessibilityRole="button">
          <View style={[styles.thumb, { backgroundColor: colors.background.tertiary }]}>
            {shot ? (
              <Image source={{ uri: fileUri(item, shot.file) }} style={StyleSheet.absoluteFill} resizeMode="cover" />
            ) : (
              <Icon name={item.video ? 'video' : 'pen'} size={20} color={colors.text.secondary} />
            )}
            {item.video ? <Text style={styles.length}>{clock(item.video.durationMs)}</Text> : null}
          </View>
          <View style={styles.words}>
            <Text style={[styles.name, primary]} numberOfLines={2}>
              {reportSummary(item) || 'No text yet'}
            </Text>
            <Text style={[styles.meta, muted]} numberOfLines={2}>
              {[item.page, formatWhen(item.createdAt), kindOf(item), item.copiedAt ? 'copied' : ''].filter(Boolean).join(' · ')}
            </Text>
          </View>
        </TouchableOpacity>
        <View style={styles.actions}>
          {action(copying === item.id ? 'Uploading…' : 'Copy message', 'copy', () => copy([item], item.id))}
          {shot ? action('Copy picture', 'image', () => copyImage(item)) : null}
          {shot ? action('Share picture', 'share-alt', () => share(item, 'picture')) : null}
          {item.video ? action('Share video', 'video', () => share(item, 'video')) : null}
          {action('Delete', 'trash', () => remove(item), true)}
        </View>
      </View>
    );
  };

  return (
    <SafeAreaView style={[styles.container, { backgroundColor: colors.background.primary }]}>
      <StatusBar barStyle={isDarkMode ? 'light-content' : 'dark-content'} />
      <ScreenHeader title="Bug reports" />
      <FlatList
        {...tabBarScroll}
        data={reports}
        keyExtractor={item => item.id}
        renderItem={renderItem}
        contentContainerStyle={styles.content}
        ListHeaderComponent={
          <View style={styles.head}>
            <Text style={[styles.intro, muted]}>
              Mark what is wrong, type a few words, copy the message and paste it where the bug gets fixed. Reports stay on this phone until
              you copy them.
            </Text>
            {allowed ? (
              <>
                <View style={[styles.card, styles.switchRow, card]}>
                  <View style={styles.words}>
                    <Text style={[styles.name, primary]}>Bug button on every screen</Text>
                    <Text style={[styles.meta, muted]}>Picture, video or a written note, from any screen. Drag it if it is in the way.</Text>
                  </View>
                  <Switch
                    value={on}
                    onValueChange={setBugButtonOn}
                    trackColor={{ true: colors.primary, false: colors.border.secondary }}
                    accessibilityLabel="Bug button on every screen"
                  />
                </View>
                <View style={styles.starts}>
                  {start('Write a note', 'pen', () => requestBugReport({ kind: 'note' }))}
                  {start('Choose a picture', 'image', () => requestBugReport({ kind: 'choose' }))}
                  {canCapture() ? start('Record the screen', 'video', () => requestBugReport({ kind: 'video' })) : null}
                </View>
              </>
            ) : (
              <Text style={[styles.intro, primary]}>Bug reports are not switched on for your account.</Text>
            )}
            {fresh.length > 1 ? (
              <TouchableOpacity
                style={[styles.all, { backgroundColor: colors.primary }]}
                onPress={() => copy(fresh, 'all')}
                disabled={!!copying}
                accessibilityRole="button"
              >
                <Text style={[styles.allText, { color: colors.onPrimary }]}>
                  {copying === 'all' ? 'Uploading…' : `Copy all ${fresh.length} new bugs in one message`}
                </Text>
              </TouchableOpacity>
            ) : null}
          </View>
        }
        ListEmptyComponent={!allowed ? null : (
          <View style={styles.empty}>
            <Icon name="bug" size={34} color={colors.text.secondary} />
            <Text style={[styles.meta, muted]}>No reports yet.</Text>
          </View>
        )}
      />
    </SafeAreaView>
  );
};

const styles = StyleSheet.create({
  container: { flex: 1 },
  content: { padding: 16, paddingBottom: 40, gap: 12 },
  head: { gap: 12 },
  intro: { fontSize: 14, lineHeight: 20 },
  card: { borderRadius: 16, borderWidth: StyleSheet.hairlineWidth, overflow: 'hidden' },
  switchRow: { flexDirection: 'row', alignItems: 'center', gap: 12, padding: 14 },
  starts: { flexDirection: 'row', gap: 8 },
  start: { flex: 1, minHeight: 74, padding: 8, gap: 8, alignItems: 'center', justifyContent: 'center', borderRadius: 14, borderWidth: StyleSheet.hairlineWidth },
  startText: { fontSize: 13, fontWeight: '600', textAlign: 'center' },
  all: { minHeight: 48, borderRadius: 24, alignItems: 'center', justifyContent: 'center', paddingHorizontal: 16 },
  allText: { fontSize: 15, fontWeight: '700' },
  row: { flexDirection: 'row', gap: 12, padding: 12 },
  thumb: { width: 56, height: 74, borderRadius: 10, overflow: 'hidden', alignItems: 'center', justifyContent: 'center' },
  length: { position: 'absolute', bottom: 3, right: 3, paddingHorizontal: 4, borderRadius: 4, backgroundColor: 'rgba(0, 0, 0, 0.7)', color: '#fff', fontSize: 11 },
  words: { flex: 1, minWidth: 0 },
  name: { fontSize: 15, fontWeight: '600', lineHeight: 20 },
  meta: { fontSize: 13, lineHeight: 18, marginTop: 2 },
  actions: { flexDirection: 'row', flexWrap: 'wrap', paddingHorizontal: 6, paddingBottom: 6 },
  action: { flexDirection: 'row', alignItems: 'center', gap: 6, minHeight: 44, paddingHorizontal: 9 },
  actionText: { fontSize: 13, fontWeight: '600' },
  empty: { alignItems: 'center', gap: 10, paddingVertical: 40 },
});

export default BugReportsScreen;
