import { createExpressionSharer } from '../src/lib/expressionSharing';

const ME = { profileId: 'me', connectId: 'ana' };
const face = (label: string, expression = 'none') => ({ label, expression, emoji: '🙂', confidence: 0.912 });

const fakeSocket = () => {
  const sent: string[] = [];
  return {
    sent,
    connected: true,
    emit: (event: string, payload: any): void => {
      
      sent.push(event === 'emotion_stop' ? `stop:${payload.connectId}` : `${payload.emotionText}>${payload.connectId}`);
    },
  };
};

beforeEach(() => {
  jest.useFakeTimers();
  jest.setSystemTime(1000000);
});
afterEach(() => jest.useRealTimers());

test('a change goes out at once, quick ones are joined into the latest', () => {
  const socket = fakeSocket();
  const sharer = createExpressionSharer(socket);
  sharer.share(face('Smiling'), ME);
  expect(socket.sent).toEqual(['Smiling>ana']);
  sharer.share(face('Speaking'), ME);
  sharer.share(face('Sad'), ME);
  expect(socket.sent).toHaveLength(1);
  jest.advanceTimersByTime(200);
  expect(socket.sent).toEqual(['Smiling>ana', 'Sad>ana']);
  // Back to what the friend already sees: nothing to send.
  sharer.share(face('Angry'), ME);
  sharer.share(face('Sad'), ME);
  jest.advanceTimersByTime(500);
  expect(socket.sent).toHaveLength(2);
});

test('the friend is told when sharing ends, and once', () => {
  const socket = fakeSocket();
  const sharer = createExpressionSharer(socket);
  sharer.stop();
  expect(socket.sent).toEqual([]);
  sharer.share(face('Smiling'), ME);
  sharer.share(face('Sad'), ME);
  sharer.stop();
  sharer.stop();
  jest.advanceTimersByTime(500);
  expect(socket.sent).toEqual(['Smiling>ana', 'stop:ana']);
  // The same face again after a call is news to the friend.
  sharer.share(face('Smiling'), ME);
  expect(socket.sent).toEqual(['Smiling>ana', 'stop:ana', 'Smiling>ana']);
});

test('another friend gets it, and the first one no longer does', () => {
  const socket = fakeSocket();
  const sharer = createExpressionSharer(socket);
  sharer.share(face('Smiling'), ME);
  jest.advanceTimersByTime(300);
  sharer.share(face('Smiling'), { ...ME, connectId: 'ben' });
  expect(socket.sent).toEqual(['Smiling>ana', 'stop:ana', 'Smiling>ben']);
});

test('offline changes are not queued; the current one goes after the reconnect', () => {
  const socket = fakeSocket();
  const sharer = createExpressionSharer(socket);
  sharer.share(face('Smiling'), ME);
  socket.connected = false;
  ['Sad', 'Angry', 'Neutral'].forEach((label) => {
    jest.advanceTimersByTime(300);
    sharer.share(face(label), ME);
  });
  expect(socket.sent).toHaveLength(1);
  socket.connected = true;
  sharer.reconnected();
  expect(socket.sent).toEqual(['Smiling>ana', 'Neutral>ana']);
  // Unchanged face: sent again, the server may have ended it meanwhile.
  sharer.reconnected();
  expect(socket.sent).toHaveLength(3);
});

test('the same screen for another friend shows them the current face at once', () => {
  const socket = fakeSocket();
  const sharer = createExpressionSharer(socket);
  sharer.moveTo(ME);
  expect(socket.sent).toEqual([]);
  sharer.share(face('Smiling'), ME);
  sharer.moveTo(ME);
  sharer.moveTo({ ...ME, connectId: 'ben' });
  expect(socket.sent).toEqual(['Smiling>ana', 'stop:ana', 'Smiling>ben']);
});

test('what the fallback sent is taken back too', () => {
  const socket = fakeSocket();
  const sharer = createExpressionSharer(socket);
  sharer.sentElsewhere('ana');
  sharer.stop();
  expect(socket.sent).toEqual(['stop:ana']);
});
