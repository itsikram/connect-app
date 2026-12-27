import React from 'react';
import { Alert, AppState, DeviceEventEmitter, Platform } from 'react-native';
import { useSelector } from 'react-redux';
import type { RootState } from '../store';
import {
  finishShare,
  setSharePeople,
  subscribeToShares,
  type SharedContent,
  type SharedFile,
  type ShareProgress,
} from '../lib/shareIntent';
import { shareChoices, videoLinkIn, type ShareChoice } from '../lib/shareRules';
import type { SharePerson } from '../lib/shareSender';
import { savedChatPeople } from '../lib/recentChats';
import { useAppLockShown } from '../lib/appLockState';
import { navigate } from '../lib/navigationService';
import { useToast } from '../contexts/ToastContext';
import { getBackgroundDownloadJobs } from '../lib/ytDownloadManager';
import CreatePost from './CreatePost';
import CreateStoryModal from './story/CreateStoryModal';
import { YoutubeDownloadSheet } from './YoutubeDownloadUI';
import { FacebookDownloadSheet } from './FacebookDownloadUI';
import ShareMenu from './share/ShareMenu';
import ShareSendSheet from './share/ShareSendSheet';
import { canGoNearby, filesForNearby } from '../lib/connectShare/outbox';

type Step = 'menu' | ShareChoice | 'between';

/** iOS drops a modal that opens while the one before it is still closing. */
const MODAL_SWAP_MS = Platform.OS === 'ios' ? 500 : 0;
const DIRECT_PEOPLE = 4;
/** After signing in the app builds its screens anew and opens Home. */
const SIGN_IN_MS = 800;

/**
 * Shown when another app shares something to Connect: a menu with Story, Post,
 * Watch, Send and Connect Share. Each opens the app's own screen for it, already filled in;
 * nothing is published before the user taps its button. The share waits until
 * the user is signed in and App lock is open, and it is kept through a restart
 * of the app's code (switching accounts) until it is used or cancelled.
 *
 * "Connect Share" picked in Android's own share sheet skips the menu.
 */
export default function ShareTargetSheet({
  user,
  loading = false,
}: {
  user: any;
  /** Not known yet whether someone is signed in: the app is starting. */
  loading?: boolean;
}) {
  const [queue, setQueue] = React.useState<SharedContent[]>([]);
  const [progress, setProgress] = React.useState<ShareProgress | null>(null);
  const [step, setStep] = React.useState<Step>('menu');
  const [removed, setRemoved] = React.useState<string[]>([]);
  const appLocked = useAppLockShown();
  const { showInfo } = useToast();
  const profile = useSelector((state: RootState) => state.profile as any);
  const myId = String(profile?._id || '');

  const queueRef = React.useRef(queue);
  queueRef.current = queue;
  const stepRef = React.useRef(step);
  stepRef.current = step;
  const progressHiddenRef = React.useRef(false);

  React.useEffect(
    () =>
      subscribeToShares(
        next => {
          setProgress(null);
          if (progressHiddenRef.current) {
            // Cancelled while it was still being copied.
            progressHiddenRef.current = false;
            finishShare(next);
            return;
          }
          const [open, ...waiting] = queueRef.current;
          if (!open || stepRef.current === 'menu') {
            // Nothing was done with the one on screen: the new one replaces it.
            if (open) finishShare(open);
            setRemoved([]);
            setQueue([next, ...waiting]);
            setStep(next.person ? 'send' : 'menu');
            return;
          }
          setQueue([...queueRef.current, next]);
          Alert.alert('One more thing to share', 'It opens when you finish or close this one.');
        },
        next => {
          if (!next) progressHiddenRef.current = false;
          else if (progressHiddenRef.current) return;
          setProgress(next);
        },
      ),
    // showInfo is a new function on every render of its provider.
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [],
  );

  // Said once per share, and not while the app is still starting.
  const waitingId = !user && !loading ? queue[0]?.id : undefined;
  const waitedRef = React.useRef('');
  React.useEffect(() => {
    if (!waitingId) return;
    waitedRef.current = waitingId;
    showInfo('Sign in to share this. Connect keeps it for you.', 5000);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [waitingId]);

  // The people Android offers next to the apps in its share sheet.
  const signedIn = Boolean(user);
  React.useEffect(() => {
    if (loading) return undefined;
    if (!signedIn) {
      setSharePeople([], '');
      return undefined;
    }
    if (!myId) return undefined; // not loaded yet
    let active = true;
    let last = '';
    const update = async () => {
      const people = (await savedChatPeople(myId)).slice(0, DIRECT_PEOPLE).map(person => ({
        id: String(person._id),
        name: person.fullName || 'User',
        image: person.profilePic || '',
      }));
      const key = JSON.stringify(people);
      if (!active || key === last) return;
      last = key;
      setSharePeople(people, myId);
    };
    update();
    // Leaving Connect is when another app may share: use the newest chats.
    const sub = AppState.addEventListener('change', state => {
      if (state === 'background') update();
    });
    return () => {
      active = false;
      sub.remove();
    };
  }, [loading, signedIn, myId]);

  const original = queue[0];
  const share = React.useMemo<SharedContent | undefined>(
    () => original && { ...original, files: original.files.filter(file => !removed.includes(file.uri)) },
    [original, removed],
  );
  const videoLink = React.useMemo(() => (share && !share.files.length ? videoLinkIn(share.text) : null), [share]);
  const facebookVideo = React.useMemo(
    () =>
      videoLink?.source === 'facebook'
        ? { pageUrl: videoLink.url, videoUrl: '', caption: '', thumbnail: '', videoId: '', author: '' }
        : null,
    [videoLink],
  );
  const sharedPost = React.useMemo(
    () => share && { text: share.text, files: share.files, asWatch: step === 'watch' },
    [share, step],
  );

  const openStep = (next: Step) => {
    if (!MODAL_SWAP_MS) {
      setStep(next);
      return;
    }
    setStep('between');
    setTimeout(() => setStep(now => (now === 'between' ? next : now)), MODAL_SWAP_MS);
  };
  const done = () => {
    if (original) finishShare(original);
    setRemoved([]);
    setQueue(list => list.filter(item => item !== original));
    openStep(queue[1]?.person ? 'send' : 'menu');
  };
  /** Connect Share has a screen of its own, which gets the files. */
  const openNearby = async () => {
    if (!share) return;
    const files = await filesForNearby(share.files);
    done();
    if (share.skipped) {
      showInfo(share.skipped === 1 ? 'One file could not be read.' : `${share.skipped} files could not be read.`, 5000);
    }
    navigate('Menu', { screen: 'ConnectShare', initial: false, params: { files } });
  };

  // Picked in the phone's own share sheet. Without a file it can read, the menu
  // opens after all: it says so, or offers what can be done with a text.
  const straightTo =
    signedIn && !appLocked && step === 'menu' && share?.target === 'nearby' && share.files.some(canGoNearby)
      ? share.id
      : '';
  const openNearbyRef = React.useRef(openNearby);
  openNearbyRef.current = openNearby;
  React.useEffect(() => {
    if (!straightTo) return undefined;
    const timer = setTimeout(() => openNearbyRef.current(), waitedRef.current === straightTo ? SIGN_IN_MS : 0);
    return () => clearTimeout(timer);
  }, [straightTo]);

  // While Connect is locked or signed out the share waits, then it opens.
  if (!signedIn || appLocked || straightTo) return null;

  if (!share || !original) {
    if (!progress) return null;
    return (
      <ShareMenu
        share={null}
        progress={progress}
        onClose={() => {
          progressHiddenRef.current = true;
          setProgress(null);
        }}
      />
    );
  }

  const choose = (next: Step) => (next === 'nearby' ? openNearby() : openStep(next));
  /** Closed without publishing: back to the menu, the share is still there. */
  const back = () => openStep('menu');
  const removeFile = (file: SharedFile) => {
    if (share.files.length === 1 && !share.text) done();
    else setRemoved(list => [...list, file.uri]);
  };

  switch (step) {
    case 'menu':
      return (
        <ShareMenu
          share={share}
          choices={shareChoices(share)}
          onChoose={choose}
          onRemoveFile={removeFile}
          onClose={done}
        />
      );
    case 'send':
      return (
        <ShareSendSheet
          share={share}
          myId={myId}
          onBack={back}
          onDone={(people: SharePerson[]) => {
            done();
            if (people.length === 1) {
              navigate('Message', { screen: 'SingleMessage', params: { connect: people[0] } });
            }
          }}
        />
      );
    case 'story':
      return (
        <StoryStep share={share} profile={profile} onBack={back} onDone={done} />
      );
    case 'watch':
      if (videoLink?.source === 'youtube') {
        return (
          <DownloadStep onBack={back} onDone={done}>
            {close => (
              <YoutubeDownloadSheet
                visible
                onClose={close}
                videoId={videoLink.videoId}
                title={share.text.replace(videoLink.url, '').trim().split('\n')[0] || undefined}
                forWatch
              />
            )}
          </DownloadStep>
        );
      }
      if (facebookVideo) {
        return (
          <DownloadStep onBack={back} onDone={done}>
            {close => <FacebookDownloadSheet visible onClose={close} video={facebookVideo} />}
          </DownloadStep>
        );
      }
    // falls through: a video file goes to the same composer as a post
    case 'post':
      return (
        <CreatePost
          shared={sharedPost}
          onPostCreated={post => DeviceEventEmitter.emit('post:created', post)}
          onClosed={posted => (posted ? done() : back())}
        />
      );
    default:
      return null;
  }
}

function StoryStep({
  share,
  profile,
  onBack,
  onDone,
}: {
  share: SharedContent;
  profile: any;
  onBack: () => void;
  onDone: () => void;
}) {
  const addedRef = React.useRef(0);
  return (
    <CreateStoryModal
      visible
      profileData={profile}
      sharedPhotos={share.files}
      onStoryCreated={() => {
        addedRef.current += 1;
      }}
      // Some added and the rest given up on is done too: going back to the
      // menu would offer the added ones again.
      onClose={() => (addedRef.current ? onDone() : onBack())}
    />
  );
}

/** The download sheets close the same way for "started" and "cancelled". */
function DownloadStep({
  children,
  onBack,
  onDone,
}: {
  children: (close: () => void) => React.ReactNode;
  onBack: () => void;
  onDone: () => void;
}) {
  const [before] = React.useState(() => new Set(getBackgroundDownloadJobs().map(job => job.id)));
  return (
    <>
      {children(() => {
        const started = getBackgroundDownloadJobs().some(job => !before.has(job.id));
        if (started) onDone();
        else onBack();
      })}
    </>
  );
}
