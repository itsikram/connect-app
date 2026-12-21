// Sends something shared from another app to one or more chats. Uploads and
// messages go one after another, in order; what failed can be tried again
// without sending the rest twice (the server knows a message by its tempId).
import api from './api';
import { uploadChatFile } from './chatUpload';
import { fileKind, splitMessage } from './shareRules';
import type { SharedFile } from './shareIntent';

export type SharePerson = { _id: string; fullName?: string; profilePic?: string };

export type SendItem = {
  person: SharePerson;
  text: string;
  file?: SharedFile;
  tempId: string;
  state: 'waiting' | 'sending' | 'sent' | 'failed';
  /** Upload progress, 0 to 1. */
  progress: number;
  attachment?: string;
  error?: string;
};

export const NO_INTERNET = 'No internet connection';

/** The messages a share becomes. A photo carries the text, as in the chat. */
export const shareMessages = (
  text: string,
  files: SharedFile[],
): Array<{ text: string; file?: SharedFile }> => {
  const messages: Array<{ text: string; file?: SharedFile }> = splitMessage(text).map(part => ({ text: part }));
  const rest = [...files];
  if (messages.length && rest.length && fileKind(rest[0]) === 'photo') {
    messages[messages.length - 1].file = rest.shift();
  }
  return [...messages, ...rest.map(file => ({ text: '', file }))];
};

export const createSendItems = (people: SharePerson[], text: string, files: SharedFile[]): SendItem[] => {
  const messages = shareMessages(text, files);
  const run = `share-${Date.now()}-${Math.random().toString(36).slice(2, 8)}`;
  return people.flatMap(person =>
    messages.map((message, index) => ({
      person,
      ...message,
      tempId: `${run}-${person._id}-${index}`,
      state: 'waiting' as const,
      progress: 0,
    })),
  );
};

const reasonOf = (error: any): string => {
  const data = error?.response?.data;
  if (!error?.response && (error?.code === 'ERR_NETWORK' || error?.message === 'Network Error')) return NO_INTERNET;
  if (error?.code === 'ECONNABORTED') return 'The connection is too slow. Try again.';
  if (error?.response?.status === 413) return data?.error || 'The file is too big';
  return data?.reason || data?.error || data?.message || error?.message || 'Could not send';
};

/**
 * Sends every item that is not sent yet. `onChange` gets a new list each time
 * something moves. Resolves with the final list; stops early when `signal`
 * is aborted or there is no internet.
 */
export async function sendItems(
  items: SendItem[],
  onChange: (items: SendItem[]) => void,
  signal: AbortSignal,
): Promise<SendItem[]> {
  let list = items.map(item => (item.state === 'sent' ? item : { ...item, state: 'waiting' as const, error: undefined }));
  const patch = (index: number, change: Partial<SendItem>) => {
    list = list.map((item, i) => (i === index ? { ...item, ...change } : item));
    onChange(list);
  };
  onChange(list);
  // A public link is good for every chat; a private Drive file is not.
  const links = new Map<string, string>();
  list.forEach(item => {
    if (item.file && /^https?:/i.test(item.attachment || '')) links.set(item.file.uri, item.attachment!);
  });

  for (let index = 0; index < list.length; index += 1) {
    if (signal.aborted) break;
    const item = list[index];
    if (item.state === 'sent') continue;
    patch(index, { state: 'sending' });
    try {
      let attachment = item.attachment || (item.file && links.get(item.file.uri));
      if (item.file && !attachment) {
        attachment = await uploadChatFile(
          fileKind(item.file) === 'photo' ? 'image' : 'file',
          item.file,
          String(item.person._id),
          { signal, onProgress: progress => patch(index, { progress }) },
        );
        if (/^https?:/i.test(attachment)) links.set(item.file.uri, attachment);
      }
      if (signal.aborted) break;
      patch(index, { attachment, progress: 1 });
      await api.post(
        '/message/send',
        {
          receiverId: String(item.person._id),
          message: item.text,
          attachment: attachment || false,
          messageType: 'text',
          tempId: item.tempId,
        },
        { timeout: 45000 },
      );
      patch(index, { state: 'sent' });
    } catch (error: any) {
      if (signal.aborted) break;
      const reason = reasonOf(error);
      patch(index, { state: 'failed', progress: 0, error: reason });
      if (reason === NO_INTERNET) {
        list = list.map(left => (left.state === 'waiting' ? { ...left, state: 'failed', error: reason } : left));
        onChange(list);
        break;
      }
    }
  }
  if (signal.aborted) {
    list = list.map(item => (item.state === 'sent' ? item : { ...item, state: 'waiting', progress: 0 }));
    onChange(list);
  }
  return list;
}

