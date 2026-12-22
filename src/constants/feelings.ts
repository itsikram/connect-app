// The feelings a post can carry: CreatePost offers them, posts show them.
export const FEELINGS: { label: string; value: string; emoji?: string }[] = [
  { label: 'None', value: '' },
  { label: 'Happy', value: 'happy', emoji: '😊' },
  { label: 'Sad', value: 'sad', emoji: '😢' },
  { label: 'Excited', value: 'excited', emoji: '🤩' },
  { label: 'Angry', value: 'angry', emoji: '😡' },
  { label: 'Blessed', value: 'blessed', emoji: '🙏' },
  { label: 'Loved', value: 'loved', emoji: '❤️' },
  { label: 'Grateful', value: 'grateful', emoji: '🥰' },
  { label: 'Bored', value: 'bored', emoji: '🥱' },
  { label: 'Tired', value: 'tired', emoji: '😴' },
  { label: 'Calm', value: 'calm', emoji: '😌' },
  { label: 'Confident', value: 'confident', emoji: '😎' },
  { label: 'Curious', value: 'curious', emoji: '🤔' },
  { label: 'Hopeful', value: 'hopeful', emoji: '🌟' },
  { label: 'Proud', value: 'proud', emoji: '🦁' },
  { label: 'Relaxed', value: 'relaxed', emoji: '😊' },
  { label: 'Silly', value: 'silly', emoji: '🤪' },
  { label: 'Surprised', value: 'surprised', emoji: '😮' },
  { label: 'Worried', value: 'worried', emoji: '😟' },
  { label: 'Motivated', value: 'motivated', emoji: '💪' },
];

/** The feeling as a post shows it ("🥰 Grateful"); a typed-in feeling as it is. */
export const feelingText = (value?: string) => {
  const raw = String(value || '').trim();
  const known = FEELINGS.find(f => f.value && f.value === raw.toLowerCase());
  return known ? `${known.emoji ? known.emoji + ' ' : ''}${known.label}` : raw;
};
