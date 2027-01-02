"""One phone (HONOR over Wi-Fi, or the emulator) with com.connect.lab on it: tap by name, look at the picture, compare it with the server's board.
The HONOR belongs to a person who uses it: before every touch the script looks whether somebody else has touched it since its own last touch, and whether the lab app is in front. If not, it stops."""
import atexit, io, json, os, re, subprocess, sys, threading, time
from PIL import Image
ADB = 'adb'; HERE = os.path.dirname(os.path.abspath(__file__)); PKG = 'com.connect.app'; APK = 'app.apk'; T0 = time.time()
class Somebody(Exception): pass
def mem(): return 'runner: ' + ' '.join(re.findall(r'MemAvailable:\s+\d+ kB', open('/proc/meminfo').read()))
class Phone:
    def __init__(self, who, profile):
        self.who, self.profile, self.mine, self.bad = who, profile, None, []
        rows = subprocess.run([ADB, 'devices'], capture_output=True, text=True, timeout=25).stdout.splitlines()
        self.serial = next((l.split('\t')[0] for l in rows if '\tdevice' in l and l.startswith({'emu': 'emulator-5554', 'emu2': 'emulator-5556'}[who])), None)
        if not self.serial: sys.exit(f'{who} is not connected')
        self.fingers = []; self.box = None
    def say(self, *a): print(f'{time.time()-T0:5.0f}s {self.who:5}', *a, flush=True)
    def adb(self, *args, t=40, raw=False):
        for _ in range(3):
            try:
                o = subprocess.run([ADB, '-s', self.serial, *args], capture_output=True, timeout=t).stdout; return o if raw else o.decode('utf8', 'ignore').replace('\r', '')
            except subprocess.TimeoutExpired: self.say('adb was slow:', args[:3])
        return b'' if raw else ''
    def sh(self, c, t=40): return self.adb('shell', c, t=t)
    # -- touches
    def clear(self, front=True):
        o = self.sh('dumpsys power | grep -m1 mWakefulness=; dumpsys window | grep -m1 isKeyguardShowing; dumpsys activity activities | grep -m1 topResumedActivity')
        if 'Awake' not in o or 'isKeyguardShowing=true' in o: raise Somebody('the phone is asleep or locked')
        if front and PKG not in o: raise Somebody('another app is in front: ' + o.strip().splitlines()[-1][-90:])
        if self.fingers: raise Somebody(f'somebody touched the screen {len(self.fingers)} times, last {time.time()-self.fingers[-1]:.0f} s ago')
    def touch(self, cmd, front=True):
        self.clear(front); self.sh(cmd)
    def nodes(self, tries=2):
        for _ in range(tries):
            x = self.sh('rm -f /sdcard/lab.xml; timeout 20 uiautomator dump /sdcard/lab.xml >/dev/null 2>&1; cat /sdcard/lab.xml; rm -f /sdcard/lab.xml'); out = []
            for n in re.findall(r'<node [^>]*>', x):
                g = lambda k: (re.search(' ' + k + r'="([^"]*)"', n) or [0, ''])[1]
                out.append((g('resource-id'), g('text') or g('content-desc'), list(map(int, re.findall(r'\d+', g('bounds')))), g('enabled') == 'true'))
            if out: return out
        return []
    def words(self): return [t for _, t, _, _ in self.nodes() if t]
    def find(self, name, N=None):
        N = N or self.nodes(); return next((b for i, t, b, e in N if i == name and e), None) or next((b for i, t, b, e in N if t == name), None) or next((b for i, t, b, e in N if len(name) > 3 and name.lower() in t.lower()), None)
    def wait(self, name, secs=30):
        end = time.time() + secs
        while time.time() < end:
            b = self.find(name)
            if b: return b
            time.sleep(0.4)
        self.say('NEVER SAW', name, '| on screen:', self.words()[:16]); self.shot('never-' + re.sub(r'\W', '', name)); return None
    def tap(self, name, secs=30):
        b = self.wait(name, secs)
        if not b: raise RuntimeError(f'no {name}')
        self.touch(f'input tap {(b[0]+b[2])//2} {(b[1]+b[3])//2}'); return b
    def reach(self, name):
        """Tap something in a sheet, scrolling down to it first on a small screen."""
        W, H = self.picture().size; time.sleep(1)
        for _ in range(5):
            b = self.find(name)
            if b and b[3] - b[1] > H * 0.03: self.touch(f'input tap {(b[0]+b[2])//2} {(b[1]+b[3])//2}'); return b
            self.touch(f'input swipe {W//2} {int(H*.68)} {W//2} {int(H*.45)} 500'); time.sleep(1.2)
        raise RuntimeError(f'no {name}, also after scrolling')
    def picture(self, name=None):
        d = self.adb('exec-out', 'screencap', '-p', raw=True)
        if name: open(f'{HERE}/shots/{self.who}-{name}.png', 'wb').write(d)
        return Image.open(io.BytesIO(d)).convert('RGB')
    def shot(self, name): self.picture(name)
    # -- the app
    def install(self, apk=None):
        self.say(self.adb('install', '-r', '-g', f'{HERE}/{apk or APK}', t=400).strip()[-80:] or 'no answer'); self.sh(f'appops set {PKG} SYSTEM_ALERT_WINDOW allow'); self.say(self.version())
    def version(self): return re.sub(r'\s+', ' ', self.sh(f'dumpsys package {PKG} | grep -E "versionName|versionCode" | head -2')).strip()
    def net(self):
        """The signed app talks to the real addresses: a certificate of our own, and both names led to the stand-in."""
        import socket
        self.adb('push', HERE + '/tls/ca.0', '/data/local/tmp/' + open(HERE + '/tls/hash').read().strip() + '.0'); self.adb('push', HERE + '/ca.sh', '/data/local/tmp/ca.sh'); self.say(self.sh('sh /data/local/tmp/ca.sh', t=60).strip())
        for h in ('onlinestorefrontsigns.com', 'connect-bd.online'):
            for ip in socket.gethostbyname_ex(h)[2]: self.sh(f'iptables -t nat -I OUTPUT -p tcp -d {ip} --dport 443 -j DNAT --to-destination 10.0.2.2:4463; iptables -I OUTPUT -d {ip} -j REJECT'); self.say(h, 'led to the stand-in')
    def launch(self): self.touch(f'am start -n {PKG}/com.connect.app.MainActivity >/dev/null', front=False)
    def stop(self): self.sh(f'am force-stop {PKG}')
    def login(self, name):
        self.launch(); b = self.wait('Email address', 200)
        if not b: return False
        self.tap('Email address'); self.touch(f'input text {name}@example.com'); self.tap('Password'); self.touch('input text test-only-1'); self.touch('input keyevent 4'); time.sleep(1); self.tap('Log in'); time.sleep(5)
        if self.find('Not now'): self.tap('Not now')
        return bool(self.wait('Menu', 60))
    def tile(self, name='Carrom'):
        W, H = map(int, re.findall(r'(\d+)x(\d+)', self.sh('wm size'))[-1]); self.tap('Menu'); time.sleep(2)
        for _ in range(9):
            b = next((b for i, t, b, e in self.nodes() if t == name and H * 0.09 < b[1] and b[3] < H * 0.875), None)
            if b: self.touch(f'input tap {(b[0]+b[2])//2} {(b[1]+b[3])//2}'); return True
            self.touch(f'input swipe {W//2} {round(H*0.7)} {W//2} {round(H*0.42)} 500'); time.sleep(1.2)
        self.say('NO TILE', name); return False
    def state(self):
        if os.environ.get('ONPHONE'): return self.kept()
        r = subprocess.run(['node', 'state.js', self.profile], cwd=HERE, capture_output=True, text=True, timeout=30).stdout.strip(); return json.loads(r or '{"error":"nothing"}')
    def kept(self, game='carrom'):
        """Since 2.4.42 a game against the computer or on one phone is kept on the phone itself, not by the server."""
        db = f'/data/data/{PKG}/databases/RKStorage'; key = f'@connect/device-games:{game}:' + self.profile * 24
        for _ in range(4):
            t = self.sh(f'sqlite3 {db} "select value from catalystLocalStorage where key=\'{key}\'"').strip()
            try: games = [g for g in json.loads(t or '[]') if not g.get('ended')]; break
            except ValueError: time.sleep(0.5)
        else: self.say('the kept games can not be read', t[:200]); games = []
        if not games: return {'error': 'no game'}
        g = max(games, key=lambda g: g['updatedAt']); d = g['data']; t = d['table']
        return {'gameId': g['gameId'], 'shots': t['shots'], 'turnSeat': t['turn'], 'status': d['status'], 'paused': d['paused'], 'round': d['round'], 'pieces': t['pieces']}
    # -- the board
    def board(self):
        """The wooden frame, found in the picture: the list of buttons is not available while the ring around a player moves."""
        im = self.picture(); W, H = im.size; wood = lambda p: p[0] > 45 and p[0] > p[2] + 22
        xs = [x for x in range(W) if wood(im.getpixel((x, round(H * 0.44))))]; ys = [y for y in range(round(H * 0.15), round(H * 0.8)) if wood(im.getpixel((W // 2, y)))]
        self.box = [xs[0], ys[0], xs[-1] + 1, ys[0] + xs[-1] + 1 - xs[0]]; return self.box  # square
    # Places on the game screen of a 720 x 1600 phone
    SPOTS = {'back': (60, 124), 'sound': (468, 124), 'help': (553, 124), 'pause': (660, 124), 'replay': (130, 1380), 'restart': (360, 1380), 'giveup': (588, 1380)}; MENU = {}
    def calibrate(self, still=False):
        """Where the buttons are on this screen. The ring round a player must stand still for the list, so motion is off meanwhile."""
        self.sh('settings put global transition_animation_scale 0'); time.sleep(2); N = []
        for _ in range(12):
            N = self.nodes(1); h = self.find('carrom-hint-ok', N)
            if h: self.touch(f'input tap {(h[0]+h[2])//2} {(h[1]+h[3])//2}'); time.sleep(1.5); continue
            if self.find('Pause', N): break
            time.sleep(1)
        S = {}
        def find(names, N): return next(((b[0], b[1], b[2], b[3]) for w in names for i, t, b, e in N if w in (i, t)), None)
        def mid(b): return ((b[0] + b[2]) // 2, (b[1] + b[3]) // 2)
        for k, names in {'back': ('Back to your games',), 'sound': ('Sound',), 'pause': ('Pause',), 'more': ('carrom-more', 'More'), 'slider': ('carrom-slider',), 'board': ('carrom-board', 'carrom-touch'), 'bar': ('carrom-shot-bar', 'Power of the shot'), 'turnleft': ('carrom-turn-left',), 'turnright': ('carrom-turn-right',), 'left': ('carrom-move-left',), 'right': ('carrom-move-right',)}.items():
            b = find(names, N)
            if b: S[k] = mid(b); S['#' + k] = b
        self.MENU = {}
        if 'more' in S:
            self.touch('input tap %d %d' % S['more']); time.sleep(1.2); N = self.nodes(3); self.shot('more-menu')
            for k, names in {'replay': ('carrom-tool-replay', 'Replay last shot'), 'restart': ('carrom-tool-restart', 'Restart'), 'help': ('carrom-help',), 'pullback': ('carrom-pull-switch',), 'turnboard': ('carrom-turn-switch',), 'giveup': ('carrom-tool-resign', 'Give up')}.items():
                b = find(names, N)
                if b: self.MENU[k] = mid(b)
            c = find(('carrom-menu-close',), N); self.touch('input tap %d %d' % (S['back'][0], S['bar'][1]) if c and 'bar' in S else 'input keyevent 4'); time.sleep(0.8)
        self.SPOTS = S; self.say('buttons', S, 'menu', self.MENU)
        if not still: self.sh('settings put global transition_animation_scale 1'); time.sleep(1.5)
        for k in ('back', 'pause', 'more', 'slider', 'bar', 'turnleft', 'turnright', 'left', 'right'):
            if k not in S: self.bad.append('no button ' + k)
        for k in ('replay', 'help', 'pullback', 'giveup'):
            if k not in self.MENU: self.bad.append('not in the menu: ' + k)
    def spot(self, name):
        if name == 'skip': name = 'bar'
        if name in self.MENU: self.touch('input tap %d %d' % self.SPOTS['more']); time.sleep(1); self.touch('input tap %d %d' % self.MENU[name]); return
        self.touch('input tap %d %d' % self.SPOTS[name])
    @staticmethod
    def kind(p):
        r, g, b = p
        return 'q' if r > 120 and r - g > 80 and r - b > 55 else 'b' if r + g + b < 270 else 'light'
    def check(self, what, box, turned, name, again=True):
        """Every piece must be drawn where the server has it, seen from the side at the bottom."""
        im = self.picture(name); s = self.state(); u = (box[2] - box[0]) / 1124; wrong = []
        for i, p in enumerate(s['pieces']):
            if not p: continue
            x, y = (1000 - p[0], 1000 - p[1]) if turned else p; px, py = box[0] + (x + 62) * u, box[1] + (y + 62) * u
            got = [self.kind(im.getpixel((round(px + dx * u), round(py + dy * u)))) for dx, dy in ((10, 0), (-10, 0), (0, 10), (0, -10), (0, 0), (14, 14), (-14, -14))]
            want = 'q' if i == 0 else 'light' if i < 10 else 'b'
            if got.count(want) < 4: wrong.append((i, want, got, [round(x), round(y)]))
        if wrong and again:
            # Since 2.4.46 the aim always stands on the board, its arrow over a piece: a finger points it aside, to one side and then to the other.
            time.sleep(2.5); self.point(box, 1 if again is True else -1, 0.12); time.sleep(2.2); return self.check(what + (' (aim aside)' if again is True else ' (to the other side)'), box, turned, name, 1 if again is True else False)  # on a slow emulator the first look can fall in the pause before the board turns
        ok = not wrong; self.say('BOARD', 'OK   ' if ok else f'WRONG {len(wrong)}', what, wrong[:3], '| shots', s['shots'], 'turn', s['turnSeat'], 'pieces', sum(1 for p in s['pieces'] if p))
        if not ok: self.bad.append(what)
        return ok
    def known(self):
        if '#bar' not in self.SPOTS: self.calibrate()
    def point(self, box, dx, dy, ms=350):
        """A finger on the board: the shot goes away from (dx, dy), as in the old pull. It only points, nothing is shot."""
        w = box[2] - box[0]; n = (dx * dx + dy * dy) ** 0.5 or 1; x, y = box[0] + w * (0.5 - dx / n * 0.42), box[1] + w * (0.82 - dy / n * 0.42)
        self.touch(f'input swipe {round(x)} {round(y + w * .05)} {round(x)} {round(y)} {ms}')
    def track(self, power):
        """From where to where the finger slides on the bar for this power (0 to 1)."""
        l, t, r, b = self.SPOTS['#bar']; x = l + (r - l) * 0.1; return round(x), round(x + (r - l) * 0.75 * power), (t + b) // 2
    def slide(self, power, ms=600):
        a, z, y = self.track(power); self.touch(f'input swipe {a} {y} {z} {y} {ms}')
    def finger(self, *steps):
        """One finger that stays down: ((x, y), ...) and at the end it is still there."""
        self.clear(); self.sh('; '.join(f"input motionevent {'DOWN' if i == 0 else 'MOVE'} {round(x)} {round(y)}" for i, (x, y) in enumerate(steps)))
    def lift(self, x, y): self.sh(f'input motionevent UP {round(x)} {round(y)}')
    def pull(self, box, dx, dy, ms=600):
        """A shot with the controls since 2.4.46: point on the board, then slide the bar."""
        self.known(); self.point(box, dx, dy); time.sleep(0.3); self.slide(min(1, (dx * dx + dy * dy) ** 0.5 / 0.4), ms)
    def oldpull(self, box, dx, dy, ms=600):
        w = box[2] - box[0]; x, y = box[0] + w * 0.5, box[1] + w * 0.4; self.touch(f'input swipe {round(x)} {round(y)} {round(x + dx * w)} {round(y + dy * w)} {ms}')
    def rest(self, shots, secs=30):
        """Until the server has `shots` shots and nothing moves on the screen any more."""
        if not self.box: self.board()
        end = time.time() + secs; s = {}
        while time.time() < end:
            s = self.state()
            if s.get('shots', -1) >= shots: break
            time.sleep(0.4)
        else: self.say('THE SHOT NEVER REACHED THE SERVER', s.get('shots'), self.words()[:12]); self.bad.append(f'shot {shots}')
        old = None
        for _ in range(25):
            new = self.picture().crop(self.box).resize((232, 232)).tobytes()  # only the board: the ring around a player never stops
            if old == new: break
            old = new; time.sleep(0.7)
        return self.state()
    def frames(self, what=None):
        if what is None: self.sh(f'dumpsys gfxinfo {PKG} reset >/dev/null'); return
        g = self.sh(f'dumpsys gfxinfo {PKG}'); k = lambda n: (re.search(n + r':\s*([^\n]+)', g) or [0, '?'])[1].strip()
        self.say('FRAMES', what, k('Total frames rendered'), 'late', k('Janky frames'), 'p50', k('50th percentile'), 'p90', k('90th percentile'), 'p99', k('99th percentile'))
    def crashes(self):
        c = self.sh(f'logcat -d -b crash | grep -E "Process: {PKG}|>>> {PKG}" | tail -3; logcat -d | grep -v adbd | grep -E "ANR in {PKG}" | tail -3'); self.say('crashes or freezes:', c.strip() or 'none')
        if c.strip(): self.bad.append('crash')
def ctl(q):
    import urllib.request; urllib.request.urlopen('http://127.0.0.1:4465/ctl?' + q, timeout=10).read()
