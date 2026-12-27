/**
 * The recordings that are running right now (a voice message, the live
 * transcription of the AI agent or of voice typing).
 *
 * On iPhone, switching the audio session to "playback" stops every running
 * recording without a word: the voice message went on counting seconds and
 * the agent went on saying "Listening…" with a dead microphone. avCompat
 * asks here before it lets anything switch to playback.
 */
type StillRecording = () => boolean;

const live = new Map<object, StillRecording>();

export const recordingStarted = (
  owner: object,
  stillRecording: StillRecording = () => true,
) => {
  live.set(owner, stillRecording);
};

export const recordingStopped = (owner: object) => {
  live.delete(owner);
};

/** True while a recording is running. Forgets one that ended by itself. */
export const isRecordingLive = () => {
  live.forEach((stillRecording, owner) => {
    let recording = false;
    try {
      recording = stillRecording();
    } catch {
      // Released natively: it records nothing any more.
    }
    if (!recording) live.delete(owner);
  });
  return live.size > 0;
};

/** For tests. */
export const resetLiveRecordings = () => live.clear();
