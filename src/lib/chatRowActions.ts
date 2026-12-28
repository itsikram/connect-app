import AsyncStorage from '@react-native-async-storage/async-storage';
import { chatAPI, connectAPI } from './api';
import { clearConversation, removeConversation } from '../reducers/chatReducer';
import { updateProfileField } from '../reducers/profileReducer';

/** What a row of the message list can do to its person. */
export type ChatRowAction = 'clear' | 'delete' | 'block' | 'unblock';

type ActionText = {
  label: string;
  /** MaterialIcons name (drawn by the Connect icon set). */
  icon: string;
  destructive?: boolean;
  /** Asked before it runs; without it the action runs at once. */
  confirm?: {
    title: (name: string) => string;
    text: (name: string, hasMessages?: boolean) => string;
    button: string;
  };
  done: (name: string) => string;
  failed: string;
};

export const CHAT_ROW_ACTIONS: Record<ChatRowAction, ActionText> = {
  clear: {
    label: 'Clear conversation',
    icon: 'cleaning-services',
    confirm: {
      title: name => `Clear conversation with ${name}?`,
      text: name =>
        `Every message is deleted for both of you and can't be brought back. ${name} stays in your list.`,
      button: 'Clear',
    },
    done: name => `Conversation with ${name} cleared`,
    failed: 'Unable to clear this conversation.',
  },
  delete: {
    label: 'Delete chat',
    icon: 'delete-outline',
    destructive: true,
    confirm: {
      title: name => `Delete chat with ${name}?`,
      // Without messages there is nothing to lose: only the row goes.
      text: (name, hasMessages = true) =>
        hasMessages
          ? `Every message is deleted for both of you and can't be brought back. ${name} leaves your message list until one of you writes again.`
          : `${name} leaves your message list until one of you writes again.`,
      button: 'Delete',
    },
    done: name => `Chat with ${name} deleted`,
    failed: 'Unable to delete this chat.',
  },
  block: {
    label: 'Block',
    icon: 'block',
    destructive: true,
    confirm: {
      title: name => `Block ${name}?`,
      text: name =>
        `${name} can no longer message or call you. You can unblock them from this menu at any time.`,
      button: 'Block',
    },
    done: name => `${name} is blocked`,
    failed: 'Unable to block this person.',
  },
  unblock: {
    label: 'Unblock',
    icon: 'lock-open',
    done: name => `${name} is unblocked`,
    failed: 'Unable to unblock this person.',
  },
};

/** The choices of one row, in the order they are shown. */
export const chatRowActionsFor = ({
  hasMessages,
  blocked,
}: {
  hasMessages: boolean;
  blocked: boolean;
}): ChatRowAction[] => [
  ...(hasMessages ? (['clear'] as ChatRowAction[]) : []),
  'delete',
  blocked ? 'unblock' : 'block',
];

const idOf = (value: any) => String(value?._id || value || '');

export const listHasId = (list: any, id: any) => {
  const target = idOf(id);
  if (!target || !Array.isArray(list)) return false;
  return list.some(item => idOf(item) === target);
};

/** My blocked list with this person added or taken out (same list if nothing changes). */
export const withBlocked = (list: any, id: any, blocked: boolean): any[] => {
  const current = Array.isArray(list) ? list : [];
  const has = listHasId(current, id);
  if (has === blocked) return current;
  return blocked
    ? [...current, idOf(id)]
    : current.filter(item => idOf(item) !== idOf(id));
};

/** Where the chat screen keeps a conversation's messages on the phone. */
export const messagesStorageKey = (profileId: string, connectId: string) =>
  `@chat_messages_${[String(profileId), String(connectId)].sort().join('_')}`;

/** The chat screen paints its stored messages first: a deleted chat's must go. */
const forgotten = new Set<(connectId: string) => void>();
/** For other places that keep messages of a chat (lib/lan). */
export const onChatForgotten = (tell: (connectId: string) => void) => void forgotten.add(tell);

export const forgetStoredMessages = async (profileId: string, connectId: string) => {
  forgotten.forEach(tell => tell(connectId));
  try {
    await AsyncStorage.removeItem(messagesStorageKey(profileId, connectId));
  } catch (error) {
    console.warn('Could not clear stored messages:', error);
  }
};

export const chatRowError = (error: any, kind: ChatRowAction) =>
  error?.response?.data?.message || CHAT_ROW_ACTIONS[kind].failed;

/**
 * Runs one row action on the server, then in the list and on the phone.
 * Throws when the server refuses; nothing is changed here in that case.
 */
export async function runChatRowAction({
  kind,
  personId,
  myId,
  blockedUsers,
  dispatch,
}: {
  kind: ChatRowAction;
  personId: string;
  myId: string;
  blockedUsers?: any[];
  dispatch: (action: any) => any;
}): Promise<void> {
  const connectId = String(personId || '');
  const profileId = String(myId || '');
  if (!connectId || !profileId) throw new Error('Not signed in');

  if (kind === 'block' || kind === 'unblock') {
    const blocked = kind === 'block';
    await (blocked
      ? connectAPI.blockUser(connectId)
      : connectAPI.unblockUser(connectId));
    const next = withBlocked(blockedUsers, connectId, blocked);
    if (next !== blockedUsers) {
      dispatch(updateProfileField({ field: 'blockedUsers', value: next }));
    }
    return;
  }

  const response = await chatAPI.deleteConversation(
    profileId,
    connectId,
    kind === 'delete',
  );
  // Only the server knows whether the person really left the list: an older
  // one deletes the messages and ignores `hide`. The row then stays, emptied,
  // as the next load would show it.
  const hide = kind === 'delete' && response?.data?.hidden === true;
  dispatch(
    (hide ? removeConversation : clearConversation)({
      connectId,
      currentUserId: profileId,
    }),
  );
  await forgetStoredMessages(profileId, connectId);
}
