"""Small driver for the signed-app test: one process, plain adb calls.
usage: python drv.py <step> [...steps]   steps are read from the list below"""
import os, re, subprocess, sys, time
ADB = 'adb'
BASE = os.path.dirname(os.path.abspath(__file__))
PKG = 'com.connect.app'
T0 = time.time()

def adb(*args, t=25, raw=False):
    for _ in range(3):
        try:
            out = subprocess.run([ADB, '-s', 'emulator-5554', *args], capture_output=True, timeout=t).stdout
            return out if raw else out.decode('utf8', 'ignore').replace('\r', '')
        except subprocess.TimeoutExpired:
            say('adb was slow:', args[:3])
        except OSError as e:
            say('could not start adb:', e); time.sleep(3)
    return b'' if raw else ''

def sh(cmd, t=25): return adb('shell', cmd, t=t)
def say(*a): print(f'{time.time()-T0:5.0f}s', *a, flush=True)

def mem():
    m = dict(l.split(':') for l in open('/proc/meminfo')); return f"free {int(m['MemAvailable'].split()[0])//1024} MB"

def ui():
    x = sh('rm -f /sdcard/u.xml; uiautomator dump /sdcard/u.xml >/dev/null 2>&1; cat /sdcard/u.xml', t=40)
    items = []
    for n in re.findall(r'<node [^>]*>', x):
        g = lambda k: (re.search(k + r'="([^"]*)"', n) or [0, ''])[1]
        b = list(map(int, re.findall(r'\d+', g('bounds'))))
        for s in {g('text'), g('content-desc')} - {''}: items.append((s, b))
    return items

def find(text, items): return next((b for s, b in items if text in s), None)

def wait(text, secs=60):
    end = time.time() + float(secs)
    while time.time() < end:
        it = ui(); b = find(text, it)
        if b: say('see', repr(text)); return b
        time.sleep(1)
    say('NEVER SAW', repr(text), '| on screen:', [s for s, _ in ui()][:14]); return None

def tap(text, secs=30):
    b = wait(text, secs)
    if b: sh(f'input tap {(b[0]+b[2])//2} {(b[1]+b[3])//2}')
    return bool(b)

def shot(name):
    d = adb('exec-out', 'screencap', '-p', raw=True, t=40); open(f'{BASE}/shots/{name}.png', 'wb').write(d); say('picture', name, len(d))

def sheet(out, *names):
    from PIL import Image
    o = Image.new('RGB', (360 * len(names), 800))
    for i, n in enumerate(names):
        try: o.paste(Image.open(f'{BASE}/shots/{n}.png').convert('RGB').resize((360, 800)), (360 * i, 0))
        except Exception as e: say('no picture', n, e)
    o.save(f'{BASE}/shots/{out}.png')

def server(n=4):
    rows = [r for r in open(f'{BASE}/' + ('server32.log' if os.path.exists(f'{BASE}/server32.log') else 'server.log'), encoding='utf8').read().splitlines() if 'CLIENTERR' not in r and ' MEDIA ' not in r]
    for r in rows[-int(n):]: print('      server:', r[:260])

def crashes():
    c = sh('logcat -d -b crash | grep -E "Process: com.connect|>>> com.connect" | tail -3; logcat -d | grep -E "ANR in com.connect|multipart != " | tail -3', t=40)
    say('crashes or freezes:', c.strip() or 'none')

def safe():
    n = sh('iptables -t nat -S OUTPUT | grep -c 4463').strip()
    if n != '2': say('REDIRECT IS OFF', repr(n)); sh(f'am force-stop {PKG}'); sys.exit(2)

def notes():
    """Notifications Connect has on the phone right now, and the download service state."""
    n = sh('dumpsys notification --noredact', t=60)
    mine = re.findall(r'NotificationRecord\([^\n]*pkg=com\.connect\.app[^\n]*', n)
    ids = []
    for m in mine:
        i = re.search(r' id=(\d+)', m); c = re.search(r'channel=([\w.-]+)', m)
        ids.append((i.group(1) if i else '?') + ':' + (c.group(1) if c else '?'))
    titles = re.findall(r'pkg=com\.connect\.app.*?android\.title=String \(([^)]*)\)', n, re.S)
    s = sh('dumpsys activity services com.connect.app/.download.DownloadService', t=60)
    fg = 'isForeground=true' in s; alive = 'download.DownloadService' in s and 'ServiceRecord' in s
    say('NOTES', len(mine), 'from Connect', ids, 'titles', titles[:3], '| service alive', alive, 'foreground', fg)
    return len(mine), alive, fg

def top(): say('top:', (re.search(r'topResumedActivity=.*? ([\w./]+) t\d+', sh('dumpsys activity activities | grep topResumedActivity', t=40)) or [0, '?'])[1])

def up(): sh('input swipe 360 1250 360 650 600'); time.sleep(2)
def screen_off(): sh('input keyevent KEYCODE_SLEEP'); time.sleep(2); say('screen:', sh('dumpsys power | grep mWakefulness=').strip())
def screen_on(): sh('input keyevent KEYCODE_WAKEUP'); time.sleep(1); sh('wm dismiss-keyguard'); time.sleep(3); say('screen:', sh('dumpsys power | grep mWakefulness=').strip())
def home(): sh('input keyevent KEYCODE_HOME'); time.sleep(1)
def back_in(): sh(f'am start -n {PKG}/.MainActivity'); time.sleep(2)
def nap(s): time.sleep(float(s))
def ctl(q):
    import ssl, urllib.request
    urllib.request.urlopen('https://127.0.0.1:4463/ctl?' + q.replace(';', '&'), context=ssl._create_unverified_context(), timeout=10).read(); say('stand-in set', q)

def swipes(n=6, up_first=1, ms=260, gap=0.55):
    """Finger flicks up the screen (content moves up), then the same number back."""
    n = int(n)
    for _ in range(n): sh(f'input swipe 360 1150 360 420 {ms}'); time.sleep(float(gap))
    for _ in range(n): sh(f'input swipe 360 420 360 1150 {ms}'); time.sleep(float(gap))

def gfx_reset(): sh(f'dumpsys gfxinfo {PKG} reset >/dev/null', t=40); time.sleep(0.5)

def gfx(label='frames'):
    """Frame numbers Android kept since the last reset: how many frames, how many were late."""
    g = sh(f'dumpsys gfxinfo {PKG}', t=60)
    pick = lambda k: (re.search(k + r':\s*([^\n]+)', g) or [0, '?'])[1].strip()
    say('GFX', label, '| frames', pick('Total frames rendered'), '| janky', pick('Janky frames'), '| legacy janky', pick(r'Janky frames \(legacy\)'), '| p50', pick('50th percentile'), 'p90', pick('90th percentile'), 'p95', pick('95th percentile'), 'p99', pick('99th percentile'))

def typing(text='hello this is a typing test for the chat box'):
    for w in text.split(' '): sh(f'input text {w}'); sh('input keyevent 62'); time.sleep(0.15)

def key(k): sh(f'input keyevent {k}'); time.sleep(0.8)
def tapxy(x, y): sh(f'input tap {x} {y}'); time.sleep(1.2)
def meminfo(): say('app memory:', re.sub(r'\s+', ' ', sh(f'dumpsys meminfo {PKG} | grep -E "TOTAL PSS|TOTAL:" | head -1', t=60)))

if __name__ == '__main__':
    say(mem()); safe()
    for step in sys.argv[1:]:
        if ':' in step: f, a = step.split(':', 1); r = globals()[f](*a.split(','))
        else: r = globals()[step]()
        if step == 'ui': say([s for s, _ in r][:40])
    crashes(); say(mem())
