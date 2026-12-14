/** Icon, colour and label per notification type (same set as the website). */
type NotificationInfo = { icon: string; color: string; label: string };

const BLUE = '#0790B0';
const GREEN = '#2EA44F';
const RED = '#F33E58';
const YELLOW = '#E0A100';
const PURPLE = '#8B5CF6';

const INFO: Record<string, NotificationInfo> = {
  postComment: { icon: 'mode-comment', color: GREEN, label: 'Comment' },
  storyComment: { icon: 'mode-comment', color: GREEN, label: 'Story comment' },
  postCommentReply: { icon: 'reply', color: GREEN, label: 'Reply' },
  commentReply: { icon: 'reply', color: GREEN, label: 'Reply' },
  commentReact: { icon: 'thumb-up', color: BLUE, label: 'Reaction' },
  postReact: { icon: 'thumb-up', color: BLUE, label: 'Reaction' },
  storyReact: { icon: 'favorite', color: RED, label: 'Story reaction' },
  connectReq: { icon: 'person-add', color: BLUE, label: 'Connect request' },
  connectReqAccept: { icon: 'how-to-reg', color: BLUE, label: 'Connect' },
  message: { icon: 'chat-bubble', color: BLUE, label: 'Message' },
  ludo_invite: { icon: 'casino', color: PURPLE, label: 'Ludo invite' },
  chess_invite: { icon: 'extension', color: GREEN, label: 'Chess invite' },
};
const GENERAL: NotificationInfo = { icon: 'notifications', color: YELLOW, label: 'Update' };

const REACTION_ICONS: Record<string, { icon: string; color: string }> = {
  like: { icon: 'thumb-up', color: BLUE },
  love: { icon: 'favorite', color: RED },
  haha: { icon: 'sentiment-very-satisfied', color: YELLOW },
  wow: { icon: 'sentiment-satisfied', color: YELLOW },
  sad: { icon: 'sentiment-dissatisfied', color: YELLOW },
  angry: { icon: 'sentiment-very-dissatisfied', color: '#E9710F' },
};

export function getNotificationInfo(notification: any): NotificationInfo & { avatar: string } {
  const data =
    notification?.data && typeof notification.data === 'object' ? notification.data : {};
  const info = INFO[String(notification?.type || '')] || GENERAL;
  const reaction = REACTION_ICONS[String(data.reactType || '').toLowerCase()];
  const avatar = String(data.senderProfilePic || notification?.icon || '');
  return {
    ...info,
    ...(reaction || null),
    // The server also sends site paths such as /logo192.png, which are not photos.
    avatar: /^https?:\/\//i.test(avatar) ? avatar : '',
  };
}
