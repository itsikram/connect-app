import { AGORA_WEB_HTML as REAL } from './agoraWebHtmlReal';
// The app's real call page plus a fake camera and a real WebRTC loopback as "their" video.
const LAB = `<script>
(function () {
  function paint(hue, word) {
    var c = document.createElement('canvas'); c.width = 480; c.height = 640; var x = c.getContext('2d'); var n = 0;
    setInterval(function () { n++; x.fillStyle = 'hsl(' + hue + ',80%,45%)'; x.fillRect(0, 0, 480, 640); x.fillStyle = '#fff';
      x.font = 'bold 70px sans-serif'; x.fillText(word + ' ' + n, 40, 330); }, 50);
    return c.captureStream(20);
  }
  function show(id, stream) {
    var box = document.getElementById(id); box.innerHTML = ''; var v = document.createElement('video');
    v.muted = true; v.autoplay = true; v.setAttribute('playsinline', ''); v.srcObject = stream; box.appendChild(v); v.play().catch(function () {});
  }
  async function loop(stream) {
    var a = new RTCPeerConnection(), b = new RTCPeerConnection();
    a.onicecandidate = function (e) { if (e.candidate) b.addIceCandidate(e.candidate); };
    b.onicecandidate = function (e) { if (e.candidate) a.addIceCandidate(e.candidate); };
    b.ontrack = function (e) { show('remote', e.streams[0] || new MediaStream([e.track])); };
    stream.getTracks().forEach(function (t) { a.addTrack(t, stream); });
    await a.setLocalDescription(await a.createOffer()); await b.setRemoteDescription(a.localDescription);
    await b.setLocalDescription(await b.createAnswer()); await a.setRemoteDescription(b.localDescription);
  }
  var real = window.__agoraHandle;
  window.__agoraHandle = function (cmd) {
    var local = document.getElementById('local'), remote = document.getElementById('remote');
    if (cmd.type === 'lab-ring') { remote.classList.remove('audio-only'); local.classList.remove('hidden'); local.classList.add('full'); show('local', paint(210, 'ME')); return; }
    if (cmd.type === 'lab-connect') { local.classList.remove('full'); loop(paint(20, 'THEM')); return; }
    return real(cmd);
  };
})();
</script></body>`;
export const AGORA_WEB_HTML = REAL.replace(/<\/body>(?![\s\S]*<\/body>)/, () => LAB);
