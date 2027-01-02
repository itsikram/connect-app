import AsyncStorage from '@react-native-async-storage/async-storage';
import api from '../lib/api';
import type { Memory } from './assistantRules';
import {
  getAssistant,
  NONE,
  setAssistant as set,
  type AssistantProfile,
} from './assistantStore';

export { getAssistant, onAssistantChange, useAssistant } from './assistantStore';
export type { AssistantProfile, AssistantState } from './assistantStore';

/*
 * The Personal AI of the signed-in account: whether it has one, its name,
 * style and voice. Everything is kept on the server; only "this account has
 * one" and its name stay on the phone, for the time without internet.
 */
const KEPT_KEY = 'connect_assistant'; // { account, name }
const ASK_AGAIN_MS = 5 * 60 * 1000;

export type VoicePerson = { id: string; name: string; username: string; profilePic: string };
export type VoiceList = {
  ready: { id: string; name: string; about: string }[];
  mine: { createdAt: string } | null;
  connects: VoicePerson[];
  allowed: VoicePerson[];
  charactersToday: number;
  charactersPerDay: number;
};
export type Reading = {
  id: string;
  language: 'bn' | 'en';
  paragraphs: string[];
  sentence: string;
  minSeconds: number;
  maxSeconds: number;
};

let account = '';
let askedAt = 0;

const readKept = async (): Promise<{ account?: string; name?: string }> => {
  try {
    return JSON.parse((await AsyncStorage.getItem(KEPT_KEY)) || '{}') || {};
  } catch {
    return {};
  }
};
const keep = (value: object | null) =>
  (value ? AsyncStorage.setItem(KEPT_KEY, JSON.stringify(value)) : AsyncStorage.removeItem(KEPT_KEY)).catch(() => {});

const apply = (asked: string, data: any) => {
  if (asked !== account || typeof data?.allowed !== 'boolean') return;
  askedAt = Date.now();
  void keep(data.allowed ? { account, name: data.assistant?.name || '' } : null);
  set({ ...NONE, ...data, loaded: true });
};

export const refreshAssistant = async ({ again = true } = {}) => {
  const asked = account;
  if (!asked || (!again && Date.now() - askedAt < ASK_AGAIN_MS)) return getAssistant();
  askedAt = Date.now();
  try {
    apply(asked, (await api.get('/assistant')).data);
  } catch {
    if (asked === account) askedAt = 0;
  }
  return getAssistant();
};

/** Called with the signed-in profile, and "" when signed out. */
export const setAssistantAccount = async (id?: string) => {
  const next = String(id || '');
  if (next === account) return;
  account = next;
  set(NONE);
  if (!next) return;
  void refreshAssistant();
  const kept = await readKept();
  if (account === next && !getAssistant().loaded && kept.account === next) {
    set({ ...NONE, allowed: true, assistant: { ...NONE.assistant, name: String(kept.name || '') } });
  }
};

/** Runs a request that answers with the new state. */
const change = async (request: Promise<{ data: any }>) => {
  const asked = account;
  const { data } = await request;
  apply(asked, data);
  return data;
};
export const saveAssistant = (patch: Partial<AssistantProfile> & { voice?: string }) => change(api.put('/assistant', patch));
export const clearVoiceNote = () => {
  set({ ...getAssistant(), voice: { ...getAssistant().voice, note: '' } });
  return api.delete('/assistant/voice-note').catch(() => {});
};

export const listMemories = async (): Promise<{ memories: Memory[]; max: number }> => (await api.get('/assistant/memories')).data;
export const findMemories = async (query: string): Promise<{ memories: Memory[]; total: number }> =>
  (await api.post('/assistant/recall', { query })).data;
export const rememberThis = async (memory: {
  text: string;
  topic?: string;
  replaces?: string;
}): Promise<{ memory: Memory; replaced: boolean }> => (await api.post('/assistant/memories', memory)).data;
export const changeMemory = async (id: string, patch: { text?: string; pinned?: boolean }): Promise<Memory> =>
  (await api.put(`/assistant/memories/${id}`, patch)).data.memory;
export const forgetMemory = async (id: string): Promise<Memory> => (await api.delete(`/assistant/memories/${id}`)).data.memory;
export const forgetEverything = async () => (await api.delete('/assistant/memories')).data;

export const listVoices = async (): Promise<VoiceList> => (await api.get('/assistant/voices')).data;
export const startReading = async (language: 'bn' | 'en'): Promise<Reading> =>
  (await api.post('/assistant/voices/reading', { language })).data;
export const sendRecording = (reading: string, uri: string) => {
  const form = new FormData();
  form.append('consent', 'yes');
  form.append('reading', reading);
  form.append('recording', { uri, name: 'voice.m4a', type: 'audio/mp4' } as any);
  return change(api.post('/assistant/voices/mine', form, { timeout: 150000, headers: { 'Content-Type': 'multipart/form-data' } }));
};
export const deleteMyVoice = () => change(api.delete('/assistant/voices/mine'));
export const allowPerson = async (id: string, allow: boolean): Promise<VoicePerson[]> =>
  (await (allow ? api.put(`/assistant/voices/people/${id}`) : api.delete(`/assistant/voices/people/${id}`))).data.allowed;

const goneListeners = new Set<() => void>();
/** The voice in use was taken back or deleted, maybe while it speaks. */
export const onVoiceGone = (listener: () => void) => {
  goneListeners.add(listener);
  return () => {
    goneListeners.delete(listener);
  };
};
export const voiceIsGone = () => {
  set({ ...getAssistant(), voice: { choice: 'device', label: '', note: 'voice_gone' } });
  goneListeners.forEach(listener => listener());
  void refreshAssistant();
};
