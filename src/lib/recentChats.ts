import AsyncStorage from '@react-native-async-storage/async-storage';
import { chatAPI } from './api';

// The Messages screen saves its list under this name (screens/Message.tsx).
const savedKey = (profileId: string) => `chat_list_${profileId}`;

const peopleOf = (chats: any): any[] =>
  (Array.isArray(chats) ? chats : []).map(chat => chat?.person).filter(person => person?._id);

/** People of the latest chats, as this phone last saw them. No internet needed. */
export async function savedChatPeople(profileId: string): Promise<any[]> {
  try {
    const saved = await AsyncStorage.getItem(savedKey(profileId));
    return saved ? peopleOf(JSON.parse(saved)?.chatList) : [];
  } catch {
    return [];
  }
}

/** The same from the server, or none when it cannot be reached. */
export async function latestChatPeople(profileId: string): Promise<any[]> {
  try {
    return peopleOf((await chatAPI.getChatList(profileId)).data);
  } catch {
    return [];
  }
}
