import React, { useEffect, useRef, useState } from 'react';
import { ActivityIndicator, StyleSheet, TouchableOpacity } from 'react-native';
import * as Speech from 'expo-speech';
import Icon from 'react-native-vector-icons/MaterialIcons';
import { useTheme } from '../../contexts/ThemeContext';
import { restoreChatPlaybackAudioMode, stopLiveTranscription } from '../../hooks/useComposerLiveTranscribe';
import { onCallBusyChange } from '../../assistant/callWatch';
import { isCallBusy } from '../../lib/callSession';
import { isWalkieActive } from '../../lib/walkieSession';
import { quietenVideos, restoreVideos } from '../../lib/avCompat';
import { playSample } from '../../assistant/serverVoice';
import { stopAllAgentSpeech } from '../../services/agentSpeechService';
import type { AssistantTexts } from '../../assistant/assistantTexts';

const SAMPLE = {
  bn: 'হ্যালো, আমি তোমার সহকারী। আজ তোমাকে কীভাবে সাহায্য করতে পারি?',
  en: 'Hello, I am your assistant. How can I help you today?',
};
let stopPlaying: (() => void) | null = null; // one sample at a time

/** Says the sample with the phone's own voice. */
const playOnPhone = (language: 'bn' | 'en') => {
  let finish = () => {};
  const done = new Promise<void>(resolve => {
    finish = resolve;
    Speech.speak(SAMPLE[language], {
      language: language === 'bn' ? 'bn-BD' : 'en-US',
      onDone: () => resolve(),
      onStopped: () => resolve(),
      onError: () => resolve(),
    });
  });
  return {
    done,
    stop: () => {
      void Speech.stop();
      finish();
    },
  };
};

const SampleButton = ({
  voice,
  name,
  language,
  t,
  onProblem,
}: {
  voice: string;
  name: string;
  language: 'bn' | 'en';
  t: AssistantTexts;
  onProblem: (text: string) => void;
}) => {
  const { colors } = useTheme();
  const [playing, setPlaying] = useState(false);
  const mine = useRef<(() => void) | null>(null);

  useEffect(() => {
    const stopOnCall = onCallBusyChange(busy => {
      if (busy) mine.current?.();
    });
    return () => {
      stopOnCall();
      mine.current?.();
    };
  }, []);

  const toggle = async () => {
    if (mine.current) {
      mine.current();
      return;
    }
    if (isCallBusy() || isWalkieActive()) {
      onProblem(t.busy);
      return;
    }
    stopPlaying?.();
    let sound: { done: Promise<void>; stop: () => void } | null = null;
    let ended = false;
    const end = () => {
      if (ended) return;
      ended = true;
      sound?.stop();
      restoreVideos();
      mine.current = null;
      if (stopPlaying === end) stopPlaying = null;
      setPlaying(false);
    };
    mine.current = end;
    stopPlaying = end;
    setPlaying(true);
    try {
      // The agent may be listening or talking, minimized.
      await stopLiveTranscription();
      await stopAllAgentSpeech();
      await restoreChatPlaybackAudioMode();
      if (ended) return;
      quietenVideos();
      sound = voice === 'device' ? playOnPhone(language) : playSample(voice, language);
      await sound.done;
    } catch {
      if (!ended) onProblem(t.sampleFailed);
    }
    end();
  };

  const label = playing ? t.stopPlay : t.play;
  return (
    <TouchableOpacity
      style={styles.button}
      onPress={() => {
        void toggle();
      }}
      accessibilityRole="button"
      accessibilityLabel={`${label}: ${name}`}
      hitSlop={4}
    >
      {playing ? <ActivityIndicator style={styles.ring} size={34} color={colors.primary} /> : null}
      <Icon name={playing ? 'stop' : 'play-arrow'} size={22} color={colors.primary} />
    </TouchableOpacity>
  );
};

const styles = StyleSheet.create({
  button: { width: 44, height: 44, alignItems: 'center', justifyContent: 'center' },
  ring: { position: 'absolute' },
});

export default SampleButton;
