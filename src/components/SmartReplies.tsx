import React, { memo, useCallback, useEffect, useRef, useState } from 'react';
import {
  ActivityIndicator,
  ScrollView,
  StyleSheet,
  Text,
  TouchableOpacity,
  View,
} from 'react-native';
import Icon from 'react-native-vector-icons/MaterialIcons';
import {
  SmartReplyMessage,
  SmartReplyUnavailableError,
  canSuggestReplies,
  fetchSmartReplies,
} from '../services/smartReplyService';

interface SmartRepliesColors {
  accent: string;
  recvBg: string;
  recvBorder: string;
  recvText: string;
  meta: string;
}

interface SmartRepliesProps {
  messages: SmartReplyMessage[];
  myId?: string | null;
  colors: SmartRepliesColors;
  /** Fills the composer with the chosen reply; the user still presses send. */
  onPick: (reply: string) => void;
  /** Hide while the user is typing, editing, or the composer is otherwise busy. */
  hidden?: boolean;
  /**
   * false: no "Suggest replies" button of its own. The screen has the button
   * somewhere else (the chat's + row) and asks by changing `requestKey`.
   */
  showTrigger?: boolean;
  /** Each new value (above 0) asks for suggestions, as a tap on the button does. */
  requestKey?: number;
}

type Status = 'idle' | 'loading' | 'ready' | 'empty' | 'error';

/**
 * "Suggest replies" control shown above the composer when the newest message
 * came from the other person. It calls the AI only when asked (its own button,
 * or the screen's through `requestKey`), then shows 2-3 reply chips. Results
 * reset whenever a newer message arrives.
 */
const SmartReplies = ({
  messages,
  myId,
  colors,
  onPick,
  hidden,
  showTrigger = true,
  requestKey = 0,
}: SmartRepliesProps) => {
  const latest = messages.length ? messages[messages.length - 1] : null;
  const latestKey = latest
    ? `${latest._id || ''}|${latest.message || ''}`
    : '';
  const eligible = canSuggestReplies(latest, myId);

  const [status, setStatus] = useState<Status>('idle');
  const [replies, setReplies] = useState<string[]>([]);
  const [errorText, setErrorText] = useState('');
  const abortRef = useRef<AbortController | null>(null);
  const messagesRef = useRef(messages);
  messagesRef.current = messages;

  // A new latest message (or leaving the chat) invalidates any suggestions.
  useEffect(() => {
    setStatus('idle');
    setReplies([]);
    setErrorText('');
    return () => {
      abortRef.current?.abort();
      abortRef.current = null;
    };
  }, [latestKey]);

  const requestReplies = useCallback(async () => {
    if (!myId) return;
    abortRef.current?.abort();
    const controller = new AbortController();
    abortRef.current = controller;
    setStatus('loading');
    setErrorText('');
    try {
      const next = await fetchSmartReplies(messagesRef.current, String(myId), controller.signal);
      if (controller.signal.aborted) return;
      setReplies(next);
      setStatus(next.length ? 'ready' : 'empty');
    } catch (error: any) {
      if (controller.signal.aborted || error?.name === 'CanceledError' || error?.name === 'AbortError') {
        return;
      }
      setErrorText(
        error instanceof SmartReplyUnavailableError
          ? 'AI replies are not available right now'
          : 'Could not get suggestions',
      );
      setStatus('error');
    } finally {
      if (abortRef.current === controller) abortRef.current = null;
    }
  }, [myId]);

  // The screen's own button was pressed.
  const askedKeyRef = useRef(requestKey);
  useEffect(() => {
    if (requestKey === askedKeyRef.current) return;
    askedKeyRef.current = requestKey;
    if (requestKey > 0 && eligible) requestReplies();
  }, [requestKey, eligible, requestReplies]);

  const close = useCallback(() => {
    abortRef.current?.abort();
    abortRef.current = null;
    setStatus('idle');
    setReplies([]);
  }, []);

  if (!eligible || hidden) return null;

  const chipStyle = [
    styles.chip,
    { backgroundColor: colors.recvBg, borderColor: colors.recvBorder },
  ];

  if (status === 'idle') {
    if (!showTrigger) return null;
    return (
      <View style={styles.row}>
        <TouchableOpacity
          onPress={requestReplies}
          style={[chipStyle, styles.trigger]}
          accessibilityRole="button"
          accessibilityLabel="Suggest replies"
          testID="smart-replies-trigger"
        >
          <Icon name="auto-awesome" size={14} color={colors.accent} />
          <Text style={[styles.triggerText, { color: colors.accent }]}>Suggest replies</Text>
        </TouchableOpacity>
      </View>
    );
  }

  return (
    <View style={styles.row}>
      <ScrollView
        horizontal
        showsHorizontalScrollIndicator={false}
        keyboardShouldPersistTaps="handled"
        contentContainerStyle={styles.scrollContent}
      >
        {status === 'loading' ? (
          <View style={chipStyle}>
            <ActivityIndicator size="small" color={colors.accent} />
            <Text style={[styles.metaText, { color: colors.meta }]}>Thinking…</Text>
          </View>
        ) : null}
        {status === 'ready'
          ? replies.map(reply => (
              <TouchableOpacity
                key={reply}
                onPress={() => {
                  onPick(reply);
                  close();
                }}
                style={chipStyle}
                accessibilityRole="button"
                accessibilityLabel={`Use reply: ${reply}`}
                testID="smart-reply-chip"
              >
                <Text numberOfLines={1} style={[styles.replyText, { color: colors.recvText }]}>
                  {reply}
                </Text>
              </TouchableOpacity>
            ))
          : null}
        {status === 'empty' || status === 'error' ? (
          <TouchableOpacity onPress={requestReplies} style={chipStyle} accessibilityRole="button">
            <Icon name="refresh" size={14} color={colors.meta} />
            <Text style={[styles.metaText, { color: colors.meta }]}>
              {status === 'empty' ? 'No suggestions. Try again' : `${errorText}. Retry`}
            </Text>
          </TouchableOpacity>
        ) : null}
      </ScrollView>
      <TouchableOpacity
        onPress={close}
        style={styles.close}
        accessibilityRole="button"
        accessibilityLabel="Hide suggestions"
        hitSlop={8}
      >
        <Icon name="close" size={16} color={colors.meta} />
      </TouchableOpacity>
    </View>
  );
};

const styles = StyleSheet.create({
  row: {
    flexDirection: 'row',
    alignItems: 'center',
    marginBottom: 8,
  },
  scrollContent: {
    alignItems: 'center',
    paddingRight: 4,
  },
  chip: {
    flexDirection: 'row',
    alignItems: 'center',
    borderWidth: 1,
    borderRadius: 16,
    paddingHorizontal: 12,
    paddingVertical: 6,
    marginRight: 8,
    maxWidth: 260,
  },
  trigger: {
    alignSelf: 'flex-start',
  },
  triggerText: {
    marginLeft: 6,
    fontSize: 13,
    fontWeight: '600',
  },
  replyText: {
    fontSize: 13,
  },
  metaText: {
    marginLeft: 6,
    fontSize: 12,
  },
  close: {
    paddingHorizontal: 4,
    paddingVertical: 4,
  },
});

export default memo(SmartReplies);
