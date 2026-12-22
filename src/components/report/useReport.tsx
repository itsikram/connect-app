import React, { useCallback, useState } from 'react';
import { ActivityIndicator, StyleSheet, Text, TouchableOpacity, View } from 'react-native';
import { connectAPI } from '../../lib/api';
import { REPORT_KIND_NAMES, sendReport, type ReportTarget } from '../../lib/reports';
import { useTheme } from '../../contexts/ThemeContext';
import { useFeedTokens } from '../../theme/feedTokens';
import { FeedSheet, ReportReasonList } from '../post/PostFeedControls';

type Options = {
  /** Called after the person was blocked from the sheet. */
  onBlocked?: (profileId: string) => void;
};

/**
 * Reporting anything that is not a post: comments, stories, videos, messages,
 * profiles and AI answers. Afterwards the sheet offers to block the person.
 *
 *   const report = useReport();
 *   report.open({ kind: 'comment', contentId, profileId, name, text });
 *   ...
 *   {report.sheet}
 */
export const useReport = ({ onBlocked }: Options = {}) => {
  const [target, setTarget] = useState<ReportTarget | null>(null);
  const close = useCallback(() => setTarget(null), []);
  return {
    open: setTarget as (next: ReportTarget) => void,
    isOpen: Boolean(target),
    sheet: target ? <ReportSheet target={target} onClose={close} onBlocked={onBlocked} /> : null,
  };
};

const reasonFor = (error: any) =>
  error?.response?.data?.message || 'Check your connection and try again.';

const ReportSheet = ({
  target,
  onClose,
  onBlocked,
}: { target: ReportTarget; onClose: () => void } & Options) => {
  const { colors } = useTheme();
  const tokens = useFeedTokens();
  const [step, setStep] = useState<'reason' | 'sent' | 'blocked'>('reason');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const what = REPORT_KIND_NAMES[target.kind];
  const name = target.name || 'this person';

  const run = async (work: () => Promise<unknown>, next: 'sent' | 'blocked') => {
    if (busy) return;
    setBusy(true);
    setError('');
    try {
      await work();
      setStep(next);
      if (next === 'blocked') onBlocked?.(target.profileId!);
    } catch (problem) {
      setError(reasonFor(problem));
    } finally {
      setBusy(false);
    }
  };

  const problem = error ? (
    <Text style={[styles.text, { color: colors.status.error }]} accessibilityLiveRegion="polite">
      {error}
    </Text>
  ) : null;

  if (step === 'reason') {
    return (
      <FeedSheet title={`Report ${what}`} onClose={onClose}>
        <Text style={[styles.text, styles.lead, { color: tokens.postTextMuted }]}>
          What is wrong with this {what}? Only our team sees your report
          {target.text ? ', together with what it says' : ''}.
        </Text>
        {problem}
        <ReportReasonList
          busy={busy}
          onPick={(reason) => void run(() => sendReport(target, reason), 'sent')}
        />
      </FeedSheet>
    );
  }
  return (
    <FeedSheet title={step === 'sent' ? 'Thanks for telling us' : `${name} is blocked`} onClose={onClose}>
      <Text style={[styles.text, { color: tokens.postText }]}>
        {step === 'sent'
          ? `Our team will look at this ${what} and remove it if it breaks our rules.`
          : 'They can no longer send you messages or call you. You can unblock them from their profile.'}
      </Text>
      {problem}
      <View style={styles.actions}>
        {step === 'sent' && target.profileId ? (
          <TouchableOpacity
            style={[styles.button, { backgroundColor: `${colors.status.error}18` }]}
            onPress={() => void run(() => connectAPI.blockUser(target.profileId!), 'blocked')}
            disabled={busy}
            accessibilityRole="button"
            accessibilityLabel={`Block ${name}`}
          >
            {busy ? (
              <ActivityIndicator size="small" color={colors.status.error} />
            ) : (
              <Text style={[styles.buttonText, { color: colors.status.error }]} numberOfLines={1}>
                Block {name}
              </Text>
            )}
          </TouchableOpacity>
        ) : null}
        <TouchableOpacity
          style={[styles.button, { backgroundColor: tokens.postAccentSoft }]}
          onPress={onClose}
          accessibilityRole="button"
          accessibilityLabel="Done"
        >
          <Text style={[styles.buttonText, { color: colors.primary }]}>Done</Text>
        </TouchableOpacity>
      </View>
    </FeedSheet>
  );
};

const styles = StyleSheet.create({
  text: { fontSize: 14, lineHeight: 20, paddingHorizontal: 20, marginTop: 4 },
  lead: { fontSize: 13, marginBottom: 8 },
  actions: { flexDirection: 'row', flexWrap: 'wrap', gap: 10, paddingHorizontal: 20, marginTop: 16 },
  button: {
    minHeight: 44,
    maxWidth: '100%',
    paddingHorizontal: 18,
    borderRadius: 22,
    alignItems: 'center',
    justifyContent: 'center',
  },
  buttonText: { fontSize: 15, fontWeight: '600' },
});
