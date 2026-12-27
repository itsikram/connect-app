/// <reference types="jest" />

import {
  SESSION_IDLE_MS,
  currentSessionMessages,
  decideSessionChange,
  splitNewTopicRequest,
} from '../src/services/agentSession';
import type { AgentMessage } from '../src/types/aiAgent';

const NOW = Date.parse('2026-12-27T10:00:00.000Z');
let counter = 0;
const say = (
  type: AgentMessage['type'],
  content: string,
  extra: Partial<AgentMessage> = {},
): AgentMessage => ({
  id: `m${(counter += 1)}`,
  type,
  content,
  timestamp: new Date(NOW - 60_000).toISOString(),
  ...extra,
});
const decide = (text: string, session: AgentMessage[], extra = {}) =>
  decideSessionChange({ text, session, now: NOW, ...extra });

const weather = [
  say('agent', 'Hello! How can I help?'),
  say('user', 'What is the weather in Dhaka today?'),
  say('agent', 'It is sunny in Dhaka, about 28 degrees.'),
];

describe('agent sessions', () => {
  it('keeps the session for follow-ups', () => {
    expect(decide('And in Chittagong?', weather)).toBeNull();
    expect(decide('Will it rain there tomorrow?', weather)).toBeNull();
    expect(decide('What about the weather on Friday?', weather)).toBeNull();
    expect(decide('why?', weather)).toBeNull();
    expect(decide('thanks', weather)).toBeNull();
    expect(decide('Dhaka weather for the weekend please', weather)).toBeNull();
  });

  it('starts a new session for an unrelated request', () => {
    expect(decide('Write a poem about my mother', weather)).toBe('topic');
    expect(decide('How do I cook biryani at home?', weather)).toBe('topic');
    expect(decide('বিরিয়ানি রান্না করার নিয়ম বলো', weather)).toBe('topic');
  });

  it('follows Bangla follow-ups and related words', () => {
    const session = [
      say('user', 'ঢাকার আবহাওয়া কেমন আজ?'),
      say('agent', 'ঢাকায় আজ রোদ, প্রায় ২৮ ডিগ্রি।'),
    ];
    expect(decide('আর চট্টগ্রামে কেমন?', session)).toBeNull();
    expect(decide('কাল আবহাওয়ার অবস্থা কী হবে বলো', session)).toBeNull();
    expect(decide('আমার মাকে নিয়ে কবিতা লেখো', session)).toBe('topic');
  });

  it('never cuts an answer to the agent off from its question', () => {
    const asked = [
      say('user', 'Send a message to Rahim'),
      say('agent', 'What should the message say?'),
    ];
    expect(decide('Dinner is ready, come home soon', asked)).toBeNull();
    expect(
      decide('Dinner is ready, come home soon', weather, {
        awaitingAnswer: true,
      }),
    ).toBeNull();
  });

  it('starts a new session after a long pause', () => {
    const old = weather.map(item => ({
      ...item,
      timestamp: new Date(NOW - SESSION_IDLE_MS - 1000).toISOString(),
    }));
    expect(decide('And in Chittagong?', old)).toBe('idle');
  });

  it('does nothing before the first request', () => {
    expect(decide('Write a poem', [say('agent', 'Hello!')])).toBeNull();
  });

  it('understands being asked for a new topic', () => {
    expect(splitNewTopicRequest('New topic')).toEqual({ asked: true, rest: '' });
    expect(splitNewTopicRequest("Let's start a new chat.")).toEqual({
      asked: true,
      rest: '',
    });
    expect(splitNewTopicRequest('new topic: tell me a joke')).toEqual({
      asked: true,
      rest: 'tell me a joke',
    });
    expect(splitNewTopicRequest('নতুন বিষয়')).toEqual({ asked: true, rest: '' });
    expect(splitNewTopicRequest('অন্য প্রসঙ্গে আসি').asked).toBe(true);
    expect(splitNewTopicRequest('আচ্ছা, নতুন টপিক শুরু করো').asked).toBe(true);
    expect(splitNewTopicRequest('Open my new topics list').asked).toBe(false);
    expect(splitNewTopicRequest('Post a new topic in the group').asked).toBe(false);
    expect(decide('start over', weather)).toBe('asked');
  });

  it('gives only the messages of the current session', () => {
    const opener = say('user', 'Write a poem', { newSession: true });
    const all = [...weather, opener, say('agent', 'Roses are red')];
    expect(currentSessionMessages(all).map(item => item.content)).toEqual([
      'Write a poem',
      'Roses are red',
    ]);
    expect(currentSessionMessages(weather)).toHaveLength(3);
  });
});
