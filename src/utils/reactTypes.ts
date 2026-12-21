export const REACT_TYPES = ['like', 'love', 'haha', 'wow', 'sad', 'angry'] as const;

export type ReactType = (typeof REACT_TYPES)[number];

// Shown with ReactIcon (components/post/ReactIcons.tsx).
export const REACT_LIST: { key: ReactType; label: string }[] = [
  { key: 'like', label: 'Like' },
  { key: 'love', label: 'Love' },
  { key: 'haha', label: 'Haha' },
  { key: 'wow', label: 'Wow' },
  { key: 'sad', label: 'Sad' },
  { key: 'angry', label: 'Angry' },
];

export const getReactLabel = (type?: string) =>
  REACT_LIST.find((item) => item.key === String(type || '').toLowerCase())?.label || 'Like';

export const sameProfileId = (a: any, b: any) =>
  String(a?._id || a || '') === String(b?._id || b || '');

export const profileDisplayName = (profile: any) => {
  if (!profile) return 'User';
  const fromUser = [profile.user?.firstName, profile.user?.surname].filter(Boolean).join(' ').trim();
  return profile.fullName || profile.displayName || fromUser || 'User';
};

export const uniqueReactCount = (reacts: any[] = []) => {
  const seen = new Set<string>();
  reacts.forEach((react) => {
    const id = String(react?.profile?._id || react?.profile || '');
    if (id) seen.add(id);
  });
  return seen.size;
};
