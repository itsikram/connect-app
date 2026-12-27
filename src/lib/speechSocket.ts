// The live transcription server (/ws/speech). The login token goes in a header:
// a web address ends up in the log files of every server on the way.
import config from './config';

export type SpeechServer = { url: string; headers: { Authorization?: string } };

export const speechServer = (token: string): SpeechServer => {
  const url = new URL(String(config.SOCKET_BASE_URL || '').replace(/\/+$/, ''));
  url.protocol = url.protocol === 'https:' ? 'wss:' : 'ws:';
  url.pathname = '/ws/speech';
  const cleanToken = String(token || '').replace(/^Bearer\s+/i, '');
  return { url: url.toString(), headers: cleanToken ? { Authorization: cleanToken } : {} };
};

/** React Native's WebSocket takes headers as a third argument. */
export const connectToSpeech = ({ url, headers }: SpeechServer): WebSocket =>
  new (WebSocket as any)(url, undefined, { headers });
