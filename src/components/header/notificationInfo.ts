/** Icon, colour and label per notification type (same set as the website). */
type NotificationInfo = { icon: string; color: string; label: string };

// Shades of the Connect cyan, all dark enough for the white icon on top.
const CYAN = '#0790B0';
const DEEP = '#075F78';
const DARK = '#0A465A';

const INFO: Record<string, NotificationInfo> = {
  postComment: { icon: 'mode-comment', color: DEEP, label: 'Comment' },
  storyComment: { icon: 'mode-comment', color: DEEP, label: 'Story comment' },
  postCommentReply: { icon: 'reply', color: DEEP, label: 'Reply' },
  commentReply: { icon: 'reply', color: DEEP, label: 'Reply' },
  commentReact: { icon: 'thumb-up', color: CYAN, label: 'Reaction' },
  postReact: { icon: 'thumb-up', color: CYAN, label: 'Reaction' },
  storyReact: { icon: 'favorite', color: DEEP, label: 'Story reaction' },
  connectReq: { icon: 'person-add', color: CYAN, label: 'Connect request' },
  connectReqAccept: { icon: 'how-to-reg', color: CYAN, label: 'Connect' },
  message: { icon: 'chat-bubble', color: CYAN, label: 'Message' },
  ludo_invite: { icon: 'casino', color: DARK, label: 'Ludo invite' },
  chess_invite: { icon: 'extension', color: DARK, label: 'Chess invite' },
  carrom_invite: { icon: 'carrom', color: DARK, label: 'Carrom invite' },
  police_invite: { icon: 'security', color: DARK, label: 'Chor Police invite' },
  callbreak_invite: { icon: 'content-copy', color: DARK, label: 'Call Break invite' },
  pool_invite: { icon: 'sports', color: DARK, label: 'Pool invite' },
};
const GENERAL: NotificationInfo = { icon: 'notifications', color: DARK, label: 'Update' };

export function getNotificationInfo(notification: any): NotificationInfo & { avatar: string; react: string } {
  const data =
    notification?.data && typeof notification.data === 'object' ? notification.data : {};
  const info = INFO[String(notification?.type || '')] || GENERAL;
  const avatar = String(data.senderProfilePic || notification?.icon || '');
  return {
    ...info,
    // The reaction itself (like, love...), drawn by ReactIcon.
    react: String(data.reactType || '').toLowerCase(),
    // The server also sends site paths such as /logo192.png, which are not photos.
    avatar: /^https?:\/\//i.test(avatar) ? avatar : '',
  };
}
