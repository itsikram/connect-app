// Calls between two phones on the same Wi-Fi without internet. The call page
// (lib/agoraWebHtml.ts) talks to an object called AgoraRTC, normally Agora's
// SDK from the internet. For a local call the page gets this one instead: the
// same surface (the part the page uses), but the two phones connect straight
// to each other with the browser's own WebRTC.
//
// What the two pages tell each other goes through the phones' private line
// (lib/lan/hub.ts), so only the friend in the call can take part:
//   hello  I am in the call (re: answering yours); what I send, how I want video
//   pub    what I send now
//   offer / answer / ice / again   setting up the direct connection
//   msg    a small text (Agora's stream messages)
//   beat   still here, while there is no direct connection
//   a, v, va   voice, pictures and "got the picture" over the private line
//   bye    I left
//
// Two things differ from an ordinary WebRTC call:
// - An Android phone takes the other's camera as separate pictures (JPEG, over
//   a data channel) and draws them on a canvas: Android's page stops drawing
//   once hardware-decoded video is on it (see lib/nativeCallEngine.ts).
// - When the phones cannot connect directly (some hotspots, some Android
//   versions hide the phone's own address), voice and small pictures go
//   through the private line. That one works, or they would not be in a call.
//
// ES5-style script text, no backslashes, backticks or dollar-braces in it.

export const LAN_RTC_SOURCE = `
function createLanRtc(env) {
  var DOWN_BEFORE_LINK_MS = 1800;
  var OFFER_AGAIN_MS = 5000;
  var SLOW_OFFER_AGAIN_MS = 10000;
  var REPEAT_OFFER_MS = 6000;
  var REPEAT_OFFER_MOST_MS = 30000;
  var BEAT_MS = 2000;
  var QUIET_MS = 5000;
  var GONE_MS = 20000;
  var VOICE_GAP_MS = 350;
  var CHUNK = 16000;
  var LINK_RATE = 16000;
  var LINK_SAMPLES = 1280;
  // How many pieces of voice (80 ms each) may be on their way over the private
  // line: fewer when they arrive late, so a slow phone does not hear old voice.
  var VOICE_AHEAD = 12;
  var VOICE_LEAST = 3;
  var VOICE_LATE_MS = 700;
  var SLOW_MS = 500; // a picture that takes longer than this: their phone is slow
  var SIZES = { '480p_1': [640, 480, 1200], '360p_7': [480, 360, 500] };
  // Pictures for Android: longest side, JPEG quality, how many a second.
  var LEVELS = [[640, 0.62, 15], [480, 0.55, 15], [360, 0.5, 12]];
  var LINK_LEVEL = [320, 0.45, 6];

  var api = null;
  var clients = [];
  var audioContext = null;

  function now() { return Date.now(); }
  function randomId() {
    var bytes = new Uint8Array(9);
    crypto.getRandomValues(bytes);
    return btoa(String.fromCharCode.apply(null, bytes));
  }
  function quiet(promise) { if (promise && promise.catch) promise.catch(function () {}); }
  function toBase64(bytes) {
    var out = '';
    for (var i = 0; i < bytes.length; i += 8192) out += String.fromCharCode.apply(null, bytes.subarray(i, i + 8192));
    return btoa(out);
  }
  function fromBase64(text) {
    var raw = atob(text);
    var bytes = new Uint8Array(raw.length);
    for (var i = 0; i < raw.length; i++) bytes[i] = raw.charCodeAt(i);
    return bytes;
  }
  function blobBytes(blob) {
    if (blob.arrayBuffer) return blob.arrayBuffer().then(function (b) { return new Uint8Array(b); });
    return new Promise(function (resolve, reject) {
      var reader = new FileReader();
      reader.onload = function () { resolve(new Uint8Array(reader.result)); };
      reader.onerror = function () { reject(reader.error); };
      reader.readAsArrayBuffer(blob);
    });
  }
  function sound() {
    if (!audioContext) {
      var C = window.AudioContext || window.webkitAudioContext;
      if (!C) return null;
      try { audioContext = new C(); } catch (e) { return null; }
    }
    if (audioContext.state !== 'running' && audioContext.resume) quiet(audioContext.resume());
    return audioContext;
  }
  function hostOf(host) { return typeof host === 'string' ? document.getElementById(host) : host; }
  function videoElement(fit, mirror) {
    var v = document.createElement('video');
    v.autoplay = true;
    v.muted = true;
    v.playsInline = true;
    v.setAttribute('playsinline', '');
    v.style.cssText = 'position:absolute;left:0;top:0;width:100%;height:100%;object-fit:' + (fit || 'cover') + (mirror ? ';transform:scaleX(-1)' : '');
    return v;
  }
  function emitter(self) {
    var handlers = {};
    self.on = function (name, fn) { (handlers[name] = handlers[name] || []).push(fn); };
    self.off = function (name, fn) { handlers[name] = (handlers[name] || []).filter(function (f) { return f !== fn && f.first !== fn; }); };
    self.once = function (name, fn) {
      var wrapped = function () { self.off(name, fn); fn.apply(null, arguments); };
      wrapped.first = fn;
      self.on(name, wrapped);
    };
    self.fire = function (name) {
      var args = Array.prototype.slice.call(arguments, 1);
      (handlers[name] || []).slice().forEach(function (fn) {
        try { fn.apply(null, args); } catch (e) { env.log('local call: ' + name + ' failed: ' + (e && e.message)); }
      });
    };
  }

  // ------------------------------------------------- my microphone and camera

  function micConstraints(config) {
    config = config || {};
    return { echoCancellation: config.AEC !== false, noiseSuppression: config.ANS !== false, autoGainControl: config.AGC !== false };
  }
  function cameraConstraints(config) {
    var size = SIZES[config.encoderConfig] || SIZES['480p_1'];
    return { facingMode: config.facingMode || 'user', width: { ideal: size[0] }, height: { ideal: size[1] }, frameRate: { ideal: 20, max: 30 } };
  }
  function openDevice(kind, config) {
    return navigator.mediaDevices
      .getUserMedia(kind === 'audio' ? { audio: micConstraints(config) } : { video: cameraConstraints(config) })
      .then(function (stream) { return stream.getTracks()[0]; });
  }

  function LocalTrack(kind, media, config) {
    emitter(this);
    this.trackMediaType = kind;
    this.enabled = true;
    this.muted = false;
    this.config = config || {};
    this.media = media;
    this.closed = false;
    this.element = null;
    this.changed = null;
    this.work = Promise.resolve();
    var self = this;
    Object.defineProperty(this, 'isPlaying', { get: function () { return !!(self.element && self.element.isConnected); } });
  }
  LocalTrack.prototype = {
    getMediaStreamTrack: function () { return this.media; },
    live: function () { return !this.closed && this.enabled && !this.muted && !!this.media && this.media.readyState === 'live'; },
    tell: function () { if (this.changed) this.changed(); },
    take: function (media) {
      this.media = media;
      this.show();
      this.tell();
    },
    show: function () {
      if (!this.element) return;
      this.element.srcObject = this.media && this.media.readyState === 'live' ? new MediaStream([this.media]) : null;
      this.element.style.transform = this.config.facingMode === 'environment' ? 'none' : 'scaleX(-1)';
      if (this.element.srcObject) quiet(this.element.play());
    },
    play: function (host, options) {
      if (this.trackMediaType !== 'video') return;
      var box = hostOf(host);
      if (!box) return;
      if (!this.element) this.element = videoElement(options && options.fit, true);
      if (this.element.parentNode !== box) box.appendChild(this.element);
      this.show();
    },
    stop: function () {
      var element = this.element;
      this.element = null;
      if (!element) return;
      element.srcObject = null;
      if (element.parentNode) element.parentNode.removeChild(element);
    },
    close: function () {
      this.closed = true;
      this.stop();
      if (this.media) this.media.stop();
      this.tell();
    },
    // One change of the device at a time.
    inTurn: function (fn) {
      var next = this.work.then(fn, fn);
      this.work = next.catch(function () {});
      return next;
    },
    setMuted: function (muted) {
      this.muted = !!muted;
      if (this.media) this.media.enabled = !this.muted && this.enabled;
      this.tell();
      return Promise.resolve();
    },
    setEnabled: function (on) {
      var self = this;
      return this.inTurn(function () {
        if (self.closed || self.enabled === !!on) return undefined;
        if (self.trackMediaType === 'audio') {
          self.enabled = !!on;
          if (self.media) self.media.enabled = self.enabled && !self.muted;
          self.tell();
          return undefined;
        }
        if (!on) {
          // The camera goes off, its light too.
          self.enabled = false;
          self.media.stop();
          self.show();
          self.tell();
          return undefined;
        }
        return openDevice('video', self.config).then(function (media) {
          if (self.closed) { media.stop(); return; }
          self.enabled = true;
          self.take(media);
        });
      });
    },
    setDevice: function (device) {
      var self = this;
      return this.inTurn(function () {
        var before = self.config;
        var next = {};
        for (var key in before) next[key] = before[key];
        next.facingMode = device && device.facingMode;
        // Phones do not open two cameras at once: the old one goes first.
        if (self.media) self.media.stop();
        return openDevice('video', next).then(function (media) {
          if (self.closed) { media.stop(); return; }
          self.config = next;
          self.take(media);
        }, function (error) {
          return openDevice('video', before).then(function (media) {
            if (self.closed) media.stop(); else self.take(media);
            throw error;
          });
        });
      });
    },
    setEncoderConfiguration: function (name) {
      this.config.encoderConfig = name;
      var size = SIZES[name] || SIZES['480p_1'];
      if (!this.media || !this.media.applyConstraints) return Promise.resolve();
      return this.media.applyConstraints({ width: { ideal: size[0] }, height: { ideal: size[1] }, frameRate: { ideal: 20, max: 30 } });
    }
  };

  // ------------------------------------------------- their voice and video

  function RemoteAudio(peer) {
    this.peer = peer;
    this.element = null;
    this.source = null;
    var self = this;
    Object.defineProperty(this, 'isPlaying', { get: function () { return !!(self.element && self.element.isConnected && !self.element.paused); } });
  }
  RemoteAudio.prototype = {
    getMediaStreamTrack: function () { return this.source; },
    // Their voice comes over the direct connection, or over the private line.
    update: function () {
      var peer = this.peer;
      var line = peer.linkVoice;
      var byLink = line && line.heardAt && (!peer.direct || now() - line.heardAt < VOICE_GAP_MS);
      var source = (byLink && line.track) || peer.media.audio || null;
      if (source === this.source) return;
      this.source = source;
      if (this.element) {
        this.element.srcObject = source ? new MediaStream([source]) : null;
        if (source) this.start();
      }
    },
    start: function () {
      var started = this.element.play();
      if (started && started.catch) started.catch(function () {
        if (typeof api.onAudioAutoplayFailed === 'function') setTimeout(api.onAudioAutoplayFailed, 500);
      });
    },
    play: function (host) {
      var box = hostOf(host) || document.body;
      if (!this.element) {
        this.element = document.createElement('audio');
        this.element.autoplay = true;
        this.element.setAttribute('playsinline', '');
      }
      if (this.element.parentNode !== box) box.appendChild(this.element);
      this.update();
      if (this.source && !this.element.srcObject) this.element.srcObject = new MediaStream([this.source]);
      if (this.source) this.start();
    },
    stop: function () {
      var element = this.element;
      this.element = null;
      if (!element) return;
      element.srcObject = null;
      if (element.parentNode) element.parentNode.removeChild(element);
    }
  };

  function RemoteVideo(peer) {
    emitter(this);
    this.peer = peer;
    this.box = document.createElement('div');
    this.box.style.cssText = 'position:absolute;left:0;top:0;width:100%;height:100%;overflow:hidden';
    this.element = null; // their video, played by the page
    this.canvas = null; // their pictures, drawn by us
    this.fit = 'cover';
    this.pictureAt = 0;
    this.busy = false;
    this.waiting = null;
    this.first = false;
    this.captured = null;
    var self = this;
    Object.defineProperty(this, 'isPlaying', { get: function () { return self.box.isConnected; } });
  }
  RemoteVideo.prototype = {
    getMediaStreamTrack: function () {
      if (this.canvas && now() - this.pictureAt < 3000) {
        if (!this.captured && this.canvas.captureStream) this.captured = this.canvas.captureStream(15).getVideoTracks()[0];
        return this.captured || null;
      }
      return this.peer.media.video || null;
    },
    seen: function () {
      if (this.first) return;
      this.first = true;
      this.fire('first-frame-decoded');
    },
    update: function () {
      var media = this.peer.media.video;
      if (env.android || !media || !this.box.isConnected) return;
      var self = this;
      if (!this.element) {
        this.element = videoElement(this.fit, false);
        this.element.addEventListener('loadeddata', function () { self.seen(); });
        this.box.insertBefore(this.element, this.box.firstChild);
      }
      if (!this.element.srcObject || this.element.srcObject.getTracks()[0] !== media) this.element.srcObject = new MediaStream([media]);
      quiet(this.element.play());
      // Pictures cover the video only while they keep coming.
      if (this.canvas) this.canvas.style.display = now() - this.pictureAt < 2500 ? 'block' : 'none';
    },
    play: function (host, options) {
      var box = hostOf(host);
      if (!box) return;
      this.fit = (options && options.fit) || 'cover';
      if (this.box.parentNode !== box) box.appendChild(this.box);
      this.update();
    },
    stop: function () {
      if (this.element) this.element.srcObject = null;
      if (this.captured) this.captured.stop();
      this.captured = null;
      if (this.box.parentNode) this.box.parentNode.removeChild(this.box);
    },
    picture: function (bytes) {
      // Slower than they come: the newest one next, the others are skipped.
      if (this.busy) { this.waiting = bytes; return; }
      this.busy = true;
      var self = this;
      var blob = new Blob([bytes], { type: 'image/jpeg' });
      var done = function () {
        self.busy = false;
        var next = self.waiting;
        self.waiting = null;
        if (next) self.picture(next);
      };
      var draw = function (image, width, height) {
        if (!width || !height) return;
        if (!self.canvas) {
          self.canvas = document.createElement('canvas');
          self.box.appendChild(self.canvas);
        }
        var canvas = self.canvas;
        if (canvas.width !== width || canvas.height !== height) { canvas.width = width; canvas.height = height; }
        canvas.style.cssText = 'display:block;position:absolute;left:0;top:0;width:100%;height:100%;object-fit:' + self.fit;
        canvas.getContext('2d').drawImage(image, 0, 0, width, height);
        self.pictureAt = now();
        self.seen();
      };
      if (window.createImageBitmap) {
        createImageBitmap(blob).then(function (bitmap) {
          draw(bitmap, bitmap.width, bitmap.height);
          if (bitmap.close) bitmap.close();
        }).then(done, done);
        return;
      }
      var url = URL.createObjectURL(blob);
      var image = new Image();
      image.onload = function () { draw(image, image.naturalWidth, image.naturalHeight); URL.revokeObjectURL(url); done(); };
      image.onerror = function () { URL.revokeObjectURL(url); done(); };
      image.src = url;
    }
  };

  // -------------------------------------------- over the private line instead

  // One byte for a sample instead of two, finer where it is quiet (as telephones do it).
  function toByte(x) { return Math.round(((x < 0 ? -1 : 1) * Math.log(1 + 255 * Math.abs(x)) / Math.log(256) + 1) * 127.5); }
  function fromByte(b) { var y = b / 127.5 - 1; return (y < 0 ? -1 : 1) * (Math.pow(256, Math.abs(y)) - 1) / 255; }

  /** My microphone as 16 kHz voice, a piece every 80 ms; small: in one byte a sample. */
  function voiceOut(media, small, send) {
    var ctx = sound();
    if (!ctx) return null;
    var source = ctx.createMediaStreamSource(new MediaStream([media]));
    var tap = ctx.createScriptProcessor(2048, 1, 1);
    var silent = ctx.createGain();
    silent.gain.value = 0;
    var piece = small ? new Uint8Array(LINK_SAMPLES) : new Int16Array(LINK_SAMPLES);
    var filled = 0;
    var at = 0; // where the next 16 kHz sample is, in this block
    tap.onaudioprocess = function (event) {
      var input = event.inputBuffer.getChannelData(0);
      var step = ctx.sampleRate / LINK_RATE;
      while (at < input.length) {
        // The mean of the samples it stands for: simple, and enough for voice.
        var from = Math.floor(at);
        var to = Math.min(input.length, Math.max(from + 1, Math.floor(at + step)));
        var sum = 0;
        for (var i = from; i < to; i++) sum += input[i];
        var value = Math.max(-1, Math.min(1, sum / (to - from)));
        piece[filled++] = small ? toByte(value) : value * 32767;
        at += step;
        if (filled === LINK_SAMPLES) {
          filled = 0;
          if (media.enabled) send(toBase64(new Uint8Array(piece.buffer.slice(0))));
        }
      }
      at -= input.length;
    };
    source.connect(tap);
    tap.connect(silent);
    silent.connect(ctx.destination);
    return {
      media: media,
      stop: function () {
        tap.onaudioprocess = null;
        try { source.disconnect(); tap.disconnect(); silent.disconnect(); } catch (e) {}
      }
    };
  }

  /** Their voice from the private line, as a track like any other. */
  function voiceIn() {
    var ctx = sound();
    if (!ctx) return null;
    var out = ctx.createMediaStreamDestination();
    var head = 0;
    return {
      track: out.stream.getAudioTracks()[0],
      heardAt: 0,
      play: function (text, small) {
        var bytes = fromBase64(text);
        var samples = small ? bytes : new Int16Array(bytes.buffer, 0, bytes.length >> 1);
        if (!samples.length) return;
        this.heardAt = now();
        sound();
        // A little ahead, so an uneven line does not crackle; never far behind.
        if (head < ctx.currentTime + 0.02) head = ctx.currentTime + 0.12;
        if (head > ctx.currentTime + 0.7) return;
        var buffer = ctx.createBuffer(1, samples.length, LINK_RATE);
        var channel = buffer.getChannelData(0);
        for (var i = 0; i < samples.length; i++) channel[i] = small ? fromByte(samples[i]) : samples[i] / 32768;
        var node = ctx.createBufferSource();
        node.buffer = buffer;
        node.connect(out);
        node.start(head);
        head += buffer.duration;
      },
      stop: function () { out.stream.getTracks().forEach(function (t) { t.stop(); }); }
    };
  }

  /** My camera as pictures. put(bytes) says whether there was room for it. */
  function picturesOut(media, level, put) {
    var v = videoElement('cover', false);
    v.style.cssText = 'position:absolute;left:0;top:0;width:2px;height:2px;opacity:0.01;pointer-events:none';
    v.srcObject = new MediaStream([media]);
    document.body.appendChild(v);
    quiet(v.play());
    var canvas = document.createElement('canvas');
    var ctx = canvas.getContext('2d');
    var busy = false;
    var stopped = false;
    var index = 0;
    var fixed = level;
    var tried = 0;
    var placed = 0;
    var checkedAt = now();
    var goodSince = now();
    var nextAt = 0;
    function current() { return fixed || LEVELS[index]; }
    function tune() {
      var spent = now() - checkedAt;
      if (fixed || spent < 3000) return;
      var enough = placed / (spent / 1000) > current()[2] * 0.6;
      if (!enough && tried && index < LEVELS.length - 1) { index += 1; goodSince = now(); }
      else if (!enough) goodSince = now();
      else if (index > 0 && now() - goodSince > 20000) { index -= 1; goodSince = now(); }
      tried = 0;
      placed = 0;
      checkedAt = now();
    }
    var timer = setInterval(function () {
      var at = now();
      if (busy || at < nextAt || !v.videoWidth || v.readyState < 2) return;
      var want = current();
      nextAt = Math.max(at - 20, nextAt) + 1000 / want[2];
      tried += 1;
      tune();
      if (!put(null)) return;
      var scale = Math.min(1, want[0] / Math.max(v.videoWidth, v.videoHeight));
      var width = Math.max(2, Math.round(v.videoWidth * scale));
      var height = Math.max(2, Math.round(v.videoHeight * scale));
      if (canvas.width !== width || canvas.height !== height) { canvas.width = width; canvas.height = height; }
      try { ctx.drawImage(v, 0, 0, width, height); } catch (e) { return; }
      busy = true;
      canvas.toBlob(function (blob) {
        if (!blob || stopped) { busy = false; return; }
        blobBytes(blob).then(function (bytes) {
          if (!stopped && put(bytes)) placed += 1;
        }).catch(function () {}).then(function () { busy = false; });
      }, 'image/jpeg', want[1]);
    }, 15);
    return {
      media: media,
      level: level,
      stop: function () {
        stopped = true;
        clearInterval(timer);
        v.srcObject = null;
        if (v.parentNode) v.parentNode.removeChild(v);
      }
    };
  }

  // --------------------------------------------------------------- the call

  // A phone can hide its own address behind a made-up ".local" name, which
  // needs a kind of traffic many Wi-Fis block. We know the address already:
  // it is where the private line goes.
  function withAddress(candidate, ip) {
    var parts = String((candidate && candidate.candidate) || '').split(' ');
    if (!ip || parts.length < 8 || !/[.]local$/i.test(parts[4])) return null;
    parts[4] = ip;
    return { candidate: parts.join(' '), sdpMid: candidate.sdpMid, sdpMLineIndex: candidate.sdpMLineIndex, usernameFragment: candidate.usernameFragment };
  }

  function Client() {
    emitter(this);
    this.remoteUsers = [];
    this.localTracks = [];
    this.connectionState = 'DISCONNECTED';
    this.channel = '';
    this.uid = 0;
    this.sid = '';
    this.ip = '';
    this.peer = null;
    this.timer = null;
    clients.push(this);
  }
  Client.prototype = {
    state: function (next, reason) {
      var before = this.connectionState;
      if (before === next) return;
      this.connectionState = next;
      this.fire('connection-state-change', next, before, reason || '');
    },
    say: function (message) {
      if (!this.channel) return;
      message.sid = this.sid;
      if (this.peer) message.to = this.peer.sid;
      env.send(this.channel, message);
    },
    published: function (kind) {
      return this.localTracks.find(function (t) { return t.trackMediaType === kind; }) || null;
    },
    pub: function () {
      var audio = this.published('audio');
      var video = this.published('video');
      return { audio: !!(audio && audio.live()), video: !!(video && video.live()) };
    },
    hello: function (answering) {
      this.say({ t: 'hello', uid: this.uid, want: env.android ? 'pictures' : 'video', counts: true, re: !!answering, pub: this.pub() });
    },

    join: function (appId, channel, token, uid) {
      if (this.channel) return Promise.reject(new Error('Already in a call'));
      this.channel = channel;
      this.uid = uid;
      this.sid = randomId();
      this.askedAt = now();
      var self = this;
      this.timer = setInterval(function () { self.tick(); }, 500);
      this.state('CONNECTED');
      this.hello(false);
      return Promise.resolve(uid);
    },
    leave: function () {
      if (!this.channel) return Promise.resolve();
      this.say({ t: 'bye' });
      this.dropPeer(null);
      clearInterval(this.timer);
      this.timer = null;
      this.localTracks.forEach(function (t) { t.changed = null; });
      this.localTracks = [];
      this.channel = '';
      this.state('DISCONNECTED', 'LEAVE');
      return Promise.resolve();
    },

    publish: function (tracks) {
      var self = this;
      if (!this.channel) return Promise.reject(new Error('Not in a call'));
      [].concat(tracks).forEach(function (track) {
        if (self.localTracks.indexOf(track) !== -1) return;
        self.localTracks = self.localTracks.filter(function (t) { return t.trackMediaType !== track.trackMediaType; }).concat(track);
        track.changed = function () { self.sync(); };
      });
      this.sync();
      return Promise.resolve();
    },
    unpublish: function (tracks) {
      var gone = tracks ? [].concat(tracks) : this.localTracks.slice();
      this.localTracks = this.localTracks.filter(function (t) {
        if (gone.indexOf(t) === -1) return true;
        t.changed = null;
        return false;
      });
      this.sync();
      return Promise.resolve();
    },
    subscribe: function (user, kind) {
      var peer = this.peer;
      if (!peer || peer.user !== user) return Promise.reject(new Error('They left'));
      if (kind === 'audio') {
        user.audioTrack = user.audioTrack || new RemoteAudio(peer);
        user.audioTrack.update();
        return Promise.resolve(user.audioTrack);
      }
      user.videoTrack = user.videoTrack || new RemoteVideo(peer);
      return Promise.resolve(user.videoTrack);
    },
    unsubscribe: function (user, kind) {
      var name = kind === 'audio' ? 'audioTrack' : 'videoTrack';
      if (user[name]) user[name].stop();
      user[name] = undefined;
      return Promise.resolve();
    },
    renewToken: function () { return Promise.resolve(); },
    sendStreamMessage: function (text) {
      this.say({ t: 'msg', text: String(text).slice(0, 500) });
      return Promise.resolve();
    },
    getRemoteVideoStats: function () { return {}; },
    getLocalVideoStats: function () { return {}; },

    // ------------------------------------------------------- the other phone

    receive: function (m, ip) {
      if (!m || !m.t || !m.sid || m.sid === this.sid) return;
      if (ip) this.ip = ip;
      var peer = this.peer;
      if (m.t === 'hello') {
        if (!peer || peer.sid !== m.sid) peer = this.meet(m);
        else peer.heardAt = now();
        if (!m.re) this.hello(true);
        this.theirs(peer, m.pub || {});
        this.sync();
        return;
      }
      if (!peer || peer.sid !== m.sid) {
        if (m.t !== 'bye') this.hello(false);
        return;
      }
      if (m.to && m.to !== this.sid) return;
      peer.heardAt = now();
      var self = this;
      if (m.t === 'bye') this.dropPeer('Quit');
      else if (m.t === 'pub') this.theirs(peer, m.pub || {});
      else if (m.t === 'msg') this.fire('stream-message', peer.user.uid, String(m.text || ''));
      else if (m.t === 'offer' || m.t === 'answer') {
        if (m.t === 'offer') peer.newest = m.n;
        peer.steps = peer.steps.then(function () { return self.described(peer, m); }).catch(function (e) { env.log('local call: ' + m.t + ' failed: ' + (e && e.message)); });
      } else if (m.t === 'ice') {
        // After the offer or answer it belongs to, which may still be at work.
        peer.steps = peer.steps.then(function () { return self.candidate(peer, m.c); }).catch(function () {});
      }
      else if (m.t === 'again') { if (peer.offers && !peer.direct && !peer.waiting && now() - peer.answeredAt > OFFER_AGAIN_MS) this.offer(peer); }
      else if (m.t === 'a') {
        // Told now and then how far I am, so they do not send more than I can follow.
        var number = Number(m.n) || 0;
        if (number - peer.voiceTold >= 2 || number < peer.voiceTold || now() - peer.voiceGotAt > 600) { peer.voiceTold = number; this.say({ t: 'aa', n: number }); }
        peer.voiceGotAt = now();
        this.voice(peer, m.d, m.u === 1);
      } else if (m.t === 'aa') {
        var heard = Math.min(peer.voiceSent, Number(m.n) || 0);
        var took = peer.voiceTimes[heard] ? now() - peer.voiceTimes[heard] : 0;
        if (took > VOICE_LATE_MS) peer.ahead = Math.max(VOICE_LEAST, peer.ahead - 1);
        else if (took && took < VOICE_LATE_MS / 2) peer.ahead = Math.min(VOICE_AHEAD, peer.ahead + 1);
        peer.voiceAcked = Math.max(peer.voiceAcked, heard);
        Object.keys(peer.voiceTimes).forEach(function (n) { if (Number(n) <= peer.voiceAcked) delete peer.voiceTimes[n]; });
      }
      else if (m.t === 'v') {
        this.say({ t: 'va', n: m.n });
        if (peer.user.videoTrack) peer.user.videoTrack.picture(fromBase64(m.d));
      } else if (m.t === 'va') {
        var shown = Number(m.n) || 0;
        if (peer.sentTimes[shown]) {
          peer.lag = now() - peer.sentTimes[shown];
          // A slow phone gets twice as long to do everything else.
          peer.restUntil = peer.lag > SLOW_MS ? now() + Math.min(peer.lag * 2, 6000) : 0;
        }
        peer.acked = Math.max(peer.acked, shown);
        Object.keys(peer.sentTimes).forEach(function (n) { if (Number(n) <= peer.acked) delete peer.sentTimes[n]; });
      }
    },

    meet: function (m) {
      // The same person again (their page started anew): they never left.
      var user = this.peer && this.peer.user.uid === m.uid ? this.peer.user : null;
      if (this.peer) {
        if (user) this.closePeer(this.peer);
        else this.dropPeer('Quit');
      }
      var fresh = !user;
      user = user || { uid: m.uid, hasAudio: false, hasVideo: false, audioTrack: undefined, videoTrack: undefined };
      var peer = {
        sid: m.sid, user: user, want: m.want, offers: this.sid > m.sid, pc: null, senders: {}, channel: null,
        media: { audio: null, video: null }, steps: Promise.resolve(), early: [], described: false,
        direct: false, downAt: now(), heardAt: now(), beatAt: 0, tries: 0, askedAt: now(),
        waiting: false, saidAt: 0, repeatAfter: 0, answeredAt: 0, newest: 0,
        linkVoice: null, voice: null, pictures: null, pieces: null, sent: 0, acked: 0, sentTimes: {}, lag: 0, restUntil: 0,
        counts: m.counts === true, ahead: VOICE_AHEAD / 2, voiceTimes: {}, voiceSent: 0, voiceAcked: 0, voiceSentAt: 0, voiceTold: 0, voiceGotAt: 0, frame: 0, told: '', voiceTimer: null
      };
      this.peer = peer;
      ['audioTrack', 'videoTrack'].forEach(function (name) {
        if (user[name]) user[name].peer = peer;
      });
      if (fresh) {
        this.remoteUsers = [user];
        this.fire('user-joined', user);
      }
      if (typeof RTCPeerConnection !== 'undefined' && this.peer === peer) this.connect(peer);
      return peer;
    },
    theirs: function (peer, pub) {
      var user = peer.user;
      var self = this;
      ['audio', 'video'].forEach(function (kind) {
        var has = kind === 'audio' ? 'hasAudio' : 'hasVideo';
        if (!!pub[kind] === user[has]) return;
        user[has] = !!pub[kind];
        if (user[has]) {
          self.fire('user-published', user, kind);
        } else {
          self.unsubscribe(user, kind);
          self.fire('user-unpublished', user, kind);
        }
      });
    },
    closePeer: function (peer) {
      if (peer.voice) peer.voice.stop();
      if (peer.pictures) peer.pictures.stop();
      if (peer.linkVoice) peer.linkVoice.stop();
      peer.voice = peer.pictures = peer.linkVoice = null;
      clearTimeout(peer.voiceTimer);
      if (peer.pc) {
        peer.pc.onicecandidate = peer.pc.ontrack = peer.pc.ondatachannel = null;
        peer.pc.onconnectionstatechange = peer.pc.oniceconnectionstatechange = null;
        try { peer.pc.close(); } catch (e) {}
      }
      peer.pc = null;
    },
    dropPeer: function (reason) {
      var peer = this.peer;
      if (!peer) return;
      this.closePeer(peer);
      this.unsubscribe(peer.user, 'audio');
      this.unsubscribe(peer.user, 'video');
      this.peer = null;
      this.remoteUsers = [];
      this.askedAt = now();
      if (reason !== null) this.fire('user-left', peer.user, reason);
    },

    // -------------------------------------------------- the direct connection

    connect: function (peer) {
      var self = this;
      var pc;
      try {
        pc = new RTCPeerConnection({ iceServers: [], bundlePolicy: 'max-bundle' });
      } catch (e) {
        env.log('local call: no direct connection: ' + (e && e.message));
        return;
      }
      peer.pc = pc;
      pc.onicecandidate = function (event) {
        var c = event.candidate;
        if (c && c.candidate) self.say({ t: 'ice', c: { candidate: c.candidate, sdpMid: c.sdpMid, sdpMLineIndex: c.sdpMLineIndex, usernameFragment: c.usernameFragment } });
      };
      pc.ontrack = function (event) {
        peer.media[event.track.kind] = event.track;
        self.refresh(peer);
      };
      pc.ondatachannel = function (event) { self.pictureLine(peer, event.channel); };
      pc.onconnectionstatechange = pc.oniceconnectionstatechange = function () { self.watch(peer); };
      if (!peer.offers) return;
      peer.senders.audio = pc.addTransceiver('audio', { direction: 'sendrecv' }).sender;
      peer.senders.video = pc.addTransceiver('video', { direction: 'sendrecv' }).sender;
      this.pictureLine(peer, pc.createDataChannel('pictures', { ordered: true, maxPacketLifeTime: 250 }));
      this.offer(peer);
    },
    offer: function (peer) {
      var self = this;
      var restart = peer.tries > 0;
      peer.tries += 1;
      peer.waiting = true;
      peer.saidAt = now();
      peer.repeatAfter = REPEAT_OFFER_MS;
      peer.steps = peer.steps.then(function () {
        var pc = peer.pc;
        if (!pc || self.peer !== peer) return undefined;
        self.sync();
        return pc.createOffer(restart ? { iceRestart: true } : undefined).then(function (description) {
          return pc.setLocalDescription(description);
        }).then(function () {
          peer.saidAt = now();
          self.say({ t: 'offer', n: peer.tries, sdp: pc.localDescription.sdp });
        });
      }).catch(function (e) {
        peer.waiting = false;
        peer.answeredAt = now();
        env.log('local call: offer failed: ' + (e && e.message));
      });
    },
    // A slow phone needs its time to answer, and a new offer would make its
    // answer worthless. So an offer stays good until it is answered, and is only
    // said again, unchanged, in case it got lost on the way.
    offerAgain: function (peer, at) {
      if (!peer.waiting) {
        if (at - peer.answeredAt > (peer.tries < 6 ? OFFER_AGAIN_MS : SLOW_OFFER_AGAIN_MS)) this.offer(peer);
        return;
      }
      if (at - peer.saidAt < peer.repeatAfter || peer.pc.signalingState !== 'have-local-offer') return;
      peer.saidAt = at;
      peer.repeatAfter = Math.min(REPEAT_OFFER_MOST_MS, peer.repeatAfter * 2);
      this.say({ t: 'offer', n: peer.tries, sdp: peer.pc.localDescription.sdp });
    },
    described: function (peer, m) {
      var self = this;
      var pc = peer.pc;
      if (!pc || this.peer !== peer || (m.t === 'offer') === peer.offers) return undefined;
      // An answer to an earlier offer is of no use any more.
      if (m.t === 'answer' && (pc.signalingState !== 'have-local-offer' || m.n !== peer.tries)) return undefined;
      // Nor is an offer that a newer one has already replaced.
      if (m.t === 'offer' && m.n !== peer.newest) return undefined;
      if (m.t === 'answer') { peer.waiting = false; peer.answeredAt = now(); }
      return pc.setRemoteDescription({ type: m.t, sdp: String(m.sdp) }).then(function () {
        peer.described = true;
        var early = peer.early;
        peer.early = [];
        early.forEach(function (c) { self.candidate(peer, c); });
        if (m.t === 'answer') return undefined;
        pc.getTransceivers().forEach(function (one) {
          var kind = one.receiver.track.kind;
          one.direction = 'sendrecv';
          peer.senders[kind] = one.sender;
          peer.media[kind] = one.receiver.track;
        });
        self.sync();
        self.refresh(peer);
        return pc.createAnswer().then(function (description) {
          return pc.setLocalDescription(description);
        }).then(function () {
          self.say({ t: 'answer', n: m.n, sdp: pc.localDescription.sdp });
        });
      });
    },
    candidate: function (peer, c) {
      if (!peer.pc || !c) return undefined;
      if (!peer.described) { peer.early.push(c); return undefined; }
      var direct = withAddress(c, this.ip);
      if (direct) quiet(peer.pc.addIceCandidate(direct));
      return peer.pc.addIceCandidate(c).catch(function () {
        // Of a description that is still to come (its name is not known yet).
        if (peer.early.length < 40) peer.early.push(c);
      });
    },
    watch: function (peer) {
      if (!peer.pc || this.peer !== peer) return;
      var s = peer.pc.connectionState || peer.pc.iceConnectionState;
      var direct = s === 'connected' || s === 'completed';
      if (direct === peer.direct) return;
      peer.direct = direct;
      peer.heardAt = now(); // until now the direct line itself was the sign of life
      if (!direct) peer.downAt = now();
      env.log('local call: ' + (direct ? 'connected directly' : 'direct connection lost'));
      this.sync();
    },
    refresh: function (peer) {
      if (peer.user.audioTrack) peer.user.audioTrack.update();
      if (peer.user.videoTrack) peer.user.videoTrack.update();
    },

    // --------------------------------------------------------- what I send

    /** Puts my live tracks on every way out, and says what I send. */
    sync: function () {
      var self = this;
      var peer = this.peer;
      var pub = this.pub();
      var text = JSON.stringify(pub);
      if (peer) {
        var microphone = this.published('audio');
        var camera = this.published('video');
        var voice = microphone && !microphone.closed && microphone.media && microphone.media.readyState === 'live' ? microphone.media : null;
        var picture = pub.video ? camera.media : null;
        var byLink = !peer.direct && now() - peer.downAt > DOWN_BEFORE_LINK_MS;
        if (peer.senders.audio && peer.senders.audio.track !== voice) quiet(peer.senders.audio.replaceTrack(voice));
        var video = peer.want === 'pictures' ? null : picture;
        if (peer.senders.video && peer.senders.video.track !== video) {
          quiet(peer.senders.video.replaceTrack(video));
          if (video) this.limit(peer.senders.video, camera.config.encoderConfig);
        }
        var said = byLink && pub.audio ? voice : null;
        if (peer.voice && peer.voice.media !== said) { peer.voice.stop(); peer.voice = null; }
        if (said && !peer.voice) peer.voice = voiceOut(said, peer.counts, function (d) { self.sayVoice(peer, d); });
        var shown = picture && (byLink || (peer.direct && peer.want === 'pictures')) ? picture : null;
        var level = byLink ? LINK_LEVEL : null;
        if (peer.pictures && (peer.pictures.media !== shown || peer.pictures.level !== level)) { peer.pictures.stop(); peer.pictures = null; }
        if (shown && !peer.pictures) peer.pictures = picturesOut(shown, level, function (bytes) { return self.putPicture(peer, bytes); });
        if (text !== peer.told) {
          peer.told = text;
          this.say({ t: 'pub', pub: pub });
        }
      }
    },
    limit: function (sender, name) {
      try {
        var p = sender.getParameters();
        if (!p.encodings || !p.encodings.length) return;
        p.encodings[0].maxBitrate = (SIZES[name] || SIZES['480p_1'])[2] * 1000;
        p.degradationPreference = 'maintain-framerate';
        quiet(sender.setParameters(p));
      } catch (e) {}
    },
    /**
     * A phone that cannot follow misses pieces, instead of hearing all of it
     * later and later (and the end of the call last). An app from before the
     * pieces were counted gets them all.
     */
    sayVoice: function (peer, d) {
      if (this.peer !== peer) return;
      if (peer.counts && peer.voiceSent - peer.voiceAcked >= peer.ahead && now() - peer.voiceSentAt < 3000) return;
      peer.voiceSent += 1;
      peer.voiceSentAt = peer.voiceTimes[peer.voiceSent] = now();
      var m = { t: 'a', n: peer.voiceSent, d: d };
      if (peer.counts) m.u = 1;
      this.say(m);
    },
    /** Asked with null first: is there room for a picture now? */
    putPicture: function (peer, bytes) {
      if (this.peer !== peer) return false;
      var line = peer.channel;
      if (peer.direct && line && line.readyState === 'open') {
        if (line.bufferedAmount > 90000) return false;
        if (!bytes) return true;
        var count = Math.ceil(bytes.length / CHUNK);
        peer.frame = (peer.frame + 1) >>> 0;
        for (var i = 0; i < count; i++) {
          var part = bytes.subarray(i * CHUNK, (i + 1) * CHUNK);
          var out = new Uint8Array(8 + part.length);
          var view = new DataView(out.buffer);
          view.setUint32(0, peer.frame);
          view.setUint16(4, i);
          view.setUint16(6, count);
          out.set(part, 8);
          try { line.send(out); } catch (e) { return false; }
        }
        return true;
      }
      if (peer.direct) return false;
      // Two on the way at most, one to a slow phone, unless an answer got lost.
      // The voice goes before the pictures.
      var slow = peer.lag > SLOW_MS;
      if (peer.sent - peer.acked >= (slow ? 1 : 2) && now() - peer.sentAt < (slow ? 10000 : 3000)) return false;
      if (now() < peer.restUntil) return false;
      if (peer.counts && peer.voiceSent - peer.voiceAcked > peer.ahead / 2 && now() - peer.voiceSentAt < 1000) return false;
      if (!bytes) return true;
      peer.sent += 1;
      peer.sentAt = peer.sentTimes[peer.sent] = now();
      this.say({ t: 'v', n: peer.sent, d: toBase64(bytes) });
      return true;
    },

    // --------------------------------------------------------- what arrives

    pictureLine: function (peer, line) {
      peer.channel = line;
      line.binaryType = 'arraybuffer';
      line.onmessage = function (event) {
        var data = new Uint8Array(event.data);
        if (data.length < 9) return;
        var view = new DataView(event.data);
        var frame = view.getUint32(0);
        var index = view.getUint16(4);
        var count = view.getUint16(6);
        if (!count || count > 64 || index >= count) return;
        if (!peer.pieces || peer.pieces.frame !== frame) peer.pieces = { frame: frame, count: count, got: 0, parts: [] };
        var pieces = peer.pieces;
        if (pieces.parts[index]) return;
        pieces.parts[index] = data.subarray(8);
        pieces.got += 1;
        if (pieces.got !== count) return;
        peer.pieces = null;
        var length = pieces.parts.reduce(function (sum, p) { return sum + p.length; }, 0);
        var whole = new Uint8Array(length);
        var at = 0;
        pieces.parts.forEach(function (p) { whole.set(p, at); at += p.length; });
        if (peer.user.videoTrack) peer.user.videoTrack.picture(whole);
      };
    },
    voice: function (peer, text, small) {
      if (!peer.linkVoice) peer.linkVoice = voiceIn();
      if (!peer.linkVoice) return;
      peer.linkVoice.play(String(text || ''), small);
      if (peer.user.audioTrack) peer.user.audioTrack.update();
      // The last piece before the direct connection takes over: no silence.
      var self = this;
      clearTimeout(peer.voiceTimer);
      peer.voiceTimer = setTimeout(function () { self.refresh(peer); }, VOICE_GAP_MS + 10);
    },

    // Twice a second: is everything still there?
    tick: function () {
      var peer = this.peer;
      var at = now();
      if (!peer) {
        if (at - this.askedAt > 2000) { this.askedAt = at; this.hello(false); }
        return;
      }
      this.watch(peer);
      this.refresh(peer);
      if (!peer.direct) {
        if (peer.pc && peer.offers) this.offerAgain(peer, at);
        if (peer.pc && !peer.offers && at - peer.downAt > 6000 && at - peer.askedAt > 6000) { peer.askedAt = at; this.say({ t: 'again' }); }
        if (at - peer.beatAt > BEAT_MS) { peer.beatAt = at; this.say({ t: 'beat' }); }
        this.sync();
        if (at - peer.heardAt > GONE_MS) {
          this.dropPeer('ServerTimeOut');
          return;
        }
      }
      var there = peer.direct || at - peer.heardAt < QUIET_MS;
      this.state(there ? 'CONNECTED' : 'RECONNECTING');
      if (at - (this.gradedAt || 0) >= 2000) {
        this.gradedAt = at;
        var grade = peer.direct ? 1 : there ? 3 : 6;
        this.fire('network-quality', { uplinkNetworkQuality: grade, downlinkNetworkQuality: grade });
      }
    }
  };

  api = {
    lan: true,
    VERSION: 'local',
    onAudioAutoplayFailed: null,
    setLogLevel: function () {},
    createClient: function () { return new Client(); },
    createMicrophoneAudioTrack: function (config) {
      return openDevice('audio', config).then(function (media) { return new LocalTrack('audio', media, config); });
    },
    createCameraVideoTrack: function (config) {
      return openDevice('video', config || {}).then(function (media) { return new LocalTrack('video', media, config); });
    },
    createMicrophoneAndCameraTracks: function (mic, camera) {
      return navigator.mediaDevices.getUserMedia({ audio: micConstraints(mic), video: cameraConstraints(camera || {}) }).then(function (stream) {
        return [new LocalTrack('audio', stream.getAudioTracks()[0], mic), new LocalTrack('video', stream.getVideoTracks()[0], camera)];
      });
    },
    /** What the other phone's page said, and the address it came from. */
    lanSignal: function (channel, message, ip) {
      clients.forEach(function (client) { if (client.channel && client.channel === channel) client.receive(message, ip); });
    }
  };
  return api;
}
window.AgoraRTC = createLanRtc({
  android: /Android/i.test(navigator.userAgent || ''),
  send: function (channelName, data) {
    try { window.ReactNativeWebView.postMessage(JSON.stringify({ type: 'lan-signal', channelName: channelName, data: data })); } catch (e) {}
  },
  log: function (message) {
    try { window.ReactNativeWebView.postMessage(JSON.stringify({ type: 'log', message: message })); } catch (e) {}
  }
});
`;
