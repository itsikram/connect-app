import { createSlice, createAsyncThunk, PayloadAction } from '@reduxjs/toolkit';
import { chatAPI } from '../lib/api';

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
  messageType?: 'text' | 'call' | 'audio' | 'secure';
  duration?: number;
  callType?: 'audio' | 'video';
  callEvent?: 'missed' | 'ended' | 'declined' | 'started';
  isEdited?: boolean;
  editedAt?: string | null;
}

interface Chat {
  person: ChatPerson;
  messages: ChatMessage[];
}

interface ChatState {
  chats: Chat[];
  loading: boolean;
  error: string | null;
  unreadMessageCount: number;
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
      }
      const chat = state.chats[chatIndex];
      if (!Array.isArray(chat.messages)) chat.messages = [];
      if (chat.messages.some(m => String(m._id) === String(message._id))) {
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
      action: PayloadAction<{ messageId: string; message: string; isEdited?: boolean; editedAt?: string | null }>,
    ) => {
      const { messageId, message, isEdited = true, editedAt } = action.payload || ({} as any);
      if (!messageId || typeof message !== 'string') return;
      state.chats.forEach(chat => {
        (Array.isArray(chat.messages) ? chat.messages : []).forEach(chatMessage => {
          if (String(chatMessage?._id) !== String(messageId)) return;
          chatMessage.message = message;
          chatMessage.isEdited = isEdited;
          if (editedAt !== undefined) chatMessage.editedAt = editedAt;
        });
      });
    },
    removeConversation: (state, action: PayloadAction<{ connectId: string; currentUserId: string }>) => {
      const { connectId, currentUserId } = action.payload;
      state.chats = state.chats.filter(chat => String(chat.person._id) !== String(connectId));
      state.unreadMessageCount = state.chats.reduce((count, chat) => {
        return count + (Array.isArray(chat.messages) ? chat.messages : []).filter(message =>
          !message.isSeen && String(message.receiverId) === String(currentUserId),
        ).length;
      }, 0);
    },
  },
  extraReducers: (builder) => {
    builder
      .addCase(fetchChatList.pending, (state) => {
        state.loading = true;
        state.error = null;
      })
      .addCase(fetchChatList.fulfilled, (state, action: PayloadAction<Chat[]>) => {
        state.loading = false;
        state.chats = normalizeChats(action.payload);
        state.error = null;
        // Calculate unread message count after fetching chats
        // Note: We'll need to call updateUnreadMessageCount separately with current user ID
      })
      .addCase(fetchChatList.rejected, (state, action) => {
        state.loading = false;
        state.error = action.error.message || 'Failed to fetch chat list';
      });
  },
});

export const { 
  clearChatList, 
  updateUnreadMessageCount, 
  markMessagesAsRead, 
  addNewMessage,
  editChatMessage,
  removeConversation,
} = chatSlice.actions;
export default chatSlice.reducer; 