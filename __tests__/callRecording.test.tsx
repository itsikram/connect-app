import React from 'react';

(globalThis as any).IS_REACT_ACT_ENVIRONMENT = true;
import { act, create, ReactTestRenderer } from 'react-test-renderer';

// ---- an in-memory expo-file-system (the parts lib/callRecordingFiles uses)
const mockFs = { files: new Map<string, Uint8Array>(), dirs: new Set<string>(), free: 10 * 1024 * 1024 * 1024 };
jest.mock('expo-file-system', () => {
  const join = (parts: any[]) => parts.map(p => (typeof p === 'string' ? p : p.uri)).join('/');
  const concat = (a: Uint8Array, b: Uint8Array) => {
    const out = new Uint8Array(a.length + b.length);
    out.set(a, 0);
    out.set(b, a.length);
    return out;
  };
  const toBytes = (content: any, encoding?: string) => {
    if (content instanceof Uint8Array) return content;
    if (encoding === 'base64') return new Uint8Array(Buffer.from(content, 'base64'));
    return new Uint8Array(Buffer.from(String(content), 'utf8'));
  };
  class MockFile {
    uri: string;
    constructor(...parts: any[]) {
      this.uri = join(parts);
    }
    get exists() {
      return mockFs.files.has(this.uri);
    }
    get size() {
      return mockFs.files.get(this.uri)?.length ?? 0;
    }
    create() {
      mockFs.files.set(this.uri, new Uint8Array(0));
    }
    delete() {
      mockFs.files.delete(this.uri);
    }
    async write(content: any, options: any = {}) {
      if (!mockFs.files.has(this.uri)) throw new Error('no file ' + this.uri);
      if (mockFs.free <= 0) throw new Error('No space left on device');
      const bytes = toBytes(content, options.encoding);
      mockFs.files.set(this.uri, options.append ? concat(mockFs.files.get(this.uri)!, bytes) : bytes);
    }
    writeSync(content: any) {
      mockFs.files.set(this.uri, toBytes(content));
    }
    textSync() {
      return Buffer.from(mockFs.files.get(this.uri) || new Uint8Array(0)).toString('utf8');
    }
    get name() {
      return this.uri.split('/').pop()!;
    }
    moveSync(to: MockFile) {
      mockFs.files.set(to.uri, mockFs.files.get(this.uri)!);
      mockFs.files.delete(this.uri);
    }
    copySync(to: MockFile) {
      mockFs.files.set(to.uri, new Uint8Array(mockFs.files.get(this.uri)!));
    }
    open() {
      const uri = this.uri;
      return {
        offset: 0 as number | null,
        writeBytesSync(bytes: Uint8Array) {
          const data = mockFs.files.get(uri)!;
          data.set(bytes, this.offset || 0);
          this.offset = (this.offset || 0) + bytes.length;
        },
        close() {},
      };
    }
  }
  class MockDirectory {
    uri: string;
    constructor(...parts: any[]) {
      this.uri = join(parts);
    }
    get exists() {
      return mockFs.dirs.has(this.uri);
    }
    get name() {
      return this.uri.split('/').pop()!;
    }
    create() {
      mockFs.dirs.add(this.uri);
    }
    delete() {
      for (const uri of [...mockFs.files.keys()]) if (uri.startsWith(`${this.uri}/`)) mockFs.files.delete(uri);
      for (const uri of [...mockFs.dirs]) if (`${uri}/`.startsWith(`${this.uri}/`)) mockFs.dirs.delete(uri);
    }
    list() {
      const inside = (uri: string) => uri.startsWith(`${this.uri}/`) && !uri.slice(this.uri.length + 1).includes('/');
      return [
        ...[...mockFs.dirs].filter(inside).map(uri => new MockDirectory(uri)),
        ...[...mockFs.files.keys()].filter(inside).map(uri => new MockFile(uri)),
      ];
    }
  }
  return {
    File: MockFile,
    Directory: MockDirectory,
    FileMode: { ReadWrite: 'rw' },
    Paths: {
      document: { uri: 'file:///app/Documents', parentDirectory: { uri: 'file:///app' } },
      cache: { uri: 'file:///cache' },
      get availableDiskSpace() {
        return mockFs.free;
      },
    },
  };
});

const mockEmits: Array<[string, any]> = [];
const mockSocketListeners: Record<string, Set<(payload: any) => void>> = {};
jest.mock('../src/contexts/SocketContext', () => ({
  useSocket: () => ({
    on: (name: string, fn: (payload: any) => void) => {
      (mockSocketListeners[name] = mockSocketListeners[name] || new Set()).add(fn);
    },
    off: (name: string, fn: (payload: any) => void) => mockSocketListeners[name]?.delete(fn),
    emit: (name: string, payload: any) => mockEmits.push([name, payload]),
  }),
}));
const mockToasts: any[] = [];
jest.mock('../src/contexts/ModernToastContext', () => ({
  useModernToast: () => ({ showToast: (toast: any) => mockToasts.push(toast), hideToast: () => {} }),
}));

import {
  _resetForTests,
  beginRecording,
  deleteRecording,
  finishRecording,
  listRecordings,
  recordingFile,
  recordingFileName,
  recoverInterrupted,
  writeChunk,
} from '../src/lib/callRecordingFiles';
import {
  _resetSessionForTests,
  handlePageGone,
  handlePageRecordingState,
  onRecordingEvent,
} from '../src/lib/callRecordingSession';
import { useCallRecording, type CallRecordingState } from '../src/hooks/useCallRecording';

const b64 = (bytes: number[] | Uint8Array) => Buffer.from(Uint8Array.from(bytes)).toString('base64');
const fileBytes = (meta: any) => mockFs.files.get(recordingFile(meta).uri)!;
const info = (id: string, extra: any = {}) => ({
  id,
  ownerId: '7',
  peerId: '9',
  peerName: 'Rahim Uddin',
  kind: 'video' as const,
  mimeType: 'video/webm;codecs=vp8,opus',
  channelName: 'ch-1',
  startedAt: Date.parse('2026-12-22T14:05:00'),
  ...extra,
});

beforeEach(() => {
  mockFs.files.clear();
  mockFs.dirs.clear();
  mockFs.free = 10 * 1024 * 1024 * 1024;
  mockEmits.length = 0;
  mockToasts.length = 0;
  Object.keys(mockSocketListeners).forEach(key => delete mockSocketListeners[key]);
  _resetForTests();
  _resetSessionForTests();
});

// ---------------------------------------------------------------- the files

test('chunks are appended in order; the WebM length is written in place at the end', async () => {
  const meta = beginRecording(info('rec-a'));
  expect(meta.ext).toBe('webm');
  // Chunk 1 carries a 0 placeholder at byte 4 (as the call page leaves it).
  const head = [1, 2, 3, 4, 0, 0, 0, 0, 0, 0, 0, 0, 9];
  await Promise.all([
    writeChunk({ id: 'rec-a', seq: 1, data: b64(head), bytes: head.length, durationOffset: 4, timecodeScale: 1000000 }),
    writeChunk({ id: 'rec-a', seq: 2, data: b64([20, 21]), bytes: 2 }),
    writeChunk({ id: 'rec-a', seq: 2, data: b64([20, 21]), bytes: 2 }), // sent twice: kept once
    writeChunk({ id: 'rec-a', seq: 3, data: b64([30]), bytes: 1 }),
  ]);
  expect(Array.from(fileBytes(meta))).toEqual([...head, 20, 21, 30]);
  // Not listed while it records.
  expect(listRecordings('7')).toEqual([]);

  const done = await finishRecording('rec-a', { durationMs: 61500 });
  expect(done?.status).toBe('done');
  expect(done?.bytes).toBe(16);
  const bytes = fileBytes(meta);
  expect(new DataView(bytes.buffer, bytes.byteOffset + 4, 8).getFloat64(0, false)).toBe(61500);
  expect(bytes[12]).toBe(9);
  expect(listRecordings('7').map(r => r.id)).toEqual(['rec-a']);
  expect(listRecordings('8')).toEqual([]);
});

test('a chunk that cannot be written fails, so the page stops the recording', async () => {
  beginRecording(info('rec-full', { kind: 'audio', mimeType: 'audio/webm;codecs=opus' }));
  mockFs.free = 0;
  await expect(writeChunk({ id: 'rec-full', seq: 1, data: b64([1]) })).rejects.toThrow(/space/);
  await expect(writeChunk({ id: 'nope', seq: 1, data: b64([1]) })).rejects.toThrow(/not open/);
});

test('nothing recorded leaves nothing; a crash leaves what was written; delete removes it', async () => {
  beginRecording(info('rec-empty'));
  expect(await finishRecording('rec-empty')).toBeNull();
  expect(mockFs.files.size).toBe(0);

  const meta = beginRecording(info('rec-crash', { kind: 'audio', mimeType: 'audio/mp4' }));
  expect(meta.ext).toBe('m4a');
  await writeChunk({ id: 'rec-crash', seq: 1, data: b64([1, 2]) });
  await writeChunk({ id: 'rec-crash', seq: 2, data: b64([3, 4]) });
  // The app is killed: on the next run nothing is active.
  _resetForTests();
  expect(recoverInterrupted('7')).toEqual(['rec-crash']);
  const [row] = listRecordings('7');
  expect(row).toMatchObject({ id: 'rec-crash', recovered: true, durationMs: 2000, status: 'done' });
  deleteRecording(row);
  expect(listRecordings('7')).toEqual([]);
  expect(mockFs.files.size).toBe(0);
});

test('iPhone: recordings stay out of the folder other apps and computers can open', () => {
  const at = 'file:///app/Documents/call-recordings/me';
  const old = { id: 'rec-old', ownerId: 'me', ext: 'm4a', kind: 'audio', status: 'done', startedAt: 5 };
  mockFs.dirs.add('file:///app/Documents/call-recordings').add(at);
  mockFs.files.set(`${at}/rec-old.m4a`, new Uint8Array([1, 2, 3]));
  mockFs.files.set(`${at}/rec-old.json`, new Uint8Array(Buffer.from(JSON.stringify(old))));
  // Recordings of an older version are still in the list, from the new place.
  expect(listRecordings('me').map(meta => meta.id)).toEqual(['rec-old']);
  expect(recordingFile(old).uri).toBe('file:///app/Library/Application Support/call-recordings/me/rec-old.m4a');
  expect(recordingFile(old).size).toBe(3);
  expect([...mockFs.files.keys(), ...mockFs.dirs].filter(uri => uri.includes('/Documents/'))).toEqual([]);
});

test('file names people can read', () => {
  expect(recordingFileName({ kind: 'video', peerName: 'Rahim: Uddin?', startedAt: Date.parse('2026-12-22T14:05:00'), ext: 'webm' })).toBe(
    'Video call with Rahim Uddin 2026-12-22 14-05.webm',
  );
});

// ---------------------------------------------------------------- page states

test("the page's states open and close the file", async () => {
  const { prepareRecording } = require('../src/lib/callRecordingSession');
  const events: any[] = [];
  onRecordingEvent(event => events.push(event));
  prepareRecording('rec-p', { ownerId: '7', peerId: '9', peerName: 'Rahim', kind: 'audio', channelName: 'ch-1' });
  handlePageRecordingState({ type: 'rec-state', id: 'rec-p', state: 'recording', detail: { mimeType: 'audio/webm;codecs=opus', ext: 'webm' } });
  expect(events.map(e => e.type)).toEqual(['started']);
  await writeChunk({ id: 'rec-p', seq: 1, data: b64([1, 2, 3]) });
  handlePageRecordingState({ type: 'rec-state', id: 'rec-p', state: 'stopping', detail: { reason: 'call-ended' } });
  handlePageRecordingState({ type: 'rec-state', id: 'rec-p', state: 'stopped', detail: { durationMs: 4200 } });
  await new Promise(r => setTimeout(r, 0));
  expect(events.map(e => e.type)).toEqual(['started', 'stopping', 'saved']);
  expect(events[2]).toMatchObject({ reason: 'call-ended', meta: { durationMs: 4200, status: 'done' } });

  // Unknown ids (another phone's, a reloaded page's) open nothing.
  handlePageRecordingState({ type: 'rec-state', id: 'rec-x', state: 'recording', detail: {} });
  expect(events).toHaveLength(3);

  // The page dies mid-recording: what it has is kept.
  prepareRecording('rec-q', { ownerId: '7', peerId: '9', peerName: 'Rahim', kind: 'audio', channelName: 'ch-1' });
  handlePageRecordingState({ type: 'rec-state', id: 'rec-q', state: 'recording', detail: { mimeType: 'audio/webm' } });
  await writeChunk({ id: 'rec-q', seq: 1, data: b64([5]) });
  handlePageGone();
  await new Promise(r => setTimeout(r, 0));
  expect(events[events.length - 1]).toMatchObject({ type: 'saved', id: 'rec-q', reason: 'page-gone' });
  expect(listRecordings('7').map(r => r.id).sort()).toEqual(['rec-p', 'rec-q']);
});

// ---------------------------------------------------------------- consent

const fire = (name: string, payload: any) => act(() => mockSocketListeners[name]?.forEach(fn => fn(payload)));
const emitted = (name: string) => mockEmits.filter(([event]) => event === name).map(([, payload]) => payload);

const mounted: ReactTestRenderer[] = [];
afterEach(() => {
  act(() => mounted.splice(0).forEach(r => r.unmount()));
});

function renderHook(props: Partial<Parameters<typeof useCallRecording>[0]> = {}) {
  const sent: any[] = [];
  const engineRef = { current: { send: (cmd: any) => sent.push(cmd) } as any };
  const state: { current: CallRecordingState | null } = { current: null };
  const Probe = (p: any) => {
    state.current = useCallRecording(p);
    return null;
  };
  const base = {
    active: true,
    ready: true,
    channelName: 'ch-1',
    peerId: '9',
    peerName: 'Rahim Uddin',
    peerPic: '',
    myId: '7',
    kind: 'video' as const,
    engineRef,
    ...props,
  };
  let renderer: ReactTestRenderer;
  act(() => {
    renderer = create(<Probe {...base} />);
  });
  mounted.push(renderer!);
  return { state, sent, rerender: (next: any) => act(() => renderer.update(<Probe {...base} {...next} />)), unmount: () => act(() => renderer.unmount()) };
}

test('Record asks first; recording starts only after Allow; Stop saves', async () => {
  const { state, sent } = renderHook();
  expect(emitted('call-record-sync')).toHaveLength(1);
  act(() => state.current!.request());
  expect(state.current!.mine).toBe('asking');
  expect(emitted('call-record-request')).toEqual([{ to: '9', channelName: 'ch-1', kind: 'video' }]);
  expect(sent.filter(c => c.type === 'recordStart')).toEqual([]);

  fire('call-record-asked', { channelName: 'ch-1', requestId: 'q1' });
  fire('call-record-response', { channelName: 'ch-1', requestId: 'q1', allowed: true });
  expect(state.current!.mine).toBe('starting');
  const start = sent.find(c => c.type === 'recordStart');
  expect(start).toMatchObject({ kind: 'video', peerName: 'Rahim Uddin' });
  // Nobody is told "recording" before the page really records.
  expect(emitted('call-record-state')).toEqual([]);

  act(() => {
    handlePageRecordingState({ type: 'rec-state', id: start.id, state: 'recording', detail: { mimeType: 'video/webm;codecs=vp8,opus', ext: 'webm' } });
  });
  expect(state.current!.mine).toBe('recording');
  expect(emitted('call-record-state')).toEqual([{ to: '9', channelName: 'ch-1', requestId: 'q1', state: 'started' }]);
  expect(sent.filter(c => c.type === 'recordTone')).toEqual([{ type: 'recordTone', kind: 'start' }]);
  await writeChunk({ id: start.id, seq: 1, data: b64([1, 2, 3]) });

  act(() => state.current!.stop());
  expect(state.current!.mine).toBe('saving');
  expect(emitted('call-record-state')[1]).toMatchObject({ state: 'stopped', requestId: 'q1' });
  expect(sent.find(c => c.type === 'recordStop')).toEqual({ type: 'recordStop', reason: 'stopped' });
  await act(async () => {
    handlePageRecordingState({ type: 'rec-state', id: start.id, state: 'stopping', detail: { reason: 'stopped' } });
    handlePageRecordingState({ type: 'rec-state', id: start.id, state: 'stopped', detail: { durationMs: 3000 } });
    await new Promise(r => setTimeout(r, 0));
  });
  expect(state.current!.mine).toBe('idle');
  expect(mockToasts[0]).toMatchObject({ type: 'success', title: 'Call recording saved' });
  expect(listRecordings('7')).toHaveLength(1);
  // Stopped once only.
  expect(emitted('call-record-state').filter(p => p.state === 'stopped')).toHaveLength(1);
});

test('a decline (or "always decline") records nothing', () => {
  const { state, sent } = renderHook({ kind: 'audio' });
  act(() => state.current!.request());
  fire('call-record-response', { channelName: 'ch-1', requestId: 'q1', allowed: false, reason: 'auto-declined' });
  expect(state.current!.mine).toBe('idle');
  expect(state.current!.notice?.text).toBe("Rahim doesn't allow call recording");
  expect(sent.filter(c => c.type === 'recordStart')).toEqual([]);
  // Another call's answer is not mine.
  act(() => state.current!.request());
  fire('call-record-response', { channelName: 'other', requestId: 'q2', allowed: true });
  expect(state.current!.mine).toBe('asking');
  act(() => state.current!.cancel());
  expect(emitted('call-record-cancel')).toHaveLength(0); // no requestId yet: nothing to cancel on the server
  expect(state.current!.mine).toBe('idle');
});

test('their request shows the question; Allow answers; their badge and tone follow the server', () => {
  const { state, sent } = renderHook();
  fire('call-record-request', { from: '9', channelName: 'ch-1', requestId: 'r1', kind: 'video', name: 'Rahim Uddin' });
  expect(state.current!.prompt).toMatchObject({ requestId: 'r1', name: 'Rahim Uddin' });
  // From someone not in this call: ignored.
  fire('call-record-request', { from: '5', channelName: 'ch-1', requestId: 'r2' });
  expect(state.current!.prompt?.requestId).toBe('r1');
  act(() => state.current!.allow());
  expect(emitted('call-record-answer')).toEqual([{ to: '9', channelName: 'ch-1', requestId: 'r1', allow: true }]);
  expect(state.current!.prompt).toBeNull();

  fire('call-record-state', { from: '9', by: '9', channelName: 'ch-1', state: 'started' });
  expect(state.current!.theirs).toBe(true);
  expect(sent.filter(c => c.type === 'recordTone').map(c => c.kind)).toEqual(['start']);
  // While they record, I can't start my own.
  act(() => state.current!.request());
  expect(state.current!.mine).toBe('idle');
  expect(state.current!.notice?.text).toBe('Rahim is already recording this call');
  fire('call-record-state', { from: '9', by: '9', channelName: 'ch-1', state: 'stopped' });
  expect(state.current!.theirs).toBe(false);
  expect(sent.filter(c => c.type === 'recordTone').map(c => c.kind)).toEqual(['start', 'stop']);

  // The server times the question out: it closes.
  fire('call-record-request', { from: '9', channelName: 'ch-1', requestId: 'r3' });
  fire('call-record-cancelled', { from: '9', channelName: 'ch-1', requestId: 'r3', reason: 'timeout' });
  expect(state.current!.prompt).toBeNull();
});

test('the call ending stops my recording; not connected yet or a full phone: no request', async () => {
  const { state, sent, rerender } = renderHook();
  act(() => state.current!.request());
  fire('call-record-response', { channelName: 'ch-1', requestId: 'q1', allowed: true });
  const start = sent.find(c => c.type === 'recordStart');
  act(() => {
    handlePageRecordingState({ type: 'rec-state', id: start.id, state: 'recording', detail: { mimeType: 'video/webm' } });
  });
  rerender({ active: false });
  expect(sent.find(c => c.type === 'recordStop')).toMatchObject({ reason: 'call-ended' });
  expect(emitted('call-record-state').map(p => p.state)).toEqual(['started', 'stopped']);

  const second = renderHook({ ready: false });
  act(() => second.state.current!.request());
  expect(second.state.current!.mine).toBe('idle');
  expect(second.state.current!.notice?.text).toMatch(/once the call is connected/);

  mockFs.free = 1024;
  const third = renderHook();
  act(() => third.state.current!.request());
  expect(third.state.current!.mine).toBe('idle');
  expect(third.state.current!.notice?.text).toMatch(/free space/);
});
