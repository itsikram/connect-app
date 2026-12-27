import { DeviceEventEmitter } from 'react-native';
import type { AgentSpeechLanguage } from '../services/agentSpeechService';

/**
 * The app has ONE AI agent, mounted in App.tsx. Screens open it through here
 * instead of mounting their own copy: two agents shared one microphone, and
 * the hidden (minimized) one cut the microphone of the one on screen, which
 * on iPhone went on saying "Listening…" without hearing anything.
 */
const OPEN_AI_AGENT = 'connect:open-ai-agent';

/** Opens the agent; with a language it starts listening in it at once. */
export const openAiAgent = (voiceLanguage: AgentSpeechLanguage | null = null) => {
  DeviceEventEmitter.emit(OPEN_AI_AGENT, voiceLanguage);
};

export const onOpenAiAgent = (
  handler: (voiceLanguage: AgentSpeechLanguage | null) => void,
) => {
  const subscription = DeviceEventEmitter.addListener(
    OPEN_AI_AGENT,
    (voiceLanguage?: AgentSpeechLanguage | null) =>
      handler(voiceLanguage || null),
  );
  return () => subscription.remove();
};
