import { useSyncExternalStore } from 'react';

// What is known about the Personal AI of the signed-in account. Filled by
// assistantState.ts; kept apart from it so that the prompt and speech code do
// not pull in the network.
export type AssistantProfile = {
  name: string;
  callMe: string;
  language: 'bn' | 'en' | 'both';
  style: 'friendly' | 'professional' | 'short';
  setupDone: boolean;
};
export type AssistantState = {
  allowed: boolean;
  loaded: boolean;
  voiceEnabled: boolean;
  assistant: AssistantProfile;
  /** choice: device | ready:<id> | mine | connect:<profile> */
  voice: { choice: string; label: string; note: string };
};
export const NONE: AssistantState = {
  allowed: false,
  loaded: false,
  voiceEnabled: false,
  assistant: { name: '', callMe: '', language: 'both', style: 'friendly', setupDone: true },
  voice: { choice: 'device', label: '', note: '' },
};

let state = NONE;
const listeners = new Set<() => void>();

export const getAssistant = () => state;
export const setAssistant = (next: AssistantState) => {
  state = next;
  listeners.forEach(listener => listener());
};
export const onAssistantChange = (listener: () => void) => {
  listeners.add(listener);
  return () => {
    listeners.delete(listener);
  };
};
export const useAssistant = () => useSyncExternalStore(onAssistantChange, getAssistant, getAssistant);
