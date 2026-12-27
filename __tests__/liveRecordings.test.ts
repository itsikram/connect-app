/// <reference types="jest" />

import {
  isRecordingLive,
  recordingStarted,
  recordingStopped,
  resetLiveRecordings,
} from '../src/lib/liveRecordings';

describe('live recordings', () => {
  beforeEach(() => resetLiveRecordings());

  it('is live from start to stop, for each recording', () => {
    const voiceMessage = {};
    const agent = {};
    expect(isRecordingLive()).toBe(false);
    recordingStarted(voiceMessage);
    recordingStarted(agent);
    recordingStopped(agent);
    expect(isRecordingLive()).toBe(true);
    recordingStopped(voiceMessage);
    expect(isRecordingLive()).toBe(false);
  });

  it('forgets a recording that ended by itself or was released', () => {
    let recording = true;
    recordingStarted({}, () => recording);
    expect(isRecordingLive()).toBe(true);
    recording = false;
    expect(isRecordingLive()).toBe(false);
    recordingStarted({}, () => {
      throw new Error('released');
    });
    expect(isRecordingLive()).toBe(false);
  });
});
