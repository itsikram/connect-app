import { DEVICES, Identity } from './identity';

/**
 * Runs in every page and frame before the site's own code. Kept as text: a
 * release build (Hermes) has no source for its functions to send to a page.
 *
 * The small changes to drawings and sound are the same each time one site asks
 * (a changing answer is itself a mark) and different for every site and
 * identity, so two sites cannot compare notes.
 */
const MASK_PAGE = String.raw`function maskPage(cfg) {
  var w = window;
  if (w.top === w && !/^https?:$/.test(location.protocol)) return;

  var attempt = function (fn) {
    try { fn(); } catch (e) {}
  };
  var getter = function (proto, name, value) {
    attempt(function () {
      if (!proto || !(name in proto)) return;
      Object.defineProperty(proto, name, {
        configurable: true, enumerable: true, get: function () { return value; },
      });
    });
  };
  var wrap = function (proto, name, make) {
    attempt(function () {
      if (!proto || typeof proto[name] !== 'function') return;
      var original = proto[name];
      var d = Object.getOwnPropertyDescriptor(proto, name) || {};
      Object.defineProperty(proto, name, {
        configurable: true, writable: true, enumerable: d.enumerable !== false, value: make(original),
      });
    });
  };

  // The site in the address bar, also from inside its frames.
  var site = location.hostname;
  attempt(function () {
    var up = location.ancestorOrigins;
    if (up && up.length) site = new URL(up[up.length - 1]).hostname;
  });
  var hash = cfg.seed >>> 0;
  for (var i = 0; i < site.length; i++) hash = Math.imul(hash ^ site.charCodeAt(i), 16777619) >>> 0;
  /** 0 to 1, always the same for the same place in the data. */
  var noise = function (n) {
    var x = Math.imul((hash ^ n) >>> 0, 2654435761) >>> 0;
    x = Math.imul(x ^ (x >>> 15), 2246822519) >>> 0;
    return ((x ^ (x >>> 13)) >>> 0) / 4294967296;
  };

  // The phone.
  if (cfg.device) {
    var nav = w.Navigator && w.Navigator.prototype;
    getter(nav, 'hardwareConcurrency', cfg.device.cores);
    getter(nav, 'deviceMemory', cfg.device.memory);
    getter(nav, 'platform', 'Linux armv81');
    getter(nav, 'maxTouchPoints', 5);
    var scr = w.Screen && w.Screen.prototype;
    getter(scr, 'height', cfg.device.screenHeight);
    getter(scr, 'availHeight', cfg.device.screenHeight);
    getter(w, 'devicePixelRatio', cfg.device.pixelRatio);
    var net = w.NetworkInformation && w.NetworkInformation.prototype;
    getter(net, 'effectiveType', '4g');
    getter(net, 'rtt', 50);
    getter(net, 'downlink', 10);
    getter(net, 'type', 'wifi');
    attempt(function () { delete nav.getBattery; });
    // A service worker answers for the page outside this script's reach.
    attempt(function () { delete nav.serviceWorker; });
  }
  // How full the phone is.
  wrap(w.StorageManager && w.StorageManager.prototype, 'estimate', function (original) {
    return function () {
      return original.apply(this, arguments).then(function (r) {
        return { quota: 10737418240, usage: (r && r.usage) || 0 };
      });
    };
  });

  // Android's web view hands the camera to any site once Connect may use it.
  if (cfg.device) {
    wrap(w.MediaDevices && w.MediaDevices.prototype, 'getUserMedia', function (original) {
      return function (wants) {
        var what = [wants && wants.video && 'camera', wants && wants.audio && 'microphone']
          .filter(Boolean).join(' and ');
        if (what && !w.confirm('Let ' + location.hostname + ' use your ' + what + '?')) {
          return Promise.reject(new DOMException('Permission denied', 'NotAllowedError'));
        }
        return original.apply(this, arguments);
      };
    });
    attempt(function () { delete w.Navigator.prototype.webkitGetUserMedia; });
    attempt(function () { delete w.Navigator.prototype.getUserMedia; });
  }

  // Drawings (canvas).
  var C2D = w.CanvasRenderingContext2D && w.CanvasRenderingContext2D.prototype;
  var readPixels2D = C2D && C2D.getImageData;
  var putPixels2D = C2D && C2D.putImageData;
  var shift = function (data, width, ox, oy) {
    // At most about 4,000 points, so a big picture stays quick.
    var pixels = data.length / 4;
    var step = Math.max(1, Math.floor(pixels / 4000));
    for (var p = 0; p < pixels; p += step) {
      var at = p * 4;
      if (data[at + 3] !== 255) continue;
      var x = ox + (p % width);
      var y = oy + Math.floor(p / width);
      var r = noise((Math.imul(y, 65537) + x) >>> 0);
      if (r > 0.5) continue;
      var channel = at + (Math.floor(r * 1000) % 3);
      data[channel] = data[channel] ^ 1;
    }
  };
  var OC2D = w.OffscreenCanvasRenderingContext2D && w.OffscreenCanvasRenderingContext2D.prototype;
  [C2D, OC2D].forEach(function (proto) {
    wrap(proto, 'getImageData', function (original) {
      return function (x, y) {
        var image = original.apply(this, arguments);
        attempt(function () { shift(image.data, image.width, x | 0, y | 0); });
        return image;
      };
    });
  });
  var HC = w.HTMLCanvasElement && w.HTMLCanvasElement.prototype;
  var getContext = HC && HC.getContext;
  var toBlob = HC && HC.toBlob;
  var noisyCopy = function (canvas) {
    if (!canvas.width || !canvas.height || canvas.width * canvas.height > 16777216) return canvas;
    try {
      var copy = document.createElement('canvas');
      copy.width = canvas.width;
      copy.height = canvas.height;
      var ctx = getContext.call(copy, '2d');
      ctx.drawImage(canvas, 0, 0);
      var image = readPixels2D.call(ctx, 0, 0, copy.width, copy.height);
      shift(image.data, copy.width, 0, 0);
      putPixels2D.call(ctx, image, 0, 0);
      return copy;
    } catch (e) {
      // Pictures from another site: the real call refuses too.
      return canvas;
    }
  };
  ['toDataURL', 'toBlob'].forEach(function (name) {
    wrap(HC, name, function (original) {
      return function () { return original.apply(noisyCopy(this), arguments); };
    });
  });

  wrap(w.OffscreenCanvas && w.OffscreenCanvas.prototype, 'convertToBlob', function (original) {
    return function (options) {
      var copy = noisyCopy(this);
      if (copy === this) return original.apply(this, arguments);
      return new Promise(function (resolve, reject) {
        toBlob.call(copy, function (blob) {
          if (blob) resolve(blob);
          else reject(new DOMException('Encoding failed', 'EncodingError'));
        }, options && options.type, options && options.quality);
      });
    };
  });

  // Graphics chip (WebGL).
  ['WebGLRenderingContext', 'WebGL2RenderingContext'].forEach(function (name) {
    var gl = w[name] && w[name].prototype;
    if (cfg.device) {
      wrap(gl, 'getParameter', function (original) {
        return function (key) {
          if (key === 37445) return cfg.device.gpuVendor;
          if (key === 37446) return cfg.device.gpuRenderer;
          return original.apply(this, arguments);
        };
      });
    }
    wrap(gl, 'readPixels', function (original) {
      return function (x, y, width) {
        var out = original.apply(this, arguments);
        var data = arguments[6];
        if (data instanceof Uint8Array && width > 0) attempt(function () { shift(data, width, x, y); });
        return out;
      };
    });
  });
  if (cfg.device) {
    // WebGPU names the chip as well.
    attempt(function () { delete w.Navigator.prototype.gpu; });
  }

  // Sound (about a ten-millionth: nobody hears it).
  var touched = typeof WeakSet === 'function' ? new WeakSet() : null;
  var AB = w.AudioBuffer && w.AudioBuffer.prototype;
  var realChannel = AB && AB.getChannelData;
  var shiftSound = function (samples) {
    if (!touched || touched.has(samples)) return;
    touched.add(samples);
    for (var s = 0; s < samples.length; s += 50) {
      if (samples[s] !== 0) samples[s] += (noise(s) - 0.5) * 2e-7;
    }
  };
  wrap(AB, 'getChannelData', function (original) {
    return function () {
      var samples = original.apply(this, arguments);
      shiftSound(samples);
      return samples;
    };
  });
  wrap(AB, 'copyFromChannel', function (original) {
    return function (_into, channel) {
      var self = this;
      attempt(function () { shiftSound(realChannel.call(self, channel)); });
      return original.apply(this, arguments);
    };
  });
  wrap(w.AnalyserNode && w.AnalyserNode.prototype, 'getFloatFrequencyData', function (original) {
    return function (into) {
      original.apply(this, arguments);
      for (var s = 0; s < into.length; s += 7) into[s] += (noise(s) - 0.5) * 1e-4;
    };
  });
}`;

/** `phone`: false on an iPhone, where all phones of a kind answer alike. */
export function pageScript(identity: Identity, phone: boolean): string {
  const config = { seed: identity.seed, device: phone ? DEVICES[identity.device] : null };
  return `(${MASK_PAGE})(${JSON.stringify(config)}); true;`;
}
