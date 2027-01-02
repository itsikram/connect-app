/// <reference types="jest" />

// expo-speech: each utterance "plays" until finished by the test (or stopped).
const mockUtterances: Array<{
  text: string;
  options: { onDone?: () => void; onStopped?: () => void };
}> = [];
jest.mock('expo-speech', () => ({
  speak: jest.fn((text: string, options: any) => {
    mockUtterances.push({ text, options });
  }),
  stop: jest.fn(async () => {
    const playing = mockUtterances.splice(0);
    playing.forEach(item => item.options.onStopped?.());
  }),
  getAvailableVoicesAsync: jest.fn(async () => []),
}));

let mockCallBusy = false;
jest.mock('../src/lib/callSession', () => ({
  isCallBusy: () => mockCallBusy,
}));

// Without the Personal AI: the phone voice only (see assistantVoice.test.ts).
jest.mock('../src/lib/avCompat', () => ({ quietenVideos: () => {}, restoreVideos: () => {} }));
jest.mock('../src/lib/api', () => ({ __esModule: true, default: {} }));
jest.mock('expo-file-system', () => ({}));
jest.mock('@react-native-async-storage/async-storage', () => ({}));

import * as Speech from 'expo-speech';
import {
  createAgentSpeechController,
  stopAllAgentSpeech,
} from '../src/services/agentSpeechService';
import { isAgentSpeaking, resetAgentEcho } from '../src/services/agentEcho';

const flush = async () => {
  for (let i = 0; i < 25; i += 1) await Promise.resolve();
};
const finishCurrent = async () => {
  const current = mockUtterances.shift();
  current?.options.onDone?.();
  await flush();
};
const spokenTexts = () =>
  (Speech.speak as jest.Mock).mock.calls.map(([text]) => text);

describe('agent speech controller', () => {
  beforeEach(() => {
    mockUtterances.splice(0);
    mockCallBusy = false;
    resetAgentEcho();
    jest.clearAllMocks();
  });

  afterEach(async () => {
    await stopAllAgentSpeech();
  });

  it('speaks a streaming reply in whole sentences, never half words', async () => {
    const speaker = createAgentSpeechController('en-US');
    speaker.update('Got it. I’m tak');
    await flush();
    expect(spokenTexts()).toEqual(['Got it.']);
    speaker.update('Got it. I’m taking care of that now. Open');
    await finishCurrent();
    expect(spokenTexts()).toEqual(['Got it.', 'I’m taking care of that now.']);
    // The end of the reply is flushed even without a full stop.
    speaker.update('Got it. I’m taking care of that now. Opening chat');
    const done = speaker.finish();
    await finishCurrent();
    await finishCurrent();
    await done;
    expect(spokenTexts()).toEqual([
      'Got it.',
      'I’m taking care of that now.',
      'Opening chat',
    ]);
  });

  it('does not cut off other app speech when an idle agent stops', async () => {
    const speaker = createAgentSpeechController('en-US');
    await speaker.stop();
    await stopAllAgentSpeech();
    expect(Speech.stop).not.toHaveBeenCalled();
  });

  it('stops its own speech and stays silent for text that streams in later', async () => {
    const speaker = createAgentSpeechController('en-US');
    speaker.update('Hello there. ');
    await flush();
    expect(isAgentSpeaking()).toBe(true);
    await stopAllAgentSpeech();
    expect(Speech.stop).toHaveBeenCalledTimes(1);
    expect(isAgentSpeaking()).toBe(false);
    speaker.update('Hello there. More words arrive. ');
    await speaker.finish();
    await flush();
    expect(spokenTexts()).toEqual(['Hello there.']);
  });

  it('never talks over a call', async () => {
    mockCallBusy = true;
    const speaker = createAgentSpeechController('en-US');
    speaker.update('Calling Rahim now.');
    await speaker.finish();
    expect(Speech.speak).not.toHaveBeenCalled();
  });
});
