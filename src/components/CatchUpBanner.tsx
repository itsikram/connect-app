import React, { useCallback, useEffect, useRef, useState } from 'react';
import {
  ActivityIndicator,
  ScrollView,
  Text,
  TouchableOpacity,
  View,
} from 'react-native';
import Icon from 'react-native-vector-icons/MaterialIcons';
import {
  CatchUpMessage,
  CatchUpError,
  summarizeUnreadChat,
} from '../services/chatCatchUpService';
import { glassFill, glassHairline } from '../theme/glass';

interface Props {
  /** Snapshot of the messages that were unread when the chat was opened. */
  messages: CatchUpMessage[];
  connectName: string;
  isDarkMode: boolean;
  colors: {
    primary: string;
    text: { primary: string; secondary: string };
    surface: { primary: string };
    border: { primary: string };
  };
  onDismiss: () => void;
}

type Status = 'idle' | 'loading' | 'done' | 'error';

const CatchUpBanner: React.FC<Props> = ({
  messages,
  connectName,
  isDarkMode,
  colors,
  onDismiss,
}) => {
  const [status, setStatus] = useState<Status>('idle');
  const [summary, setSummary] = useState('');
  const [error, setError] = useState('');
  const abortRef = useRef<AbortController | null>(null);

  useEffect(() => () => abortRef.current?.abort(), []);

  const run = useCallback(async () => {
    abortRef.current?.abort();
    const controller = new AbortController();
    abortRef.current = controller;
    setStatus('loading');
    setError('');
    try {
      const text = await summarizeUnreadChat(
        messages,
        connectName,
        controller.signal,
      );
      if (controller.signal.aborted) return;
      setSummary(text);
      setStatus('done');
    } catch (err: any) {
      if (controller.signal.aborted) return;
      setError(
        err instanceof CatchUpError
          ? err.message
          : err?.response?.data?.message
          ? String(err.response.data.message)
          : 'Could not summarize right now. Please try again.',
      );
      setStatus('error');
    }
  }, [messages, connectName]);

  const dismiss = () => {
    abortRef.current?.abort();
    onDismiss();
  };

  const cardBg = isDarkMode ? 'rgba(255,255,255,0.06)' : 'rgba(0,0,0,0.035)';

  if (status === 'idle') {
    return (
      <View
        style={{
          flexDirection: 'row',
          justifyContent: 'center',
          paddingVertical: 6,
          zIndex: 3,
        }}
      >
        <TouchableOpacity
          onPress={run}
          accessibilityRole="button"
          accessibilityLabel={`Catch me up on ${messages.length} unread messages`}
          style={{
            flexDirection: 'row',
            alignItems: 'center',
            paddingHorizontal: 14,
            paddingVertical: 7,
            borderRadius: 18,
            backgroundColor: cardBg,
            borderWidth: 1,
            borderColor: glassHairline(colors),
          }}
        >
          <Icon name="auto-awesome" size={16} color={colors.primary} />
          <Text
            style={{
              marginLeft: 6,
              color: colors.text.primary,
              fontSize: 13,
              fontWeight: '600',
            }}
          >
            Catch me up · {messages.length} unread
          </Text>
        </TouchableOpacity>
        <TouchableOpacity
          onPress={dismiss}
          accessibilityRole="button"
          accessibilityLabel="Hide catch me up"
          hitSlop={{ top: 8, bottom: 8, left: 8, right: 8 }}
          style={{ marginLeft: 6, justifyContent: 'center' }}
        >
          <Icon name="close" size={16} color={colors.text.secondary} />
        </TouchableOpacity>
      </View>
    );
  }

  return (
    <View
      style={{
        marginHorizontal: 10,
        marginTop: 8,
        marginBottom: 4,
        padding: 12,
        borderRadius: 14,
        backgroundColor: glassFill(colors.surface.primary),
        borderWidth: 1,
        borderColor: glassHairline(colors),
        zIndex: 3,
      }}
    >
      <View style={{ flexDirection: 'row', alignItems: 'center' }}>
        <Icon name="auto-awesome" size={16} color={colors.primary} />
        <Text
          style={{
            flex: 1,
            marginLeft: 6,
            color: colors.text.primary,
            fontSize: 13,
            fontWeight: '700',
          }}
        >
          Catch me up
        </Text>
        <TouchableOpacity
          onPress={dismiss}
          accessibilityRole="button"
          accessibilityLabel="Close summary"
          hitSlop={{ top: 8, bottom: 8, left: 8, right: 8 }}
        >
          <Icon name="close" size={18} color={colors.text.secondary} />
        </TouchableOpacity>
      </View>

      {status === 'loading' ? (
        <View
          style={{ flexDirection: 'row', alignItems: 'center', marginTop: 10 }}
        >
          <ActivityIndicator size="small" color={colors.primary} />
          <Text
            style={{
              marginLeft: 8,
              color: colors.text.secondary,
              fontSize: 13,
            }}
          >
            Reading {messages.length} unread messages…
          </Text>
        </View>
      ) : null}

      {status === 'done' ? (
        <ScrollView
          style={{ maxHeight: 180, marginTop: 8 }}
          nestedScrollEnabled
        >
          <Text
            selectable
            style={{ color: colors.text.primary, fontSize: 14, lineHeight: 20 }}
          >
            {summary}
          </Text>
          <Text
            style={{ marginTop: 6, color: colors.text.secondary, fontSize: 11 }}
          >
            AI summary. It can miss details, so check the messages.
          </Text>
        </ScrollView>
      ) : null}

      {status === 'error' ? (
        <View style={{ marginTop: 8 }}>
          <Text style={{ color: colors.text.secondary, fontSize: 13 }}>
            {error}
          </Text>
          <TouchableOpacity
            onPress={run}
            accessibilityRole="button"
            style={{ marginTop: 6, alignSelf: 'flex-start' }}
          >
            <Text
              style={{ color: colors.primary, fontSize: 13, fontWeight: '600' }}
            >
              Try again
            </Text>
          </TouchableOpacity>
        </View>
      ) : null}
    </View>
  );
};

export default React.memo(CatchUpBanner);
