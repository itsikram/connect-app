import { CALL_RECORDER_SOURCE } from './callRecorderSource';
import { LAN_RTC_SOURCE } from './lan/callPageSource';

/**
 * Agora Web SDK page loaded inside a WebView so Expo Go (no native Agora)
 * can join the same channels as the web app.
 */
const AGORA_WEB_PAGE = `<!DOCTYPE html>
<html>
<head>
  <meta charset="utf-8" />
  <meta name="viewport" content="width=device-width, initial-scale=1, maximum-scale=1, user-scalable=no" />
  <meta http-equiv="Content-Security-Policy" content="default-src * 'unsafe-inline' 'unsafe-eval' data: blob:; media-src * blob: mediastream:" />
  <style>
    html, body { margin: 0; padding: 0; width: 100%; height: 100%; background: #0b0f17; overflow: hidden; }
    #remote { position: absolute; inset: 0; background: #0b0f17; }
    #local {
      position: absolute; width: 28%; height: 22%; min-width: 96px; min-height: 128px;
      max-width: 148px; max-height: 198px; bottom: 110px; right: 12px; left: auto; top: auto;
      border-radius: 12px; overflow: hidden; z-index: 2; background: #111;
      box-shadow: 0 4px 16px rgba(0,0,0,0.4); border: 1.5px solid rgba(255,255,255,0.28);
      touch-action: none; user-select: none; -webkit-user-select: none;
      will-change: transform; cursor: grab;
    }
    #local.hidden { display: none; }
    /* Ringing: my camera fills the screen (WhatsApp style) until the other side's video arrives. */
    #local.full {
      top: 0 !important; left: 0 !important; right: 0 !important; bottom: 0 !important;
      width: 100% !important; height: 100% !important; max-width: none; max-height: none;
      min-width: 0; min-height: 0; border-radius: 0; border: none; box-shadow: none;
      transform: none !important; z-index: 1;
    }
    /*
     * Keep the remote host mounted for audio-only calls. Some Android WebView
     * versions stop media elements under display:none, which makes Agora's
     * remote audio track appear subscribed but remain silent.
     */
    #remote.audio-only { width: 1px; height: 1px; opacity: 0.01; pointer-events: none; }
    #audio-host { position: absolute; width: 1px; height: 1px; opacity: 0.01; overflow: hidden; pointer-events: none; }
    video { object-fit: cover; width: 100%; height: 100%; }
    /*
     * The other side's shared screen: the big picture, whole screen visible.
     * Their camera shrinks to a small tile while it is on.
     */
    #screen { position: absolute; inset: 0; background: #000; z-index: 1; display: none; }
    #screen.on { display: block; }
    #screen video { object-fit: contain !important; }
    body.has-screen #remote:not(.audio-only) {
      inset: auto; top: 96px; left: 12px; width: 28%; height: 22%; min-width: 96px; min-height: 128px;
      max-width: 148px; max-height: 198px; border-radius: 12px; overflow: hidden; z-index: 2;
      border: 1.5px solid rgba(255,255,255,0.28); box-shadow: 0 4px 16px rgba(0,0,0,0.4);
    }
    /* Diagnostics (hidden unless the call screen turns them on). */
    #diag-marker {
      position: absolute; left: 8px; top: 42%; z-index: 50; display: none; padding: 4px 8px;
      border-radius: 4px; background: #c00; color: #ff0; font: bold 14px monospace; pointer-events: none;
    }
    /*
     * "canvas" render mode (the Android default): the other side's video and
     * shared screen are drawn onto a canvas inside their box, and the video
     * element itself stays invisible. On Android the WebView stopped drawing
     * altogether (my camera too) once their hardware-decoded video was shown
     * by a video element; a canvas is ordinary page content.
     */
    canvas.frame { position: absolute; left: 0; top: 0; width: 100%; height: 100%; z-index: 5; display: none; pointer-events: none; }
    body.canvas-mode canvas.frame { display: block; }
    body.canvas-mode #remote video, body.canvas-mode #screen video { opacity: 0 !important; }
    /*
     * "native" remote video (Android video calls): the app draws the other
     * side's camera and shared screen itself, under this page, so the page
     * receives no video of theirs and is see-through except for my camera.
     */
    html.native-remote, html.native-remote body { background: transparent !important; }
    html.native-remote #remote, html.native-remote #screen { display: none !important; }
  </style>
  <!--SDK-->
  <script>
    /*
     * Load the Agora SDK with retries and a second CDN. A single failed
     * download used to leave the engine without an SDK for good, so every
     * call stayed on "Connecting…" until the app was restarted.
     */
    (function () {
      var sources = [
        'https://download.agora.io/sdk/release/AgoraRTC_N-4.24.0.js',
        'https://cdn.jsdelivr.net/npm/agora-rtc-sdk-ng@4.24.0/AgoraRTC_N-production.js'
      ];
      var attempt = 0;
      function load() {
        if (window.AgoraRTC) return;
        var script = document.createElement('script');
        script.src = sources[attempt % sources.length];
        script.async = true;
        script.onerror = function () {
          try { script.parentNode && script.parentNode.removeChild(script); } catch (e) {}
          attempt += 1;
          try {
            window.ReactNativeWebView && window.ReactNativeWebView.postMessage(JSON.stringify({
              type: 'log', message: 'Agora SDK load failed (attempt ' + attempt + ')'
            }));
          } catch (e) {}
          setTimeout(load, Math.min(8000, 500 * attempt));
        };
        document.head.appendChild(script);
      }
      load();
    })();
  </script>
  <!--/SDK-->
</head>
<body>
  <div id="screen"></div>
  <div id="remote"></div>
  <div id="audio-host"></div>
  <div id="local"></div>
  <div id="diag-marker"></div>
  <script>
    /* The call recorder engine (lib/callRecorderSource.ts), put in below. */
    /*@@CALL_RECORDER_ENGINE@@*/
  </script>
  <script>
    (function () {
      var RN = window.ReactNativeWebView;
      function post(msg) {
        try { RN && RN.postMessage(JSON.stringify(msg)); } catch (e) {}
      }

      var client = null;
      var localTracks = [];
      var joining = false;
      var facingMode = 'user';
      var joinedChannel = '';
      var joinedUid = null;
      /*
       * Screen sharing: a shared screen is a second Agora user whose uid is
       * 2^31 + (camera uid mod 2^31) (camera uids are 31-bit hashes; see the
       * web app's rtc/screenShare.js). It is never "the other person": its
       * joining or leaving must not touch the call, so it is not reported as
       * user-joined / user-left, only as screen-share on/off.
       */
      var SCREEN_UID_BASE = 2147483648;
      var myScreenUid = -1;
      var screenUser = null;
      function isScreenUid(uid) {
        return typeof uid === 'number' && uid >= SCREEN_UID_BASE;
      }
      function screenUidFor(uid) {
        return SCREEN_UID_BASE + (Math.abs(Number(uid) || 0) % SCREEN_UID_BASE);
      }
      function showScreen(user) {
        var el = document.getElementById('screen');
        if (!el || !user || !user.videoTrack) return;
        try {
          el.innerHTML = '';
          user.videoTrack.play('screen', { fit: 'contain' });
          el.classList.add('on');
          document.body.classList.add('has-screen');
          var changed = !screenUser || screenUser.uid !== user.uid;
          screenUser = user;
          if (changed) post({ type: 'screen-share', on: true, uid: user.uid });
          postLocalRect();
        } catch (e) {
          post({ type: 'log', message: 'screen play failed: ' + (e && e.message) });
        }
      }
      function hideScreen(uid) {
        if (!screenUser) return;
        if (uid !== undefined && screenUser.uid !== uid) return;
        screenUser = null;
        var el = document.getElementById('screen');
        if (el) {
          el.classList.remove('on');
          el.innerHTML = '';
        }
        document.body.classList.remove('has-screen');
        post({ type: 'screen-share', on: false });
        postLocalRect();
      }
      /*
       * Who shows the other side's video: 'page' (this page, the way it
       * always did) or 'native' (the app, with Agora's native engine; see
       * the app's lib/nativeCallEngine). In 'native' mode this page never
       * subscribes to their camera or screen video, it only reports them.
       */
      var remoteVideoMode = 'page';
      function nativeVideo() {
        return remoteVideoMode === 'native';
      }
      // Their shared screen started, shown by the app: track it and tell the app.
      function noteNativeScreen(user) {
        if (!user || user.uid === myScreenUid) return;
        var changed = !screenUser || screenUser.uid !== user.uid;
        screenUser = user;
        document.body.classList.add('has-screen');
        if (changed) post({ type: 'screen-share', on: true, uid: user.uid });
        postLocalRect();
      }
      async function stopPageRemoteVideo() {
        var remote = document.getElementById('remote');
        if (remote) remote.innerHTML = '';
        var screenEl = document.getElementById('screen');
        if (screenEl) screenEl.innerHTML = '';
        if (!client) return;
        var remotes = client.remoteUsers || [];
        for (var i = 0; i < remotes.length; i++) {
          if (!remotes[i].videoTrack) continue;
          try { await client.unsubscribe(remotes[i], 'video'); } catch (e) {}
        }
      }
      // Back to the page showing their video (the app's native view failed).
      async function showPageRemoteVideo() {
        if (!client || !joinedChannel || currentIsAudio) return;
        var remotes = client.remoteUsers || [];
        for (var i = 0; i < remotes.length; i++) {
          var user = remotes[i];
          if (!user.hasVideo) continue;
          try {
            if (isScreenUid(user.uid)) {
              if (user.uid !== myScreenUid) await handleScreenPublished(client, user, 'video');
              continue;
            }
            if (!user.videoTrack) await client.subscribe(user, 'video');
            if (user.videoTrack) {
              user.videoTrack.play('remote', { fit: 'cover' });
              setLocalFull(false);
            }
          } catch (e) {
            post({ type: 'log', message: 'page video failed: ' + (e && e.message) });
          }
        }
      }
      function setRemoteVideoMode(mode) {
        var next = mode === 'native' ? 'native' : 'page';
        if (next === 'native') document.documentElement.classList.add('native-remote');
        else document.documentElement.classList.remove('native-remote');
        if (next === remoteVideoMode) return;
        remoteVideoMode = next;
        if (next === 'native') stopPageRemoteVideo();
        else showPageRemoteVideo();
      }
      async function handleScreenPublished(c, user, mediaType) {
        // My own screen (sent by the app's native engine) seen from here.
        if (user.uid === myScreenUid) return;
        if (mediaType === 'video' && nativeVideo()) {
          noteNativeScreen(user);
          return;
        }
        try {
          await c.subscribe(user, mediaType);
          if (mediaType === 'video') showScreen(user);
          if (mediaType === 'audio' && user.audioTrack) playRemoteAudioTrack(user.audioTrack);
        } catch (e) {
          post({ type: 'log', message: 'screen subscribe failed: ' + (e && e.message) });
        }
      }
      // Call state the health check below needs.
      var currentIsAudio = true;
      var micMuted = false;
      var videoMuted = false;
      // False for listen-only joins until enableAudio.
      var wantAudio = false;
      var videoEnsuring = false;
      var healthTimer = null;
      // Joined while the call rang (the caller): my camera is sent, my
      // microphone is open but not sent until the other person joins.
      var earlyJoin = false;
      // Publishing runs one step at a time: two overlapping publishes of the
      // same track fail, and the retry path then closed the microphone.
      var publishChain = Promise.resolve();
      function serial(fn) {
        var run = publishChain.then(fn, fn);
        publishChain = run.catch(function () {});
        return run;
      }
      // Bumped by leave() so microphone/camera work started for a call that
      // has since ended never leaves a device open.
      var session = 0;
      var micOpening = null;
      // Echo cancellation, noise suppression and gain control: the same
      // voice processing the web app uses, so both ends sound alike.
      var MIC_CONFIG = { AEC: true, ANS: true, AGC: true };
      // "motion" keeps video smooth on a weak network (drops resolution
      // before frame rate), the way WhatsApp video behaves.
      function cameraConfig() {
        videoSize = wantedVideoSize();
        return { facingMode: facingMode, encoderConfig: videoSize, optimizationMode: 'motion' };
      }

      /*
       * Less internet for a call on mobile data (lib/dataSaver): the camera is
       * sent as 480x360 (up to 320 kbit/s) instead of 640x480 (up to 500).
       * What arrives is decided by the other phone, so this one asks for the
       * same: a short message inside the call. Pages that do not know the
       * message (the website, older apps) ignore it.
       */
      var FULL_VIDEO = '480p_1';
      var LIGHT_VIDEO = '360p_7';
      var LESS_DATA_MESSAGE = 'connect:less-data:';
      var lessData = false;
      var askedForLess = {};
      var videoSize = FULL_VIDEO;
      function wantedVideoSize() {
        for (var uid in askedForLess) if (askedForLess[uid]) return LIGHT_VIDEO;
        return lessData ? LIGHT_VIDEO : FULL_VIDEO;
      }
      function applyVideoSize() {
        var wanted = wantedVideoSize();
        var video = findTrack('video');
        if (!video || wanted === videoSize || typeof video.setEncoderConfiguration !== 'function') return;
        videoSize = wanted;
        try {
          Promise.resolve(video.setEncoderConfiguration(wanted)).catch(function (e) {
            post({ type: 'log', message: 'video size not changed: ' + (e && e.message) });
          });
        } catch (e) {}
      }
      function tellLessData() {
        if (!client || !joinedChannel || currentIsAudio || typeof client.sendStreamMessage !== 'function') return;
        try {
          Promise.resolve(client.sendStreamMessage(LESS_DATA_MESSAGE + (lessData ? '1' : '0'), true)).catch(function () {});
        } catch (e) {}
      }
      // Again a little later: someone just joining may not hear the first one.
      function tellLessDataAgain() {
        var mySession = session;
        tellLessData();
        [1500, 5000].forEach(function (ms) {
          setTimeout(function () { if (mySession === session) tellLessData(); }, ms);
        });
      }
      function setLessData(on) {
        if (on === lessData) return;
        lessData = on;
        applyVideoSize();
        tellLessDataAgain();
      }
      function onLessDataMessage(uid, payload) {
        var text = '';
        try {
          text = typeof payload === 'string' ? payload : String.fromCharCode.apply(null, Array.prototype.slice.call(payload, 0, 64));
        } catch (e) {}
        if (text.indexOf(LESS_DATA_MESSAGE) !== 0) return;
        askedForLess[uid] = text.charAt(LESS_DATA_MESSAGE.length) === '1';
        applyVideoSize();
      }

      function sleep(ms) {
        return new Promise(function (resolve) { setTimeout(resolve, ms); });
      }

      function findTrack(kind) {
        return localTracks.find(function (t) { return t.trackMediaType === kind; });
      }

      function isPublished(track) {
        var published = (client && client.localTracks) || [];
        return published.indexOf(track) !== -1;
      }

      // The OS silenced the capture source (e.g. the audio session switched
      // away from recording). The track stays "live", so trackEnded misses it.
      function trackSilenced(track) {
        try {
          var mst = track && track.getMediaStreamTrack && track.getMediaStreamTrack();
          return !!mst && mst.readyState === 'live' && mst.muted === true;
        } catch (e) {
          return false;
        }
      }

      function trackEnded(track) {
        try {
          var mst = track && track.getMediaStreamTrack && track.getMediaStreamTrack();
          return !!mst && mst.readyState === 'ended';
        } catch (e) {
          return false;
        }
      }

      function playRemoteAudioTrack(track) {
        if (!track) return;
        try {
          track.play('audio-host');
        } catch (e) {
          try { track.play(); } catch (fallbackError) {}
        }
      }

      function playAllRemoteAudio() {
        if (!client) return;
        var remotes = client.remoteUsers || [];
        for (var i = 0; i < remotes.length; i++) {
          var user = remotes[i];
          try {
            if (user.audioTrack) {
              playRemoteAudioTrack(user.audioTrack);
              /*
               * Calling play again after the WebView has joined is intentional:
               * Android can reject the first play while the media session is
               * being established.
               */
              setTimeout(function (track) {
                return function () {
                  playRemoteAudioTrack(track);
                };
              }(user.audioTrack), 250);
            }
          } catch (e) {}
        }
      }

      function tryResumeAudio() {
        try {
          if (typeof AgoraRTC !== 'undefined') {
            AgoraRTC.onAudioAutoplayFailed = function () {
              post({ type: 'log', message: 'audio autoplay failed, retrying remote play' });
              playAllRemoteAudio();
            };
          }
        } catch (e) {}
      }

      function setLocalFull(full) {
        var local = document.getElementById('local');
        if (!local) return;
        if (full) local.classList.add('full');
        else local.classList.remove('full');
        postLocalRect();
      }

      function setAudioOnlyUi(isAudio) {
        var remote = document.getElementById('remote');
        var local = document.getElementById('local');
        if (isAudio) {
          remote.classList.add('audio-only');
          local.classList.add('hidden');
        } else {
          remote.classList.remove('audio-only');
          local.classList.remove('hidden');
        }
        postLocalRect();
      }

      /*
       * The call screen sits on top of this page, so it cannot be touched
       * directly. Tell the app where my small camera view is, so it can put a
       * drag handle over it (see dragLocal), and only while it is the small
       * floating view (not full screen, not an audio call).
       */
      var lastRect = '';
      function postLocalRect() {
        var el = document.getElementById('local');
        if (!el) return;
        var shown = !el.classList.contains('hidden') && !el.classList.contains('full');
        var r = el.getBoundingClientRect();
        var rect = {
          type: 'local-rect',
          shown: shown && r.width > 0 && r.height > 0,
          x: Math.round(r.left),
          y: Math.round(r.top),
          width: Math.round(r.width),
          height: Math.round(r.height),
        };
        var key = JSON.stringify(rect);
        if (key === lastRect) return;
        lastRect = key;
        post(rect);
      }

      function resetLocalPosition() {
        var el = document.getElementById('local');
        if (!el) return;
        el.style.left = '';
        el.style.top = '';
        el.style.right = '';
        el.style.bottom = '';
        el.style.transform = '';
        el.style.transition = '';
      }

      async function stopTracks() {
        for (var i = 0; i < localTracks.length; i++) {
          try { localTracks[i].stop && localTracks[i].stop(); } catch (e) {}
          try { await localTracks[i].close(); } catch (e) {}
        }
        localTracks = [];
      }

      // The leave in progress; join() waits for it before using the client.
      var leaving = null;

      async function leave() {
        session += 1;
        joining = false;
        earlyJoin = false;
        stopHealthCheck();
        setCaptions(false);
        // A recording ends with the call: what it has is kept (not awaited,
        // so leaving stays quick; its last chunk still reaches the app).
        if (rec) recordStop('call-ended');
        wantAudio = false;
        micMuted = false;
        videoMuted = false;
        facingMode = 'user';
        askedForLess = {};
        micSilentChecks = 0;
        // Forget this call's channel, devices and views right away rather
        // than once Agora has finished leaving: the next call can start
        // meanwhile (an incoming call previews its camera), and finishing
        // this leave must not close its devices or clear its views.
        var tracks = localTracks;
        localTracks = [];
        joinedChannel = '';
        joinedUid = null;
        setLocalFull(false);
        resetLocalPosition();
        var remote = document.getElementById('remote');
        if (remote) remote.innerHTML = '';
        hideScreen();
        myScreenUid = -1;
        // Each call says who shows their video (its join); until then the page does.
        remoteVideoMode = 'page';
        document.documentElement.classList.remove('native-remote');
        // Microphone and camera go off now, not once the network has answered:
        // on a slow line or a locked phone they stayed open long after the call.
        closeTracks(tracks);
        var run = (async function () {
          if (client) {
            try { await client.unpublish(tracks); } catch (e) {}
            try { await client.leave(); } catch (e) {}
          }
        })();
        leaving = run;
        try {
          await run;
        } finally {
          if (leaving === run) leaving = null;
        }
        post({ type: 'left' });
      }

      async function createLocalTracks(isAudio) {
        var hasAudio = localTracks.some(function (t) { return t.trackMediaType === 'audio'; });
        var hasVideo = localTracks.some(function (t) { return t.trackMediaType === 'video'; });
        if (isAudio && hasAudio) return;
        if (!isAudio && hasAudio && hasVideo) return;
        await stopTracks();
        var mySession = session;
        var created;
        if (isAudio) {
          created = [await AgoraRTC.createMicrophoneAudioTrack(MIC_CONFIG)];
        } else {
          try {
            created = await AgoraRTC.createMicrophoneAndCameraTracks(MIC_CONFIG, cameraConfig());
          } catch (e) {
            post({ type: 'log', message: 'camera failed, mic only: ' + (e && e.message) });
            created = [await AgoraRTC.createMicrophoneAudioTrack(MIC_CONFIG)];
          }
        }
        // The call ended while the devices were opening: release them.
        if (mySession !== session) {
          closeTracks(created);
          return;
        }
        if (findTrack('audio')) {
          closeTracks(created.filter(function (t) { return t.trackMediaType === 'audio'; }));
          created = created.filter(function (t) { return t.trackMediaType !== 'audio'; });
        }
        // The call went ahead without this slow camera and opened it itself.
        if (findTrack('video')) {
          closeTracks(created.filter(function (t) { return t.trackMediaType === 'video'; }));
          created = created.filter(function (t) { return t.trackMediaType !== 'video'; });
        }
        localTracks = localTracks.concat(created);
        var videoTrack = localTracks.find(function (t) { return t.trackMediaType === 'video'; });
        if (videoTrack) {
          videoTrack.play('local', { fit: 'cover' });
          postLocalRect();
        }
      }

      function closeTracks(tracks) {
        for (var i = 0; i < tracks.length; i++) {
          try { tracks[i].stop && tracks[i].stop(); } catch (e) {}
          try { tracks[i].close(); } catch (e) {}
        }
      }

      /*
       * Opens the microphone (once) without publishing it. join() runs this
       * alongside the channel join instead of after it, so the voice path is
       * ready the moment the join completes. The preview opens both devices in
       * one request, which a camera that hangs never finishes: after a few
       * seconds the voice stops waiting for it.
       */
      function openMicrophone(previewTooSlow) {
        if (previewing && !previewTooSlow) {
          var retry = function () { return openMicrophone(true); };
          return Promise.race([previewing, sleep(4000)]).then(retry, retry);
        }
        if (findTrack('audio')) return Promise.resolve();
        if (micOpening) return micOpening;
        var mySession = session;
        var opening = AgoraRTC.createMicrophoneAudioTrack(MIC_CONFIG).then(function (track) {
          if (mySession !== session || findTrack('audio')) {
            closeTracks([track]);
            return;
          }
          localTracks.push(track);
        }, function (e) {
          post({ type: 'log', message: 'microphone open failed: ' + (e && e.message) });
        });
        micOpening = opening;
        opening.then(function () { if (micOpening === opening) micOpening = null; });
        return opening;
      }

      function publishAudioWithRetry() {
        return serial(publishAudioWithRetryNow);
      }

      async function publishAudioWithRetryNow() {
        if (!client || !joinedChannel) throw new Error('Agora client is not joined');
        var lastError = null;
        // The call these retries belong to: once it has ended they stop. They
        // used to carry on and leave the microphone open after the call.
        var mySession = session;
        for (var attempt = 0; attempt < 3; attempt++) {
          if (mySession !== session) throw new Error('call ended');
          var audioTrack = null;
          try {
            audioTrack = localTracks.find(function (t) {
              return t.trackMediaType === 'audio';
            });
            if (audioTrack && isPublished(audioTrack) && audioTrack.enabled !== false && !trackEnded(audioTrack)) {
              post({ type: 'audio-enabled' });
              return;
            }
            if (!audioTrack) {
              audioTrack = await AgoraRTC.createMicrophoneAudioTrack(MIC_CONFIG);
              if (mySession !== session) {
                closeTracks([audioTrack]);
                throw new Error('call ended');
              }
              localTracks.push(audioTrack);
            }
            await audioTrack.setEnabled(true);
            await client.publish([audioTrack]);
            post({ type: 'audio-enabled' });
            return;
          } catch (e) {
            lastError = e;
            if (audioTrack && attempt < 2) {
              try { await client.unpublish(audioTrack); } catch (unpublishError) {}
              try { audioTrack.stop && audioTrack.stop(); } catch (stopError) {}
              try { await audioTrack.close(); } catch (closeError) {}
              localTracks = localTracks.filter(function (t) { return t !== audioTrack; });
            }
            if (attempt < 2) {
              await new Promise(function (resolve) { setTimeout(resolve, 300); });
            }
          }
        }
        throw lastError || new Error('Microphone publish failed');
      }

      /*
       * Publishes the camera for video calls. join() used to publish only the
       * microphone, so the other side saw no video until a camera switch
       * (the only path that published video). The camera can also still be
       * held by another component when the call starts; retry instead of
       * silently falling back to audio only.
       */
      async function ensureVideoPublished() {
        if (!client || !joinedChannel || currentIsAudio || videoMuted) return;
        if (videoEnsuring) return;
        videoEnsuring = true;
        try {
          await ensureVideoPublishedOnce();
        } finally {
          videoEnsuring = false;
        }
      }

      async function ensureVideoPublishedOnce() {
        var mySession = session;
        var video = findTrack('video');
        if (video && trackEnded(video)) {
          try { if (isPublished(video)) await client.unpublish(video); } catch (e) {}
          try { video.stop(); } catch (e) {}
          try { await video.close(); } catch (e) {}
          localTracks = localTracks.filter(function (t) { return t !== video; });
          video = null;
        }
        for (var attempt = 0; !video && attempt < 5; attempt++) {
          if (mySession !== session) return;
          try {
            video = await AgoraRTC.createCameraVideoTrack(cameraConfig());
            if (mySession !== session) {
              closeTracks([video]);
              return;
            }
            // The preview's slow camera came first: one is enough.
            var previewed = findTrack('video');
            if (previewed) {
              closeTracks([video]);
              video = previewed;
              break;
            }
            localTracks.push(video);
            video.play('local', { fit: 'cover' });
            postLocalRect();
          } catch (e) {
            post({ type: 'log', message: 'camera start failed (attempt ' + (attempt + 1) + '): ' + (e && e.message) });
            await sleep(700 * (attempt + 1));
            if (!client || !joinedChannel || currentIsAudio) return;
          }
        }
        if (!video) {
          post({ type: 'error', message: 'camera unavailable' });
          return;
        }
        await serial(async function () {
          if (!client || !joinedChannel || isPublished(video) || localTracks.indexOf(video) === -1) return;
          try {
            if (!video.enabled) await video.setEnabled(true);
            await client.publish(video);
            post({ type: 'video-published' });
          } catch (e) {
            post({ type: 'error', message: 'camera publish failed: ' + (e && e.message) });
          }
        });
      }

      /*
       * My microphone and camera in one publish: one round trip instead of
       * two. The one-track paths above retry whatever this could not send.
       */
      function publishLocal(mySession) {
        return serial(async function () {
          if (!client || !joinedChannel || mySession !== session) return;
          var list = [];
          var audio = findTrack('audio');
          if (wantAudio && audio && !trackEnded(audio) && !isPublished(audio)) list.push(audio);
          var video = currentIsAudio || videoMuted ? null : findTrack('video');
          if (video && !trackEnded(video) && !isPublished(video)) list.push(video);
          if (!list.length) return;
          try {
            for (var i = 0; i < list.length; i++) {
              if (list[i].enabled === false) await list[i].setEnabled(true);
            }
            await client.publish(list);
            if (list.indexOf(audio) !== -1) post({ type: 'audio-enabled' });
            if (list.indexOf(video) !== -1) post({ type: 'video-published' });
          } catch (e) {
            post({ type: 'log', message: 'publish failed, retrying per track: ' + (e && e.message) });
          }
        });
      }

      /*
       * The caller joined while it rang: the other person is here now (or
       * the app says they answered), so send my voice too.
       */
      function releaseEarlyAudio() {
        if (!earlyJoin) return;
        earlyJoin = false;
        wantAudio = true;
        // Still joining: join() sends it once in (it reads wantAudio).
        if (client && joinedChannel) publishMicrophoneOrReport();
      }

      /* Reports the first frame of their video (call set-up timing). */
      function watchFirstFrame(user) {
        try {
          var track = user.videoTrack;
          if (!track || track.__firstFrameWatched || typeof track.once !== 'function') return;
          track.__firstFrameWatched = true;
          track.once('first-frame-decoded', function () {
            post({ type: 'first-frame', uid: user.uid });
          });
        } catch (e) {}
      }

      /*
       * Everyone already in the channel when I join (the caller, who joined
       * while it rang): their voice and video at once, alongside publishing
       * mine rather than after it.
       */
      function subscribeExisting(isAudio, mySession) {
        var remotes = ((client && client.remoteUsers) || []).slice();
        for (var r = 0; r < remotes.length; r++) {
          if (!isScreenUid(remotes[r].uid)) post({ type: 'user-joined', uid: remotes[r].uid });
        }
        var jobs = [];
        remotes.forEach(function (user) {
          if (isScreenUid(user.uid)) {
            if (user.hasVideo) jobs.push(handleScreenPublished(client, user, 'video'));
            return;
          }
          if (user.hasAudio) {
            jobs.push(client.subscribe(user, 'audio').then(function () {
              if (mySession === session && user.audioTrack) playRemoteAudioTrack(user.audioTrack);
            }));
          }
          if (!isAudio && user.hasVideo) {
            if (nativeVideo()) {
              // The app shows their camera.
              setLocalFull(false);
              post({ type: 'user-published', uid: user.uid, mediaType: 'video' });
            } else {
              jobs.push(client.subscribe(user, 'video').then(function () {
                if (mySession !== session) return;
                if (user.videoTrack) {
                  watchFirstFrame(user);
                  user.videoTrack.play('remote', { fit: 'cover' });
                  setLocalFull(false);
                }
                post({ type: 'user-published', uid: user.uid, mediaType: 'video' });
              }));
            }
          }
        });
        return Promise.all(jobs.map(function (job) {
          return Promise.resolve(job).catch(function (e) {
            post({ type: 'log', message: 'existing remote subscribe failed: ' + (e && e.message) });
          });
        }));
      }

      /*
       * Periodic health check while in a call: keeps remote audio/video
       * playing and replaces local tracks Android stopped (for example when
       * another recorder took the microphone), so voice keeps flowing.
       */
      async function checkCallHealth() {
        if (!client || !joinedChannel) return;
        var remotes = client.remoteUsers || [];
        for (var i = 0; i < remotes.length; i++) {
          var user = remotes[i];
          if (isScreenUid(user.uid)) {
            try {
              if (nativeVideo()) {
                // The app shows it: only make sure the app knows it is on.
                if (user.uid !== myScreenUid && user.hasVideo && (!screenUser || screenUser.uid !== user.uid)) {
                  noteNativeScreen(user);
                }
              } else if (user.uid !== myScreenUid && user.hasVideo && !user.videoTrack) {
                await handleScreenPublished(client, user, 'video');
              } else if (screenUser && screenUser.uid === user.uid && user.videoTrack && !user.videoTrack.isPlaying) {
                showScreen(user);
              }
            } catch (e) {}
            continue;
          }
          try {
            if (user.hasAudio && !user.audioTrack) {
              await client.subscribe(user, 'audio');
            }
            if (user.audioTrack && !user.audioTrack.isPlaying) {
              playRemoteAudioTrack(user.audioTrack);
            }
            if (!currentIsAudio && !nativeVideo() && user.hasVideo && !user.videoTrack) {
              await client.subscribe(user, 'video');
            }
            if (!currentIsAudio && !nativeVideo() && user.videoTrack && !user.videoTrack.isPlaying) {
              user.videoTrack.play('remote', { fit: 'cover' });
            }
          } catch (e) {
            post({ type: 'log', message: 'remote health check failed: ' + (e && e.message) });
          }
        }
        var audio = findTrack('audio');
        // Require two consecutive silent checks (~6s) so a momentary
        // interruption doesn't restart the microphone.
        micSilentChecks = audio && wantAudio && !micMuted && trackSilenced(audio) ? micSilentChecks + 1 : 0;
        var micSilenced = micSilentChecks >= 2;
        if (wantAudio && !micMuted && (!audio || trackEnded(audio) || micSilenced || !isPublished(audio))) {
          if (audio && (trackEnded(audio) || micSilenced)) {
            micSilentChecks = 0;
            post({ type: 'log', message: 'microphone track ended or silenced; restarting it' });
            try { if (isPublished(audio)) await client.unpublish(audio); } catch (e) {}
            try { audio.stop && audio.stop(); } catch (e) {}
            try { await audio.close(); } catch (e) {}
            localTracks = localTracks.filter(function (t) { return t !== audio; });
          }
          try { await publishAudioWithRetry(); } catch (e) {
            post({ type: 'log', message: 'microphone republish failed: ' + (e && e.message) });
          }
        }
        await ensureVideoPublished();
      }

      var healthBusy = false;
      var micSilentChecks = 0;
      function startHealthCheck() {
        if (healthTimer) return;
        healthTimer = setInterval(function () {
          if (healthBusy) return;
          healthBusy = true;
          checkCallHealth().then(function () { healthBusy = false; }, function () { healthBusy = false; });
        }, 3000);
      }

      function stopHealthCheck() {
        if (healthTimer) clearInterval(healthTimer);
        healthTimer = null;
      }

      function bindClientEvents(c) {
        c.on('user-published', async function (user, mediaType) {
          if (isScreenUid(user.uid)) {
            await handleScreenPublished(c, user, mediaType);
            return;
          }
          if (mediaType === 'video' && nativeVideo()) {
            // The app shows their camera; this page only makes room for it.
            setLocalFull(false);
            post({ type: 'user-published', uid: user.uid, mediaType: mediaType });
            postLocalRect();
            return;
          }
          try {
            await c.subscribe(user, mediaType);
            if (mediaType === 'audio' && user.audioTrack) {
              playRemoteAudioTrack(user.audioTrack);
              setTimeout(function (track) {
                return function () {
                  playRemoteAudioTrack(track);
                };
              }(user.audioTrack), 250);
            }
            if (mediaType === 'video' && user.videoTrack) {
              watchFirstFrame(user);
              user.videoTrack.play('remote', { fit: 'cover' });
              setLocalFull(false);
            }
            post({ type: 'user-published', uid: user.uid, mediaType: mediaType });
            postLocalRect();
          } catch (e) {
            post({ type: 'error', message: 'subscribe failed: ' + (e && e.message) });
          }
        });
        // Lets the app tell when the other device is actually in the channel
        // (a listen-only peer never publishes).
        c.on('user-joined', function (user) {
          if (isScreenUid(user.uid)) return;
          post({ type: 'user-joined', uid: user.uid });
          releaseEarlyAudio();
          if (lessData) tellLessDataAgain();
        });
        c.on('stream-message', onLessDataMessage);
        c.on('user-unpublished', function (user, mediaType) {
          if (isScreenUid(user.uid)) {
            if (mediaType === 'video') hideScreen(user.uid);
            return;
          }
          post({ type: 'user-unpublished', uid: user.uid, mediaType: mediaType });
        });
        // reason: "Quit" (left on purpose) or "ServerTimeOut" (connection
        // dropped; they may come back).
        c.on('user-left', function (user, reason) {
          if (isScreenUid(user.uid)) {
            hideScreen(user.uid);
            return;
          }
          post({ type: 'user-left', uid: user.uid, reason: reason || '' });
          delete askedForLess[user.uid];
          applyVideoSize();
        });
        // Lets the call screen show "Reconnecting…" while the link recovers.
        c.on('connection-state-change', function (cur, prev, reason) {
          post({ type: 'connection-state', state: cur, reason: reason || '' });
        });
        c.on('token-privilege-will-expire', function () {
          post({ type: 'token-will-expire' });
        });
        c.on('network-quality', function (stats) {
          post({
            type: 'network-quality',
            uplink: (stats && stats.uplinkNetworkQuality) || 0,
            downlink: (stats && stats.downlinkNetworkQuality) || 0,
          });
        });
      }

      /*
       * Join failures that clear up by themselves: a network blip, or this
       * engine's previous session (the page was reloaded mid-call) that Agora
       * has not timed out yet, which fails the rejoin with UID_CONFLICT for
       * up to ~20 s. Bad tokens / app ids fail the same way every time.
       */
      var RETRYABLE_JOIN_ERRORS = ['UID_CONFLICT', 'CAN_NOT_GET_GATEWAY_SERVER', 'NETWORK_ERROR',
        'NETWORK_TIMEOUT', 'WS_ABORT', 'WS_DISCONNECT', 'WS_ERR'];
      function isRetryableJoinError(e) {
        var message = String((e && e.message) || e || '');
        if (/token|vendor key|dynamic key|app ?id/i.test(message)) return false;
        return RETRYABLE_JOIN_ERRORS.indexOf(String((e && e.code) || '')) !== -1 ||
          /UID_CONFLICT|NETWORK_ERROR|NETWORK_TIMEOUT/.test(message);
      }

      async function joinChannel(appId, channelName, token, uid, mySession) {
        for (var attempt = 1; ; attempt++) {
          try {
            await client.join(appId, channelName, token, uid);
            return;
          } catch (e) {
            if (mySession !== session || attempt >= 8 || !isRetryableJoinError(e)) throw e;
            post({ type: 'log', message: 'join failed (attempt ' + attempt + '), retrying: ' + ((e && (e.code || e.message)) || e) });
            await sleep(Math.min(4000, 1000 * attempt));
            if (mySession !== session) throw e;
          }
        }
      }

      // In the channel but the microphone would not start (in use, denied):
      // stay in the call, so the other side's voice and video still play,
      // and let the health check keep retrying, instead of hanging up.
      async function publishMicrophoneOrReport() {
        try {
          await publishAudioWithRetry();
        } catch (e) {
          post({ type: 'mic-unavailable', message: String((e && e.message) || e) });
        }
      }

      async function join(payload) {
        var appId = payload.appId;
        var token = payload.token;
        var channelName = payload.channelName;
        var uid = payload.uid;
        var isAudio = !!payload.isAudio;
        // The caller joins while the call rings: camera sent, voice held
        // back until the other person joins (releaseEarlyAudio).
        var early = !!payload.early && !isAudio;
        var publishAudio = payload.publishAudio !== false && !early;
        if (payload.remoteVideo) setRemoteVideoMode(payload.remoteVideo);
        myScreenUid = screenUidFor(uid);
        setAudioOnlyUi(isAudio);
        currentIsAudio = isAudio;
        if (early) {
          // A repeated early join must not take back voice already sent.
          if (!(joinedChannel === channelName && joinedUid === uid && wantAudio)) {
            earlyJoin = true;
            wantAudio = false;
          }
        } else {
          earlyJoin = false;
          wantAudio = publishAudio;
        }
        // A fresh join always starts unmuted (the native UI resets isMuted too).
        if (!(client && joinedChannel === channelName && joinedUid === uid)) {
          micMuted = false;
        }

        if (client && joinedChannel === channelName && joinedUid === uid) {
          if (wantAudio) await publishMicrophoneOrReport();
          ensureVideoPublished();
          post({ type: 'joined' });
          startHealthCheck();
          return;
        }

        // Already joining this call (the answer came during the caller's
        // early join): the join in progress reads wantAudio once in.
        if (joining) return;
        joining = true;
        var joinSession = session;

        try {
          // The previous call is still leaving: Agora cannot join meanwhile.
          if (leaving) {
            try { await leaving; } catch (e) {}
          }
          if (joinSession !== session) return;
          if (client && joinedChannel) {
            try { await client.unpublish(localTracks); } catch (e) {}
            try { await client.leave(); } catch (e) {}
            joinedChannel = '';
            joinedUid = null;
          }

          if (!client) {
            client = AgoraRTC.createClient({ mode: 'rtc', codec: 'vp8' });
            bindClientEvents(client);
          }
          var mySession = session;
          // Open the microphone while joining, not after: the two are
          // independent and doing them together connects the call faster.
          // (The early join opens it too, so the voice is ready to send.)
          var micReady = publishAudio || early ? openMicrophone() : null;
          await joinChannel(appId, channelName, token, uid, mySession);
          // The call ended while joining: leave() has left the channel (a
          // second leave here could cut off the next call's join).
          if (mySession !== session) return;
          joinedChannel = channelName;
          joinedUid = uid;
          if (micReady) await micReady;
          tryResumeAudio();
          if (mySession !== session) return;

          // Their tracks (someone already here: the caller who joined while
          // it rang) alongside sending mine, not after it.
          var subscribing = subscribeExisting(isAudio, mySession);
          // wantAudio, not publishAudio: the answer may have come meanwhile.
          await publishLocal(mySession);
          if (wantAudio) await publishMicrophoneOrReport();
          if (mySession !== session) return;

          // Not awaited: camera retries must not delay "joined".
          ensureVideoPublished();

          // Still ringing (early join): the app must not switch to in-call
          // audio yet; it hears "joined" once the call is answered.
          post({ type: earlyJoin ? 'early-joined' : 'joined' });
          if (lessData) tellLessDataAgain();
          startHealthCheck();
          await subscribing;
          if (mySession !== session) return;
          playAllRemoteAudio();
          joining = false;
        } catch (e) {
          // A join aborted by leave() belongs to a call that already ended;
          // reporting it would end the next call instead.
          if (joinSession !== session) return;
          joining = false;
          post({ type: 'error', message: 'join failed: ' + (e && e.message) });
        }
      }

      var previewing = null;
      async function preview(payload) {
        try {
          setAudioOnlyUi(!!payload.isAudio);
          if (!payload.isAudio && !joinedChannel) setLocalFull(true);
          var opening = createLocalTracks(!!payload.isAudio);
          previewing = opening;
          var done = function () { if (previewing === opening) previewing = null; };
          opening.then(done, done);
          await opening;
          post({ type: 'preview-ready' });
        } catch (e) {
          post({ type: 'error', message: 'preview failed: ' + (e && e.message) });
        }
      }

      async function muteAudio(muted) {
        micMuted = muted;
        var track = localTracks.find(function (t) { return t.trackMediaType === 'audio'; });
        if (track) {
          // setMuted keeps the microphone open and the track published, so
          // unmuting is instant and cannot fail to get the microphone back
          // (setEnabled released it). Same as the web app.
          try {
            if (typeof track.setMuted === 'function') await track.setMuted(muted);
            else await track.setEnabled(!muted);
          } catch (e) {}
        }
      }

      async function enableAudio() {
        if (!client || !joinedChannel) throw new Error('The call is not connected');
        wantAudio = true;
        await publishAudioWithRetry();
      }

      function resumeAudio() {
        playAllRemoteAudio();
        try {
          var media = document.querySelectorAll('audio, video');
          for (var i = 0; i < media.length; i++) {
            var promise = media[i].play && media[i].play();
            if (promise && promise.catch) promise.catch(function () {});
          }
        } catch (e) {}
      }

      async function muteVideo(muted) {
        videoMuted = muted;
        var track = localTracks.find(function (t) { return t.trackMediaType === 'video'; });
        if (track) {
          try { await track.setEnabled(!muted); } catch (e) {}
        }
        if (!muted) await ensureVideoPublished();
      }

      async function switchCamera() {
        var nextFacing = facingMode === 'user' ? 'environment' : 'user';
        var oldVideo = localTracks.find(function (t) { return t.trackMediaType === 'video'; });
        // Swap the camera in place: the other side keeps the picture instead
        // of losing it while a new track is published.
        if (oldVideo && !trackEnded(oldVideo) && typeof oldVideo.setDevice === 'function') {
          try {
            await oldVideo.setDevice({ facingMode: nextFacing });
            facingMode = nextFacing;
            return;
          } catch (e) {
            post({ type: 'log', message: 'in-place camera switch failed, reopening: ' + (e && e.message) });
          }
        }
        facingMode = nextFacing;
        try {
          var next = await AgoraRTC.createCameraVideoTrack(cameraConfig());
          if (client && oldVideo) {
            await client.unpublish(oldVideo);
          }
          if (oldVideo) {
            try { oldVideo.stop(); } catch (e) {}
            try { await oldVideo.close(); } catch (e) {}
          }
          localTracks = localTracks.filter(function (t) { return t.trackMediaType !== 'video'; });
          localTracks.push(next);
          next.play('local', { fit: 'cover' });
          if (client && joinedChannel && !videoMuted) await client.publish(next);
        } catch (e) {
          post({ type: 'error', message: 'switch camera failed: ' + (e && e.message) });
        }
      }

      /*
       * Diagnostics (hidden; the call screen turns them on). Once a second:
       * what this page sees of every video and Agora's frame counters, and
       * a ticking marker drawn by the page itself, which shows whether the
       * page reaches the screen at all.
       */
      var diagTimer = null;
      var pageStart = Date.now();
      var DEFAULT_RENDER_MODE = /Android/i.test(navigator.userAgent || '') ? 'canvas' : 'video';
      var renderMode = DEFAULT_RENDER_MODE;
      var canvasTimer = null;
      var NL = String.fromCharCode(10);

      function round(n) { return Math.round(Number(n) || 0); }

      function describeVideo(v, i) {
        var where = v.closest && v.closest('#local') ? 'local' : (v.closest && v.closest('#remote') ? 'remote' : 'other');
        var r = v.getBoundingClientRect();
        var q = null;
        try { q = v.getVideoPlaybackQuality && v.getVideoPlaybackQuality(); } catch (e) {}
        var cs = window.getComputedStyle(v);
        return 'video' + i + ' ' + where + ': ' + (v.paused ? 'PAUSED' : 'playing') +
          ' rs' + v.readyState + ' ' + v.videoWidth + 'x' + v.videoHeight +
          ' t=' + (v.currentTime || 0).toFixed(1) +
          (q ? ' frames ' + q.totalVideoFrames + '/' + q.droppedVideoFrames : '') +
          ' box ' + round(r.width) + 'x' + round(r.height) + '@' + round(r.left) + ',' + round(r.top) +
          ' op ' + cs.opacity + ' ' + cs.visibility;
      }

      function collectDiag() {
        var lines = [];
        var ua = navigator.userAgent || '';
        var ci = ua.indexOf('Chrome/');
        lines.push((ci >= 0 ? ua.slice(ci).split(' ')[0] : ua.slice(0, 60)) + (ua.indexOf('; wv)') !== -1 ? ' webview' : ''));
        lines.push('page ' + round((Date.now() - pageStart) / 1000) + 's ' + document.visibilityState +
          ' win ' + window.innerWidth + 'x' + window.innerHeight + ' dpr ' + (window.devicePixelRatio || 1) +
          ' render ' + renderMode + ' remote ' + remoteVideoMode);
        if (client) {
          lines.push('conn ' + client.connectionState + ' uid ' + joinedUid + ' audioOnly ' + currentIsAudio);
          var stats = {};
          try { stats = client.getRemoteVideoStats() || {}; } catch (e) {}
          var remotes = client.remoteUsers || [];
          for (var i = 0; i < remotes.length; i++) {
            var u = remotes[i];
            var s = stats[u.uid] || {};
            lines.push('remote ' + u.uid + ' hasV ' + (u.hasVideo ? 1 : 0) + ' hasA ' + (u.hasAudio ? 1 : 0) +
              ' track ' + (u.videoTrack ? (u.videoTrack.isPlaying ? 'playing' : 'idle') : 'none') +
              ' | ' + (s.codecType || '?') + ' ' + round(s.receiveResolutionWidth) + 'x' + round(s.receiveResolutionHeight) +
              ' rx ' + round(s.receiveFrameRate) + ' dec ' + round(s.decodeFrameRate) + ' rend ' + round(s.renderFrameRate) +
              ' freeze ' + round(s.totalFreezeTime));
          }
          try {
            var l = client.getLocalVideoStats() || {};
            lines.push('local cap ' + round(l.captureResolutionWidth) + 'x' + round(l.captureResolutionHeight) +
              '@' + round(l.captureFrameRate) + ' send ' + round(l.sendResolutionWidth) + 'x' +
              round(l.sendResolutionHeight) + '@' + round(l.sendFrameRate));
          } catch (e) {}
        }
        var vids = document.querySelectorAll('video');
        for (var j = 0; j < vids.length; j++) lines.push(describeVideo(vids[j], j));
        var localEl = document.getElementById('local');
        if (localEl) {
          var lr = localEl.getBoundingClientRect();
          lines.push('#local [' + localEl.className + '] ' + round(lr.width) + 'x' + round(lr.height));
        }
        return lines.join(NL);
      }

      function tickDiag() {
        var marker = document.getElementById('diag-marker');
        if (marker) marker.textContent = 'PAGE ' + round((Date.now() - pageStart) / 1000) + 's';
        try {
          post({ type: 'diag', text: collectDiag() });
        } catch (e) {
          post({ type: 'diag', text: 'diagnostics failed: ' + (e && e.message) });
        }
      }

      function setDiag(on) {
        var marker = document.getElementById('diag-marker');
        if (diagTimer) clearInterval(diagTimer);
        diagTimer = null;
        if (marker) marker.style.display = on ? 'block' : 'none';
        if (on) {
          tickDiag();
          diagTimer = setInterval(tickDiag, 1000);
        }
      }

      /*
       * Canvas drawing of the other side's video (see canvas.frame in the
       * styles). Timer-driven, not requestAnimationFrame, so it keeps drawing
       * even if the page's own frames stall. Each box (#remote, #screen) gets
       * its own canvas, so the shared-screen layout (camera as a small tile)
       * applies to it unchanged.
       */
      var FRAME_HOSTS = [{ id: 'remote', fit: 'cover' }, { id: 'screen', fit: 'contain' }];

      function frameCanvas(host) {
        var canvas = null;
        for (var i = 0; i < host.children.length; i++) {
          if (host.children[i].tagName === 'CANVAS') { canvas = host.children[i]; break; }
        }
        if (!canvas) {
          // Agora's player and "innerHTML = ''" both touch the box, so the
          // canvas is put back whenever it is missing.
          canvas = document.createElement('canvas');
          canvas.className = 'frame';
          host.appendChild(canvas);
        }
        return canvas;
      }

      function drawFrame(host, fit) {
        var canvas = frameCanvas(host);
        var v = host.querySelector('video');
        var dpr = window.devicePixelRatio || 1;
        var cw = Math.max(1, Math.round(canvas.clientWidth * dpr));
        var ch = Math.max(1, Math.round(canvas.clientHeight * dpr));
        if (canvas.width !== cw || canvas.height !== ch) {
          canvas.width = cw;
          canvas.height = ch;
        }
        var ctx = canvas.getContext('2d');
        if (!ctx) return false;
        if (!v || !v.videoWidth || !v.videoHeight) {
          // Nothing to show: let the box's own background through.
          ctx.clearRect(0, 0, cw, ch);
          return false;
        }
        var scale = fit === 'contain'
          ? Math.min(cw / v.videoWidth, ch / v.videoHeight)
          : Math.max(cw / v.videoWidth, ch / v.videoHeight);
        var dw = v.videoWidth * scale;
        var dh = v.videoHeight * scale;
        ctx.fillStyle = '#000';
        ctx.fillRect(0, 0, cw, ch);
        try { ctx.drawImage(v, (cw - dw) / 2, (ch - dh) / 2, dw, dh); } catch (e) {}
        return true;
      }

      function drawFrames() {
        canvasTimer = null;
        if (renderMode !== 'canvas') return;
        var drew = false;
        for (var i = 0; i < FRAME_HOSTS.length; i++) {
          var host = document.getElementById(FRAME_HOSTS[i].id);
          if (host && drawFrame(host, FRAME_HOSTS[i].fit)) drew = true;
        }
        // Full rate only while a picture is on screen.
        canvasTimer = setTimeout(drawFrames, drew ? 33 : 250);
      }

      function setRenderMode(mode) {
        renderMode = mode === 'canvas' ? 'canvas' : 'video';
        if (renderMode === 'canvas') document.body.classList.add('canvas-mode');
        else document.body.classList.remove('canvas-mode');
        if (canvasTimer) clearTimeout(canvasTimer);
        canvasTimer = null;
        if (renderMode === 'canvas') drawFrames();
      }

      setRenderMode(DEFAULT_RENDER_MODE);

      // While a call rings: let Agora look up the channel's gateway ahead of
      // the join (valid ~2 min, best effort; a failure never slows the join).
      var preloadedAt = {};
      function preloadChannel(cmd) {
        if (!cmd.appId || !cmd.channelName) return;
        if (typeof AgoraRTC === 'undefined' || typeof AgoraRTC.preload !== 'function') return;
        var key = cmd.channelName + ':' + cmd.uid;
        if (preloadedAt[key] && Date.now() - preloadedAt[key] < 100000) return;
        preloadedAt[key] = Date.now();
        var started = Date.now();
        try {
          AgoraRTC.preload(cmd.appId, cmd.channelName, cmd.token || null, cmd.uid).then(function () {
            post({ type: 'log', message: 'preload ' + (Date.now() - started) + 'ms' });
          }).catch(function () {});
        } catch (e) {}
      }

      /*
       * Live captions (the call screen's Captions button). While on, the
       * other person's audio, as this page plays it, goes to the app as
       * 16 kHz 16-bit PCM in base64 ('caption-audio', about 4 a second); the
       * app sends it to the speech server (lib/callCaptions.ts). Only their
       * camera uid's audio, never a shared screen's, and no microphone.
       * Their track is looked up every second: it changes when they rejoin
       * or turn their microphone back on.
       */
      var CAPTION_RATE = 16000;
      var CAPTION_POST_SAMPLES = 4000;
      var captionsOn = false;
      var captionTrack = null;
      var captionTimer = null;
      var captionChunks = [];
      var captionSamples = 0;

      function captionPeerTrack() {
        if (!client) return null;
        var remotes = client.remoteUsers || [];
        for (var i = 0; i < remotes.length; i++) {
          if (isScreenUid(remotes[i].uid)) continue;
          if (remotes[i].audioTrack) return remotes[i].audioTrack;
        }
        return null;
      }

      function flushCaptionAudio() {
        if (!captionSamples) return;
        var pcm = new Int16Array(captionSamples);
        var offset = 0;
        for (var i = 0; i < captionChunks.length; i++) {
          pcm.set(captionChunks[i], offset);
          offset += captionChunks[i].length;
        }
        captionChunks = [];
        captionSamples = 0;
        var bytes = new Uint8Array(pcm.buffer);
        var binary = '';
        for (var j = 0; j < bytes.length; j += 4096) {
          binary += String.fromCharCode.apply(null, bytes.subarray(j, j + 4096));
        }
        post({ type: 'caption-audio', data: btoa(binary) });
      }

      function onCaptionFrame(buffer) {
        if (!captionsOn || !buffer) return;
        try {
          var channels = buffer.numberOfChannels || 1;
          var length = buffer.length;
          var data = [];
          for (var c = 0; c < channels; c++) data.push(buffer.getChannelData(c));
          var ratio = (buffer.sampleRate || CAPTION_RATE) / CAPTION_RATE;
          var count = Math.max(1, Math.floor(length / ratio));
          var out = new Int16Array(count);
          for (var i = 0; i < count; i++) {
            var start = Math.floor(i * ratio);
            var end = Math.min(length, Math.max(start + 1, Math.floor((i + 1) * ratio)));
            var sum = 0;
            for (var k = start; k < end; k++) {
              for (var ch = 0; ch < channels; ch++) sum += data[ch][k] || 0;
            }
            var sample = sum / ((end - start) * channels);
            if (sample > 1) sample = 1;
            else if (sample < -1) sample = -1;
            out[i] = sample < 0 ? sample * 32768 : sample * 32767;
          }
          captionChunks.push(out);
          captionSamples += count;
          if (captionSamples >= CAPTION_POST_SAMPLES) flushCaptionAudio();
        } catch (e) {}
      }

      function detachCaptions() {
        var track = captionTrack;
        captionTrack = null;
        captionChunks = [];
        captionSamples = 0;
        if (!track) return;
        try { track.setAudioFrameCallback(null); } catch (e) {}
      }

      function watchCaptions() {
        if (!captionsOn) return;
        var next = captionPeerTrack();
        if (next === captionTrack) return;
        detachCaptions();
        if (!next || typeof next.setAudioFrameCallback !== 'function') return;
        try {
          next.setAudioFrameCallback(onCaptionFrame, 2048);
          captionTrack = next;
        } catch (e) {
          post({ type: 'log', message: 'captions: audio tap failed: ' + (e && e.message) });
        }
      }

      function setCaptions(on) {
        var wasOn = captionsOn;
        captionsOn = !!on;
        if (!captionsOn) {
          if (captionTimer) clearInterval(captionTimer);
          captionTimer = null;
          detachCaptions();
          return;
        }
        watchCaptions();
        // The app repeats "on" every few seconds (it may have reloaded this page).
        if (!wasOn || !captionTimer) {
          if (captionTimer) clearInterval(captionTimer);
          captionTimer = setInterval(watchCaptions, 1000);
        }
      }

      /*
       * Call recording (the call screen's Record button, once the other
       * person allowed it: the app keeps consent, see lib/callRecording).
       * The recorder engine mixes my microphone with their audio and, in a
       * video call, draws both cameras (or a shared screen) on a canvas.
       * Every second a chunk goes to the app in base64 ('rec-chunk'); the app
       * appends it to the file and answers 'recordAck', so only one chunk at
       * a time waits here and memory stays flat.
       * In 'native' remote video mode (Android video calls) this page does
       * not receive their video, so while recording it subscribes to it
       * off-screen, for the recording only (and to my own shared screen,
       * which the app sends as a second user). Mute, camera off and switch,
       * screen share and rejoining all show up in recSources(), which the
       * recorder reads twice a second.
       */
      var rec = null;
      var recById = {};
      var REC_ACK_MS = 15000;

      function recMediaTrack(t) {
        try { return (t && t.getMediaStreamTrack && t.getMediaStreamTrack()) || null; } catch (e) { return null; }
      }

      function recSources() {
        var r = rec;
        var audio = [];
        var video = { remoteScreen: null, remoteCamera: null, localScreen: null, localCamera: null };
        var micTrack = recMediaTrack(findTrack('audio'));
        if (micTrack) audio.push({ id: micTrack.id, track: micTrack, remote: false });
        var remotes = (client && client.remoteUsers) || [];
        for (var i = 0; i < remotes.length; i++) {
          var user = remotes[i];
          var mine = user.uid === myScreenUid;
          // My own shared screen's sound would be my own device: left out.
          var sound = mine ? null : recMediaTrack(user.audioTrack);
          if (sound) audio.push({ id: sound.id, track: sound, remote: true });
          if (!r || r.kind !== 'video') continue;
          var picture = recMediaTrack(user.videoTrack);
          if (!picture) continue;
          var src = { id: picture.id, track: picture };
          if (mine) video.localScreen = video.localScreen || src;
          else if (isScreenUid(user.uid)) video.remoteScreen = video.remoteScreen || src;
          else video.remoteCamera = video.remoteCamera || src;
        }
        var cam = findTrack('video');
        if (r && r.kind === 'video' && cam && !videoMuted && cam.enabled !== false) {
          var camTrack = recMediaTrack(cam);
          if (camTrack) video.localCamera = { id: camTrack.id, track: camTrack };
        }
        return { audio: audio, video: video, peerName: r ? r.peerName : '', myName: r ? r.myName : '' };
      }

      // Video the recording needs that this page does not receive.
      function recSubscribe() {
        var r = rec;
        if (!r || r.kind !== 'video' || !client || !joinedChannel) return;
        var remotes = client.remoteUsers || [];
        for (var i = 0; i < remotes.length; i++) {
          var user = remotes[i];
          if (!user.hasVideo || user.videoTrack || r.subscribing[user.uid]) continue;
          if (user.uid !== myScreenUid && !nativeVideo()) continue;
          r.subscribing[user.uid] = true;
          (function (u) {
            client.subscribe(u, 'video').then(function () {
              r.subscribed[u.uid] = true;
            }).catch(function (e) {
              post({ type: 'log', message: 'recording: subscribe failed: ' + (e && e.message) });
            }).then(function () {
              delete r.subscribing[u.uid];
            });
          })(user);
        }
      }

      function recUnsubscribe(r) {
        if (!client) return;
        var remotes = client.remoteUsers || [];
        for (var i = 0; i < remotes.length; i++) {
          var user = remotes[i];
          if (!r.subscribed[user.uid] || !user.videoTrack) continue;
          // Back in 'page' mode the page shows their video itself: keep it.
          if (user.uid !== myScreenUid && !nativeVideo()) continue;
          try { client.unsubscribe(user, 'video').catch(function () {}); } catch (e) {}
        }
        r.subscribed = {};
      }

      function recBase64(bytes) {
        var binary = '';
        for (var j = 0; j < bytes.length; j += 8192) {
          binary += String.fromCharCode.apply(null, bytes.subarray(j, j + 8192));
        }
        return btoa(binary);
      }

      function recBytes(blob) {
        if (blob.arrayBuffer) return blob.arrayBuffer().then(function (b) { return new Uint8Array(b); });
        return new Promise(function (resolve, reject) {
          var reader = new FileReader();
          reader.onload = function () { resolve(new Uint8Array(reader.result)); };
          reader.onerror = function () { reject(reader.error); };
          reader.readAsArrayBuffer(blob);
        });
      }

      function recChunk(r, blob, info) {
        return recBytes(blob).then(function (bytes) {
          var msg = { type: 'rec-chunk', id: r.id, seq: info.seq, mimeType: info.mimeType };
          // WebM: room for the length, filled in by the app at the end.
          if (info.seq === 1 && /webm/i.test(info.mimeType || '')) {
            var added = CALL_RECORDER.webmAddDuration(bytes, 0);
            if (added) {
              bytes = added.bytes;
              msg.durationOffset = added.durationOffset;
              msg.timecodeScale = added.timecodeScale;
            }
          }
          msg.bytes = bytes.length;
          msg.data = recBase64(bytes);
          return new Promise(function (resolve, reject) {
            // The app answers once the chunk is in the file. No answer (its
            // JavaScript was stuck) is not an error: it still has the chunk.
            var timer = setTimeout(function () {
              delete r.acks[info.seq];
              post({ type: 'log', message: 'recording: no answer for chunk ' + info.seq });
              resolve();
            }, REC_ACK_MS);
            r.acks[info.seq] = function (error) {
              clearTimeout(timer);
              delete r.acks[info.seq];
              if (error) reject(new Error(String(error)));
              else resolve();
            };
            post(msg);
          });
        });
      }

      function recDone(r) {
        if (r.timer) clearInterval(r.timer);
        r.timer = null;
        recUnsubscribe(r);
        if (rec === r) rec = null;
        setTimeout(function () { delete recById[r.id]; }, 60000);
      }

      async function recordStart(cmd) {
        var id = String(cmd.id || '');
        if (rec) {
          // Asked again (the app reloaded this page's state): report as it is.
          post({ type: 'rec-state', id: rec.id, state: rec.recorder.state(), again: true });
          return;
        }
        if (typeof CALL_RECORDER === 'undefined') {
          post({ type: 'rec-state', id: id, state: 'failed', detail: { error: 'Recording is not available' } });
          return;
        }
        var kind = cmd.kind === 'video' && !currentIsAudio ? 'video' : 'audio';
        var r = {
          id: id, kind: kind, peerName: String(cmd.peerName || ''), myName: String(cmd.myName || ''),
          acks: {}, subscribing: {}, subscribed: {}, timer: null, recorder: null
        };
        rec = r;
        recById[id] = r;
        r.recorder = CALL_RECORDER.createCallRecorder({
          kind: kind,
          size: CALL_RECORDER.recordingSize(window.innerWidth, window.innerHeight),
          getSources: recSources,
          onChunk: function (blob, info) { return recChunk(r, blob, info); },
          onState: function (state, detail) {
            post({ type: 'rec-state', id: r.id, state: state, detail: detail || null });
            if (state === 'stopped' || state === 'failed') recDone(r);
          },
          log: function (text) { post({ type: 'log', message: text }); }
        });
        recSubscribe();
        r.timer = setInterval(recSubscribe, 1000);
        try {
          await r.recorder.start();
        } catch (e) {
          recDone(r);
          post({ type: 'rec-state', id: id, state: 'failed', detail: { error: String(e && e.message || e) } });
        }
      }

      async function recordStop(reason) {
        var r = rec;
        if (!r || !r.recorder) return null;
        return r.recorder.stop(reason || 'stopped');
      }

      function recordAck(cmd) {
        var r = recById[String(cmd.id || '')];
        var fn = r && r.acks[cmd.seq];
        if (fn) fn(cmd.error || null);
      }

      function recordTone(kind) {
        if (typeof CALL_RECORDER === 'undefined') return;
        CALL_RECORDER.playRecordingTone(kind === 'stop' ? 'stop' : 'start');
      }

      window.__agoraHandle = async function (cmd) {
        if (!cmd || !cmd.type) return;
        if (typeof cmd.lessData === 'boolean') setLessData(cmd.lessData);
        try {
          if (cmd.type === 'join') await join(cmd);
          else if (cmd.type === 'preview') await preview(cmd);
          else if (cmd.type === 'preload') preloadChannel(cmd);
          else if (cmd.type === 'leave') await leave();
          else if (cmd.type === 'muteAudio') await muteAudio(!!cmd.muted);
          else if (cmd.type === 'enableAudio') await enableAudio();
          else if (cmd.type === 'resumeAudio') resumeAudio();
          else if (cmd.type === 'muteVideo') await muteVideo(!!cmd.muted);
          else if (cmd.type === 'switchCamera') await switchCamera();
          else if (cmd.type === 'dragLocal') dragLocal(cmd);
          else if (cmd.type === 'diag') setDiag(!!cmd.on);
          else if (cmd.type === 'captions') setCaptions(!!cmd.on);
          else if (cmd.type === 'recordStart') await recordStart(cmd);
          else if (cmd.type === 'recordStop') await recordStop(cmd.reason);
          else if (cmd.type === 'recordAck') recordAck(cmd);
          else if (cmd.type === 'recordTone') recordTone(cmd.kind);
          else if (cmd.type === 'renderMode') setRenderMode(cmd.mode);
          else if (cmd.type === 'remoteVideo') setRemoteVideoMode(cmd.mode);
          // A local call: what the other phone's page said (AGORA_LAN_HTML).
          else if (cmd.type === 'lanSignal') { if (AgoraRTC.lanSignal) AgoraRTC.lanSignal(cmd.channelName, cmd.data, cmd.ip); }
          else if (cmd.type === 'renewToken') {
            if (client && cmd.token) await client.renewToken(cmd.token);
          }
        else if (cmd.type === 'republish') {
          // Attempt to republish existing localTracks if any — defensive recovery
          try {
            if (client && localTracks.length) {
              await client.unpublish(localTracks).catch(function(){});
              try { await client.publish(localTracks); } catch(e) { post({ type: 'log', message: 'republish failed: ' + (e && e.message) }); }
            }
          } catch(e) { post({ type: 'log', message: 'republish err: ' + (e && e.message) }); }
        }
        } catch (e) {
          post({ type: 'error', message: String(e && e.message || e) });
        }
      };

      function onNativeMessage(event) {
        try {
          var data = event && event.data;
          if (typeof data === 'string') data = JSON.parse(data);
          if (data && data.type) window.__agoraHandle(data);
        } catch (e) {}
      }
      document.addEventListener('visibilitychange', function () {
        if (!document.hidden) resumeAudio();
      });
      window.addEventListener('message', onNativeMessage);
      document.addEventListener('message', onNativeMessage);

      var dragLocal = function () {};
      window.addEventListener('resize', function () { postLocalRect(); });

      function enableLocalPreviewDrag() {
        var el = document.getElementById('local');
        if (!el || el.getAttribute('data-drag-ready')) return;
        el.setAttribute('data-drag-ready', '1');

        var dragging = false;
        var pointerId = null;
        var startX = 0;
        var startY = 0;
        var originLeft = 0;
        var originTop = 0;
        var pad = 10;
        var bottomReserve = 108;
        var raf = 0;
        var nextLeft = 0;
        var nextTop = 0;

        function clamp(left, top) {
          var w = el.offsetWidth;
          var h = el.offsetHeight;
          var vw = window.innerWidth || document.documentElement.clientWidth;
          var vh = window.innerHeight || document.documentElement.clientHeight;
          var maxL = Math.max(pad, vw - w - pad);
          var maxT = Math.max(pad, vh - h - bottomReserve);
          return {
            left: Math.min(maxL, Math.max(pad, left)),
            top: Math.min(maxT, Math.max(pad, top)),
          };
        }

        function commit(left, top) {
          el.style.left = left + 'px';
          el.style.top = top + 'px';
          el.style.right = 'auto';
          el.style.bottom = 'auto';
          el.style.transform = 'translate3d(0,0,0)';
        }

        function tick() {
          raf = 0;
          if (!dragging) return;
          el.style.transform = 'translate3d(' + nextLeft + 'px,' + nextTop + 'px,0)';
        }

        function onDown(e) {
          if (el.classList.contains('hidden')) return;
          var t = e.touches ? e.touches[0] : e;
          if (!t) return;
          dragging = true;
          pointerId = e.pointerId;
          startX = t.clientX;
          startY = t.clientY;
          var rect = el.getBoundingClientRect();
          originLeft = rect.left;
          originTop = rect.top;
          nextLeft = 0;
          nextTop = 0;
          el.style.transition = 'none';
          el.style.cursor = 'grabbing';
          try { el.setPointerCapture && e.pointerId != null && el.setPointerCapture(e.pointerId); } catch (err) {}
          if (e.cancelable) e.preventDefault();
          e.stopPropagation();
        }

        function onMove(e) {
          if (!dragging) return;
          if (e.pointerId != null && pointerId != null && e.pointerId !== pointerId) return;
          var t = e.touches ? e.touches[0] : e;
          if (!t) return;
          var pos = clamp(originLeft + (t.clientX - startX), originTop + (t.clientY - startY));
          nextLeft = pos.left - originLeft;
          nextTop = pos.top - originTop;
          if (!raf) raf = requestAnimationFrame(tick);
          if (e.cancelable) e.preventDefault();
        }

        function onUp(e) {
          if (!dragging) return;
          if (e && e.pointerId != null && pointerId != null && e.pointerId !== pointerId) return;
          dragging = false;
          pointerId = null;
          if (raf) {
            cancelAnimationFrame(raf);
            raf = 0;
          }
          var pos = clamp(originLeft + nextLeft, originTop + nextTop);
          el.style.cursor = 'grab';
          el.style.transition = 'left 160ms cubic-bezier(0.22, 1, 0.36, 1), top 160ms cubic-bezier(0.22, 1, 0.36, 1)';
          commit(pos.left, pos.top);
          setTimeout(postLocalRect, 200);
        }

        // The same drag, driven by the app's handle over this view
        // (gesture deltas in CSS px, which match the app's points).
        dragLocal = function (cmd) {
          if (cmd.phase === 'start') {
            if (el.classList.contains('hidden') || el.classList.contains('full')) return;
            onDown({ clientX: 0, clientY: 0, stopPropagation: function () {} });
          } else if (cmd.phase === 'move') {
            onMove({ clientX: Number(cmd.dx) || 0, clientY: Number(cmd.dy) || 0 });
          } else {
            onUp();
          }
        };

        el.addEventListener('pointerdown', onDown, { passive: false });
        window.addEventListener('pointermove', onMove, { passive: false });
        window.addEventListener('pointerup', onUp);
        window.addEventListener('pointercancel', onUp);
        el.addEventListener('touchstart', onDown, { passive: false });
        window.addEventListener('touchmove', onMove, { passive: false });
        window.addEventListener('touchend', onUp);
        window.addEventListener('touchcancel', onUp);
      }

      function waitForSdk() {
        if (window.AgoraRTC) {
          try { AgoraRTC.setLogLevel(4); } catch (e) {}
          if (!client) {
            try {
              client = AgoraRTC.createClient({ mode: 'rtc', codec: 'vp8' });
              bindClientEvents(client);
            } catch (e) {}
          }
          enableLocalPreviewDrag();
          post({ type: 'ready', lan: !!AgoraRTC.lan });
          return;
        }
        setTimeout(waitForSdk, 16);
      }
      waitForSdk();
    })();
  </script>
</body>
</html>`;

/*
 * The page with the recorder engine in it. A function replacement, so "$"
 * in the engine is never read as a replacement pattern.
 */
export const AGORA_WEB_HTML = AGORA_WEB_PAGE.replace('/*@@CALL_RECORDER_ENGINE@@*/', () => CALL_RECORDER_SOURCE);

/*
 * The same page for a call between two phones on one Wi-Fi without internet:
 * Agora's SDK would have to be downloaded, so ours takes its place.
 */
export const AGORA_LAN_HTML = AGORA_WEB_HTML.replace(
  /<!--SDK-->[\s\S]*<!--\/SDK-->/,
  () => `<script>${LAN_RTC_SOURCE}</script>`,
);
