import { createSlice, createAsyncThunk, PayloadAction } from '@reduxjs/toolkit';
import { chatAPI } from '../lib/api';
import {
  applyRelationshipToContacts,
  type ConnectRequestMark,
  type RelationshipEvent,
} from '../lib/requestContacts';

interface ChatPerson {
  _id: string;
  fullName: string;
  profilePic: string;
  isActive: boolean;
  bio?: string;
  username?: string;
  nickname?: string;
  workPlaces?: any[];
  schools?: any[];
  blockedUsers?: string[];
  connects?: string[];
  connectReqs?: string[];
  following?: string[];
  user: string;
  createdAt: string;
  updatedAt: string;
  __v: number;
  coverPic?: string;
  displayName?: string;
  lastEmotion?: string;
  permanentAddress?: string;
  presentAddress?: string;
}

interface ChatMessage {
  _id: string;
  /** The name the sending phone gave it: the same over the local network and on the server. */
  tempId?: string;
  room: string;
  senderId: string;
  receiverId: string;
  message: string;
  attachment: string | boolean;
  reacts: any[];
  isSeen: boolean;
  timestamp: string;
  __v: number;
  // 'secure' rows only hold a placeholder; the content is never stored.
  messageType?: 'text' | 'call' | 'audio' | 'secure' | 'game';
  duration?: number;
  callType?: 'audio' | 'video';
  callEvent?: 'missed' | 'ended' | 'declined' | 'started';
  isEdited?: boolean;
  editedAt?: string | null;
}

interface Chat {
  person: ChatPerson;
  messages: ChatMessage[];
  /** Here because of a pending connect request, not connected yet. */
  request?: ConnectRequestMark;
  /** Accepted on this device since the app started. */
  connectedAt?: string;
}

interface ChatState {
  chats: Chat[];
  loading: boolean;
  error: string | null;
  unreadMessageCount: number;
  /** The load whose answer counts; an older, slower one is ignored. */
  latestLoad?: string | null;
}

const normalizeChats = (value: unknown): Chat[] => {
  if (!Array.isArray(value)) return [];
  return value
    .filter((chat): chat is Chat => !!chat && typeof chat === 'object')
    .map((chat) => ({
      ...chat,
      messages: Array.isArray(chat.messages) ? chat.messages : [],
    }));
};

const initialState: ChatState = {
  chats: [],
  loading: false,
  error: null,
  unreadMessageCount: 0,
};

// Create async thunk for fetching chat list
export const fetchChatList = createAsyncThunk(
  'chat/fetchChatList',
  async (profileId: string) => {
    const response = await chatAPI.getChatList(profileId);
    return response.data;
  }
);

const chatSlice = createSlice({
  name: 'chat',
  initialState,
  reducers: {
    clearChatList: (state) => {
      state.chats = [];
      state.loading = false;
      state.error = null;
      state.unreadMessageCount = 0;
    },
    // The list as this phone last saved it, until the server's is there.
    restoreChatList: (state, action: PayloadAction<unknown>) => {
      if (state.chats.length === 0) state.chats = normalizeChats(action.payload);
    },
    updateUnreadMessageCount: (state, action: PayloadAction<string>) => {
      // Calculate unread message count from all chats
      const currentUserId = action.payload;
      const totalUnread = state.chats.reduce((count, chat) => {
        const unreadInChat = (Array.isArray(chat.messages) ? chat.messages : []).filter(message =>
          !message.isSeen && message.receiverId === currentUserId
        ).length;
        return count + unreadInChat;
      }, 0);
      state.unreadMessageCount = totalUnread;
    },
    markMessagesAsRead: (state, action: PayloadAction<{chatId: string, currentUserId: string}>) => {
      // Mark messages as read for a specific chat
      const { chatId, currentUserId } = action.payload;
      const chat = state.chats.find(c => c.person._id === chatId);
      if (chat) {
        chat.messages.forEach(message => {
          if (message.receiverId === currentUserId) {
            message.isSeen = true;
          }
        });
      }
      // Recalculate unread count
      const totalUnread = state.chats.reduce((count, chat) => {
        const unreadInChat = (Array.isArray(chat.messages) ? chat.messages : []).filter(message =>
          !message.isSeen && message.receiverId === currentUserId
        ).length;
        return count + unreadInChat;
      }, 0);
      state.unreadMessageCount = totalUnread;
    },
    addNewMessage: (state, action: PayloadAction<{chatId: string, message: ChatMessage, currentUserId: string, person?: ChatPerson}>) => {
      const { chatId, message, currentUserId, person } = action.payload;
      let chatIndex = state.chats.findIndex(c => String(c.person._id) === String(chatId));
      if (chatIndex === -1) {
        // First message of a conversation the list doesn't have yet.
        if (!person?._id || String(person._id) !== String(chatId)) return;
        state.chats.unshift({ person, messages: [] });
        chatIndex = 0;
        // A list load that began before this message knows nothing of this
        // person; its answer would take the new row away again.
        if (state.latestLoad) {
          state.latestLoad = null;
          state.loading = false;
        }
      }
      const chat = state.chats[chatIndex];
      if (!Array.isArray(chat.messages)) chat.messages = [];
      if (chat.messages.some(m => String(m._id) === String(message._id))) {
        return;
      }
      // It came over the local network before; this is the server's copy.
      const before = message.tempId ? chat.messages.find(m => m.tempId === message.tempId) : undefined;
      if (before) {
        before._id = message._id;
        return;
      }
      chat.messages.unshift(message);
      if (chatIndex > 0) {
        state.chats.splice(chatIndex, 1);
        state.chats.unshift(chat);
      }
      if (!message.isSeen && String(message.receiverId) === String(currentUserId)) {
        state.unreadMessageCount += 1;
      }
    },
    // A `messageEdited` socket event: new text wherever the chat list holds
    // that message. Never reorders conversations.
    editChatMessage: (
      state,
      action: PayloadAction<{
        messageId: string;
        message: string;
        isEdited?: boolean;
        editedAt?: string | null;
        // An unlocked secure message: what kind of message it is from now on.
        messageType?: string;
        attachment?: string | null;
      }>,
    ) => {
      const { messageId, message, isEdited = true, editedAt, messageType, attachment } = action.payload || ({} as any);
      if (!messageId || typeof message !== 'string') return;
      state.chats.forEach(chat => {
        (Array.isArray(chat.messages) ? chat.messages : []).forEach(chatMessage => {
          if (String(chatMessage?._id) !== String(messageId)) return;
          chatMessage.message = message;
          chatMessage.isEdited = isEdited;
          if (editedAt !== undefined) chatMessage.editedAt = editedAt;
          if (messageType && messageType !== chatMessage.messageType) {
            Object.assign(chatMessage, { messageType, attachment: attachment || undefined });
          }
        });
      });
    },
    // A connect request sent, received, answered or taken back: the row changes
    // at once. A load that began before it knows nothing of it.
    applyRelationship: (state, action: PayloadAction<{ event: RelationshipEvent; myId: string }>) => {
      const { event, myId } = action.payload;
      state.chats = applyRelationshipToContacts(state.chats as any[], event, myId) as Chat[];
      state.latestLoad = null;
    },
    removeConversation: (state, action: PayloadAction<{ connectId: string; currentUserId: string }>) => {
      const { connectId, currentUserId } = action.payload;
      const before = state.chats.length;
      state.chats = state.chats.filter(chat => String(chat.person._id) !== String(connectId));
      // A list load that began before this would bring the row back.
      if (state.chats.length !== before && state.latestLoad) {
        state.latestLoad = null;
        state.loading = false;
      }
      state.unreadMessageCount = state.chats.reduce((count, chat) => {
        return count + (Array.isArray(chat.messages) ? chat.messages : []).filter(message =>
          !message.isSeen && String(message.receiverId) === String(currentUserId),
        ).length;
      }, 0);
    },
    // The messages are gone, the person stays in the list.
    clearConversation: (state, action: PayloadAction<{ connectId: string; currentUserId: string }>) => {
      const { connectId, currentUserId } = action.payload;
      const chat = state.chats.find(c => String(c.person._id) === String(connectId));
      if (!chat || !Array.isArray(chat.messages) || chat.messages.length === 0) return;
      chat.messages = [];
      // A list load that began before this would bring the messages back.
      if (state.latestLoad) {
        state.latestLoad = null;
        state.loading = false;
      }
      state.unreadMessageCount = state.chats.reduce((count, c) => {
        return count + (Array.isArray(c.messages) ? c.messages : []).filter(message =>
          !message.isSeen && String(message.receiverId) === String(currentUserId),
        ).length;
      }, 0);
    },
  },
  extraReducers: (builder) => {
    builder
      .addCase(fetchChatList.pending, (state, action) => {
        state.loading = true;
        state.error = null;
        state.latestLoad = action.meta.requestId;
      })
      .addCase(fetchChatList.fulfilled, (state, action) => {
        if (state.latestLoad !== action.meta.requestId) return;
        state.loading = false;
        // Someone just accepted keeps their place until there is a message.
        const connectedAt = new Map(
          state.chats.filter(chat => chat.connectedAt).map(chat => [String(chat.person._id), chat.connectedAt]),
        );
        state.chats = normalizeChats(action.payload).map(chat => {
          const since = !chat.request && connectedAt.get(String(chat.person?._id));
          return since ? { ...chat, connectedAt: since } : chat;
        });
        state.error = null;
        // Calculate unread message count after fetching chats
        // Note: We'll need to call updateUnreadMessageCount separately with current user ID
      })
      .addCase(fetchChatList.rejected, (state, action) => {
        if (state.latestLoad !== action.meta.requestId) return;
        state.loading = false;
        state.error = action.error.message || 'Failed to fetch chat list';
      });
  },
});

export const { 
  clearChatList, 
  restoreChatList,
  updateUnreadMessageCount, 
  markMessagesAsRead, 
  addNewMessage,
  editChatMessage,
  applyRelationship,
  removeConversation,
  clearConversation,
} = chatSlice.actions;
export default chatSlice.reducer; 