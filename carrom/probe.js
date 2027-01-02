// A page of our own over https on 4470: writes down what the app sends and what a page can read. One JSON line a visit in probe.log.
const fs = require('fs'), https = require('https');
const log = (o) => fs.appendFileSync('probe.log', JSON.stringify(o) + '\n');
fs.writeFileSync('probe.log', '');
const page = (head, cookie) => `<!doctype html><meta name=viewport content="width=device-width"><title>Probe</title><body style="font:16px sans-serif"><h3 id=t>Probe page</h3><script>
(async()=>{const o={head:${JSON.stringify(head)},cookie:${JSON.stringify(cookie)}};const n=navigator;
const hash=async b=>[...new Uint8Array(await crypto.subtle.digest('SHA-1',b))].slice(0,6).map(v=>v.toString(16).padStart(2,'0')).join('');
const t=async(k,f)=>{try{o[k]=await f()}catch(e){o[k]='ERR '+e.name+' '+e.message}};
o.ua=n.userAgent;o.cores=n.hardwareConcurrency;o.mem=n.deviceMemory;o.plat=n.platform;o.h=screen.height;o.dpr=devicePixelRatio;o.sw='serviceWorker' in n;o.rn=typeof window.ReactNativeWebView;
await t('hints',()=>n.userAgentData.getHighEntropyValues(['model','platformVersion','fullVersionList']));
await t('ls',()=>{const v=+(localStorage.v||0);localStorage.v=v+1;return v});
await t('idb',()=>new Promise((r,j)=>{const q=indexedDB.open('probe');let fresh=false;q.onupgradeneeded=()=>{fresh=true};q.onsuccess=()=>r(fresh?'new':'old');q.onerror=()=>j(q.error)}));
const c=document.createElement('canvas');c.width=300;c.height=80;const x=c.getContext('2d');x.fillStyle='#f60';x.fillRect(0,0,300,80);x.fillStyle='#069';x.font='20px Arial';x.fillText('Connect test',5,40);
await t('canvas',()=>hash(new TextEncoder().encode(c.toDataURL())));
await t('gl',()=>{const g=document.createElement('canvas').getContext('webgl');g.getExtension('WEBGL_debug_renderer_info');return g.getParameter(37445)+' / '+g.getParameter(37446)});
await t('audio',async()=>{const a=new OfflineAudioContext(1,5000,44100),s=a.createOscillator();s.connect(a.destination);s.start(0);return hash((await a.startRendering()).getChannelData(0).slice(0))});
await t('frame',()=>new Promise(r=>{const f=document.createElement('iframe');f.srcdoc='<script>parent.postMessage(navigator.deviceMemory+"/"+screen.height,"*")<\\/script>';onmessage=e=>r(e.data);document.body.append(f);setTimeout(()=>r('none'),3000)}));
if(location.pathname==='/cam')await t('cam',()=>n.mediaDevices.getUserMedia({video:true}).then(()=>'GIVEN'));
await fetch('/report',{method:'POST',body:JSON.stringify(o)});document.getElementById('t').textContent='Probe done';if(location.pathname==='/file')location.href='/get.txt'})()</script>`;
const answer = (q, r) => {
  if (q.url === '/report') { let b = ''; q.on('data', (d) => (b += d)); q.on('end', () => { log(JSON.parse(b)); r.end('ok'); }); return; }
  if (q.url === '/get.txt') { log({ download: true, head: q.headers }); r.setHeader('content-type', 'application/octet-stream'); r.setHeader('content-disposition', 'attachment; filename="probe-file.txt"'); return r.end('hello'); }
  if (!/^\/(page|cam|file)$/.test(q.url)) { r.statusCode = 404; return r.end(); }
  const n = +(/seen=(\d+)/.exec(q.headers.cookie || '') || [0, 0])[1];
  r.setHeader('set-cookie', `seen=${n + 1}; Max-Age=86400; Secure`); r.setHeader('accept-ch', 'Sec-CH-UA-Model'); r.setHeader('content-type', 'text/html'); r.end(page(q.headers, n));
};
const s = https.createServer({ key: fs.readFileSync('tls/p.key'), cert: fs.readFileSync('tls/p.pem') }, answer).listen(4470, '0.0.0.0', () => console.log('probe up'));
s.on('tlsClientError', (e) => console.log('tls refused:', e.message));
require('http').createServer(answer).listen(4471, '127.0.0.1');
