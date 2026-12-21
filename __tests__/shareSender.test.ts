// Sending a share to one or more chats (src/lib/shareSender.ts).
const mockPost = jest.fn();
jest.mock('../src/lib/api', () => ({ __esModule: true, default: { post: (...args: any[]) => mockPost(...args) } }));
jest.mock('../src/lib/config', () => ({ __esModule: true, default: { SOCKET_BASE_URL: 'https://x' } }));
jest.mock('../src/utils/imageUpload', () => ({
  normalizeImageAsset: (asset: any) => asset,
}));

import { createSendItems, NO_INTERNET, sendItems, shareMessages } from '../src/lib/shareSender';

const file = (name: string, mimeType: string) => ({ uri: `file:///${name}`, name, mimeType, size: 10 });
const photo = file('p.jpg', 'image/jpeg');
const pdf = file('d.pdf', 'application/pdf');
const people = [{ _id: 'ben', fullName: 'Ben' }, { _id: 'cleo', fullName: 'Cleo' }];
const run = (items: any[], signal = new AbortController().signal) => sendItems(items, () => {}, signal);
const sent = () => mockPost.mock.calls.filter(([url]) => url === '/message/send').map(([, body]) => body);
const uploads = () => mockPost.mock.calls.filter(([url]) => url.startsWith('/upload/')).map(([url]) => url);

beforeEach(() => {
  mockPost.mockReset();
  mockPost.mockImplementation(async (url: string) =>
    url.startsWith('/upload/') ? { data: { secure_url: `https://media/${mockPost.mock.calls.length}` } } : { data: {} });
});

it('puts the text with the first photo, and before other files', () => {
  expect(shareMessages('hi', [photo, pdf])).toEqual([{ text: 'hi', file: photo }, { text: '', file: pdf }]);
  expect(shareMessages('hi', [pdf])).toEqual([{ text: 'hi' }, { text: '', file: pdf }]);
  expect(shareMessages('', [photo])).toEqual([{ text: '', file: photo }]);
});

it('sends every file to everyone and uploads a public file once', async () => {
  const result = await run(createSendItems(people, 'hi', [photo, pdf]));
  expect(result.every(item => item.state === 'sent')).toBe(true);
  expect(uploads()).toEqual(['/upload/chat/image', '/upload/chat/file']);
  expect(sent().map(body => [body.receiverId, body.message])).toEqual([['ben', 'hi'], ['ben', ''], ['cleo', 'hi'], ['cleo', '']]);
  expect(sent()[0].attachment).toBe(sent()[2].attachment);
  expect(new Set(sent().map(body => body.tempId)).size).toBe(4);
});

it('uploads a private Drive file again for each chat', async () => {
  mockPost.mockImplementation(async (url: string) =>
    url.startsWith('/upload/') ? { data: { secure_url: 'drive-chat:abc:file' } } : { data: {} });
  await run(createSendItems(people, '', [pdf]));
  expect(uploads()).toHaveLength(2);
});

it('goes on after a refusal, and tries again only what failed, as the same message', async () => {
  mockPost.mockImplementation(async (url: string, body: any) => {
    if (body.receiverId === 'ben') throw { response: { status: 403, data: { reason: 'You blocked this user' } } };
    return { data: {} };
  });
  const first = await run(createSendItems(people, 'hi', []));
  expect(first.map(item => item.state)).toEqual(['failed', 'sent']);
  expect(first[0].error).toBe('You blocked this user');
  const failedId = sent()[0].tempId;
  mockPost.mockReset();
  mockPost.mockResolvedValue({ data: {} });
  const second = await run(first);
  expect(second.every(item => item.state === 'sent')).toBe(true);
  expect(sent().map(body => body.tempId)).toEqual([failedId]);
});

it('stops when there is no internet and keeps everything for later', async () => {
  mockPost.mockRejectedValue({ message: 'Network Error', code: 'ERR_NETWORK' });
  const result = await run(createSendItems(people, 'hi', []));
  expect(mockPost).toHaveBeenCalledTimes(1);
  expect(result.map(item => item.error)).toEqual([NO_INTERNET, NO_INTERNET]);
});

it('does not upload again when only the message failed', async () => {
  let refuse = true;
  mockPost.mockImplementation(async (url: string) => {
    if (url.startsWith('/upload/')) return { data: { secure_url: 'https://media/1' } };
    if (refuse) throw { response: { status: 500, data: {} }, message: 'x' };
    return { data: {} };
  });
  const first = await run(createSendItems([people[0]], '', [photo]));
  refuse = false;
  await run(first);
  expect(uploads()).toHaveLength(1);
});

it('sends nothing more once stopped', async () => {
  const controller = new AbortController();
  mockPost.mockImplementation(async () => {
    controller.abort();
    return { data: { secure_url: 'https://media/1' } };
  });
  const result = await run(createSendItems(people, '', [photo]), controller.signal);
  expect(sent()).toHaveLength(0);
  expect(result.every(item => item.state === 'waiting')).toBe(true);
});
