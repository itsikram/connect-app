import React, { useEffect, useState } from 'react';
import { StyleSheet, Text, TouchableOpacity, View } from 'react-native';
import AsyncStorage from '@react-native-async-storage/async-storage';
import { useNavigation } from '@react-navigation/native';
import Icon from 'react-native-vector-icons/MaterialIcons';
import { useFeedTokens } from '../../theme/feedTokens';
import { GLASS_RADIUS, GLASS_SIZE } from '../../theme/glass';

const DISMISSED_KEY = 'feed:topicsPromptDismissed';

/**
 * Shown above the feed to someone the feed knows no topics for yet
 * (`coldStart` from GET /feed/posts). Closing it is remembered.
 */
const FeedTopicsPrompt = ({ visible }: { visible: boolean }) => {
  const navigation = useNavigation<any>();
  const feed = useFeedTokens();
  // Unknown until storage answers, so the card never flashes and goes.
  const [dismissed, setDismissed] = useState<boolean | null>(null);

  useEffect(() => {
    let alive = true;
    AsyncStorage.getItem(DISMISSED_KEY)
      .then(value => alive && setDismissed(value === '1'))
      .catch(() => alive && setDismissed(false));
    return () => {
      alive = false;
    };
  }, []);

  if (!visible || dismissed !== false) return null;

  const close = () => {
    setDismissed(true);
    AsyncStorage.setItem(DISMISSED_KEY, '1').catch(() => {});
  };

  return (
    <View style={[styles.card, { backgroundColor: feed.postBg, borderColor: feed.postBorder }]}>
      <View style={styles.text}>
        <Text style={[styles.title, { color: feed.postText }]}>Make this feed yours</Text>
        <Text style={[styles.body, { color: feed.postTextMuted }]}>
          Pick a few topics you like and your feed will follow them.
        </Text>
      </View>
      <TouchableOpacity
        style={[styles.button, { backgroundColor: feed.postAccent }]}
        onPress={() => navigation.navigate('Settings', { tab: 'feed' })}
        accessibilityRole="button"
        accessibilityLabel="Choose topics"
      >
        <Text style={[styles.buttonText, { color: feed.ctaText }]}>Choose topics</Text>
      </TouchableOpacity>
      <TouchableOpacity
        onPress={close}
        hitSlop={10}
        style={styles.close}
        accessibilityRole="button"
        accessibilityLabel="Not now"
      >
        <Icon name="close" size={18} color={feed.postTextMuted} />
      </TouchableOpacity>
    </View>
  );
};

const styles = StyleSheet.create({
  card: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
    marginHorizontal: GLASS_SIZE.tabBarSide,
    marginBottom: 12,
    paddingVertical: 12,
    paddingLeft: 14,
    paddingRight: 8,
    borderRadius: GLASS_RADIUS.card,
    borderWidth: StyleSheet.hairlineWidth,
  },
  text: {
    flex: 1,
  },
  title: {
    fontSize: 15,
    fontWeight: '700',
  },
  body: {
    fontSize: 13,
    lineHeight: 18,
    marginTop: 2,
  },
  button: {
    minHeight: 36,
    paddingHorizontal: 14,
    borderRadius: 18,
    alignItems: 'center',
    justifyContent: 'center',
  },
  buttonText: {
    fontSize: 13,
    fontWeight: '700',
  },
  close: {
    padding: 6,
  },
});

export default FeedTopicsPrompt;
