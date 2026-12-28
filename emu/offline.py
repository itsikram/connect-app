"""Walkie-talkie without internet and the own profile page offline, on two emulators.
offline.py  (A = emulator-5554 Ana, B = emulator-5556 Ben)"""
import math, os, struct, subprocess, sys, time, threading, json, re, urllib.request, traceback
from lab import *

ANA, BEN = 'a' * 24, 'b' * 24
results = []
def check(name, ok, info=''):
    results.append((name, bool(ok))); print(f'{time.time()-T0:5.0f}s CHECK {"PASS" if ok else "FAIL"} {name} {info}', flush=True)

def sh_host(cmd, t=60):
    return subprocess.run(cmd, shell=True, capture_output=True, text=True, timeout=t).stdout

# ---- sound: what comes out of a phone's speaker, and is the far phone's "voice" in it
def heard(sink, secs):
    """Fraction of 100 ms windows of the sink that hold the microphone's tone (1700 Hz)."""
    p = subprocess.Popen(f'timeout -s INT {secs} parec --latency-msec=50 --device={sink}.monitor --format=s16le --rate=16000 --channels=1', shell=True, stdout=subprocess.PIPE)
    raw = p.communicate()[0]
    n = len(raw) // 2; data = struct.unpack('<%dh' % n, raw[:n * 2]); W = 1600; hits = total = 0
    k = round(W * 1700 / 16000); c = 2 * math.cos(2 * math.pi * k / W)
    for i in range(0, n - W + 1, W):
        s1 = s2 = 0.0; energy = 0.0
        for x in data[i:i + W]:
            s0 = x + c * s1 - s2; s2, s1 = s1, s0; energy += x * x
        power = s1 * s1 + s2 * s2 - c * s1 * s2
        total += 1
        if energy > W * 200 * 200 and power > 0.15 * energy * W / 2: hits += 1
    return round(hits / max(1, total), 2), total

# ---- the app
def seen(P, text, secs=20):
    end = time.time() + secs
    while True:
        words = ' | '.join(P.words())
        if text.lower() in words.lower(): return True
        if time.time() > end: return False
        time.sleep(0.6)
def gone(P, text, secs=20):
    end = time.time() + secs
    while time.time() < end:
        if text.lower() not in ' | '.join(P.words()).lower(): return True
        time.sleep(0.6)
    return False
def size(P): return list(map(int, re.findall(r'(\d+)x(\d+)', P.sh('wm size'))[-1]))
def back(P): P.sh('input keyevent 4'); time.sleep(1.5)
def fresh(P): P.stop(); time.sleep(1.5); P.launch(); P.wait('Menu', 150); time.sleep(3)
def menu(P): P.tap('Menu', 60); time.sleep(2)
def scroll_to(P, name, tries=10, exact=True):
    W, H = size(P)
    for _ in range(tries):
        b = next((b for i, t, b, e in P.nodes() if (t == name if exact else name.lower() in t.lower()) and H * 0.07 < b[1] and b[3] < H * 0.9 and b[3] > b[1]), None)
        if b: return b
        P.sh(f'input swipe {W//2} {int(H*0.7)} {W//2} {int(H*0.42)} 400'); time.sleep(1.2)
    return None
def press(P, b): P.sh(f'input tap {(b[0]+b[2])//2} {(b[1]+b[3])//2}')
def open_tab(P, name):
    W, H = size(P)
    if not scroll_to(P, 'Posts', 8): return False
    for _ in range(4):
        b = next((b for i, t, b, e in P.nodes() if t == 'Posts'), None)
        if not b or b[1] < H * 0.6: break
        P.sh(f'input swipe {W//2} {int(H*0.6)} {W//2} {int(H*0.35)} 500'); time.sleep(1.5)
    for _ in range(4):
        N = P.nodes(); row = next((b for i, t, b, e in N if t == 'Posts' and H * 0.07 < b[1] < H * 0.88), None)
        hit = next((b for i, t, b, e in N if row and (t == name or t.startswith(name + ',')) and abs(b[1] - row[1]) < 60 and b[0] < W * 0.82), None)
        if hit: P.sh(f'input tap {hit[0]+30} {(hit[1]+hit[3])//2}'); return True
        if not row: return False
        y = (row[1] + row[3]) // 2
        P.sh(f'input swipe {int(W*0.8)} {y} {int(W*0.25)} {y} 400'); time.sleep(1.2)
    return False
def walkie_screen(P):
    fresh(P); menu(P)
    b = scroll_to(P, 'Walkie-talkie')
    if not b: P.shot('no-walkie-tile'); raise RuntimeError('no walkie-talkie tile')
    press(P, b); time.sleep(2.5)
def profile(P):
    menu(P); P.tap('View your profile', 30); time.sleep(3)

def talk_button(P):
    b = P.wait('Hold to talk', 30)
    if not b: raise RuntimeError('no talk button on ' + P.who)
    return ((b[0] + b[2]) // 2, (b[1] + b[3]) // 2)
def hold(P, at, secs):
    x, y = at
    t = threading.Thread(target=lambda: P.adb('shell', f'input swipe {x} {y} {x+2} {y+2} {int(secs*1000)}', t=secs + 40)); t.start(); return t
def mic_on(P):
    o = P.sh(f'appops get {PKG} RECORD_AUDIO'); return 'running' in o.lower()
def proxy_lines():
    return [json.loads(l) for l in open(f'{HERE}/proxy.log') if l.strip()]
def chunks(since, direction):
    return [l for l in proxy_lines()[since:] if l.get('event') == 'walkie:audio' and l.get('dir') == direction]

def talk(label, speaker, sat, listener, sink, offline_dir=None):
    """speaker holds Talk for 6 s; the listener's speaker is recorded meanwhile."""
    before = len(proxy_lines())
    t = hold(speaker, sat, 7); time.sleep(2.2)
    on = mic_on(speaker); other = mic_on(listener)
    got = heard(sink, 3.5)
    listener.shot(re.sub(r'\W+', '-', label) + '-listening')
    t.join(); time.sleep(2.5)
    check(f'{label}: the voice comes out of the other phone', got[0] >= 0.3, f'tone in {got[0]*100:.0f}% of {got[1]} windows')
    # online, the phone keeps the microphone open for a while after a turn (as before)
    check(f'{label}: microphone in use while Talk is held' + (', not on the listener' if offline_dir else ''), on and (not offline_dir or not other), f'talker={on} listener={other}')
    if offline_dir:
        c = chunks(before, offline_dir)
        check(f'{label}: voice passed over the local link', len(c) > 20 and max(x['rms'] for x in c) > 0.02, f'{len(c)} chunks, loudest {max([x["rms"] for x in c] or [0])}')
        time.sleep(1.5)
        check(f'{label}: microphone let go after the button', not mic_on(speaker))

# ---- internet on and off
def cut(P):
    # Wi-Fi off, mobile data left on: it carries the emulator's only local address.
    # Internet is cut by the firewall rules below, on every interface.
    P.sh('svc wifi disable; svc data enable'); time.sleep(8)
    for rule in ('-j REJECT', '-o lo -j ACCEPT', '-d 10.0.2.2 -p tcp --dport 53350 -j ACCEPT', '-p tcp --sport 53350 -j ACCEPT'):
        P.sh(f'iptables -I OUTPUT {rule}')
    P.sh('ip6tables -I OUTPUT -j REJECT; ip6tables -I OUTPUT -o lo -j ACCEPT')
    a = P.sh('ping -c1 -W3 8.8.8.8 >/dev/null 2>&1 && echo yes || echo no').strip()
    b = P.sh('(echo | nc -w3 10.0.2.2 4463) >/dev/null 2>&1 && echo yes || echo no').strip()
    addresses = P.sh('ip -4 -o addr | grep -v " lo "'); P.say('local addresses:', addresses.replace(chr(10), ' ; '))
    if '10.0.2.' not in addresses:
        P.sh('svc wifi enable'); time.sleep(10); P.say('with Wi-Fi:', P.sh('ip -4 -o addr | grep -v " lo "').replace(chr(10), ' ; '))
    check(f'{P.who}: internet and server really cut', a == 'no' and b == 'no', f'ping={a} server={b}')
def uncut(P):
    for rule in ('-j REJECT', '-o lo -j ACCEPT', '-d 10.0.2.2 -p tcp --dport 53350 -j ACCEPT', '-p tcp --sport 53350 -j ACCEPT'):
        P.sh(f'iptables -D OUTPUT {rule}')
    P.sh('ip6tables -D OUTPUT -j REJECT; ip6tables -D OUTPUT -o lo -j ACCEPT; svc wifi enable; svc data enable'); time.sleep(8)

def files(P, account): return P.sh(f'ls /data/data/{PKG}/files/profile-cache/{account} 2>/dev/null').split()
def colour_on_screen(P, rgb):
    im = P.picture(); W, H = im.size; n = 0
    for y in range(0, H, 6):
        for x in range(0, W, 6):
            p = im.getpixel((x, y))
            if all(abs(a - b) < 30 for a, b in zip(p, rgb)): n += 1
    return n

def hole(on): urllib.request.urlopen(f'http://127.0.0.1:4466/hole?on={1 if on else 0}', timeout=10).read()

def open_host(P, other):
    walkie_screen(P)
    P.adb('forward', 'tcp:53351', 'tcp:53350')
    P.tap('Start a nearby walkie-talkie', 30); time.sleep(3); P.shot('hosting')
    check(f'{P.who} hosts: room open and waiting', seen(P, 'Room number', 20), str(P.words()[:8]))
def join(G, H, name):
    walkie_screen(G); G.tap('Join a nearby walkie-talkie', 30)
    found = G.wait(f'Join {name}', 40); G.shot('search')
    check(f'{G.who} finds {name} by searching', found)
    if not found: raise RuntimeError('not found')
    press(G, found)
def accept(H, G, who):
    asked = H.wait('Accept', 30); H.shot('asked')
    check(f'{H.who} is asked before {who} gets in', asked)
    if asked: press(H, asked)
    check('both say connected', seen(H, 'Connected', 30) and seen(G, 'Connected', 30), f'{H.words()[:5]} / {G.words()[:5]}')
def leave(P): P.tap('Leave walkie-talkie', 20); time.sleep(2)

def ready(who, name):
    P = Phone(who, name[0])
    for _ in range(100):
        if P.sh('getprop sys.boot_completed').strip() == '1': break
        time.sleep(2)
    P.adb('root'); time.sleep(3); P.adb('wait-for-device'); P.say('booted', P.sh('wm size; whoami').replace('\n', ' '), mem())
    P.sh('settings put global hide_error_dialogs 1; settings put secure stylus_handwriting_enabled 0; svc power stayon true; logcat -G 8M; ' + '; '.join('pm disable-user --user 0 ' + a for a in 'com.google.android.googlequicksearchbox com.google.android.apps.messaging com.google.android.apps.photos com.google.android.youtube com.google.android.apps.maps com.google.android.calendar com.android.chrome com.google.android.apps.youtube.music com.google.android.apps.wellbeing'.split()), t=90)
    P.net(); P.install(); ok = P.login(name)
    for _ in range(2):
        if ok: break
        P.say('sign-in failed, once more'); P.sh('svc wifi disable; svc data disable'); time.sleep(3); P.sh('svc wifi enable; svc data enable'); time.sleep(12); P.net(); P.stop(); time.sleep(2); ok = P.login(name)
    if not ok: P.shot('not-signed-in'); raise RuntimeError('not signed in')
    print(subprocess.run([ADB, '-s', P.serial, 'emu', 'avd', 'hostmicon'], capture_output=True, text=True, timeout=30).stdout, flush=True)
    return P

def section(name, f):
    print(f'\n==== {name}', flush=True)
    try: f()
    except Exception as e:
        traceback.print_exc(); check(f'{name}: the script got through', False, str(e))
        for P in (A, B):
            try: P.shot('stopped-' + re.sub(r'\W', '', name)); P.say(P.words()[:20])
            except Exception: pass
        hole(False)

A = ready('emu', 'ana'); B = ready('emu2', 'ben')

def profile_online():
    fresh(A); profile(A)
    check('profile online: name and posts', seen(A, 'Ana Test') and scroll_to(A, 'Post 1 by Ana Test', 12, exact=False))
    time.sleep(10); A.shot('profile-online')
    f = files(A, ANA)
    check('profile online: saved on the phone, with both pictures', 'data.json' in f and any(x.startswith('cover-') for x in f) and any(x.startswith('avatar-') for x in f), str(f))

def online_walkie():
    walkie_screen(A); fresh(B)
    b = A.wait('Walkie-talkie with Ben Test, online', 40) or A.wait('Walkie-talkie with Ben Test', 20); press(A, b)
    j = B.wait('Join', 30); B.shot('online-invite'); check('online: the friend is asked', j); press(B, j)
    check('online: both connected', seen(A, 'Connected', 30) and seen(B, 'Connected', 30), f'{A.words()[:6]} / {B.words()[:6]}')
    at, bt = talk_button(A), talk_button(B)
    talk('online A to B', A, at, B, 'outB')
    talk('online B to A', B, bt, A, 'outA')
    leave(B); check('online: the other one leaving shows waiting', seen(A, 'Waiting for', 20)); leave(A)
    check('online: both closed', gone(A, 'Hold to talk') and gone(B, 'Hold to talk'))

def go_offline():
    cut(A); cut(B)

def profile_offline():
    fresh(A); profile(A); time.sleep(6)
    A.shot('profile-offline')
    check('profile offline after a full close: name', seen(A, 'Ana Test'))
    check('profile offline: says it is showing the saved copy', seen(A, 'No internet. Showing what was saved', 40), str(A.words()[:20]))
    check('profile offline: bio, followers', seen(A, 'Offline test bio of Ana') and seen(A, '12 followers'))
    check('profile offline: cover picture drawn', colour_on_screen(A, (255, 0, 255)) > 200, str(colour_on_screen(A, (255, 0, 255))))
    check('profile offline: profile picture drawn', colour_on_screen(A, (255, 220, 0)) > 100, str(colour_on_screen(A, (255, 220, 0))))
    check('profile offline: details and posts', scroll_to(A, 'Post 1 by Ana Test', 6, exact=False))
    A.shot('profile-offline-posts')
    for tab, text in (('Connects', 'Cleo Test'), ('Videos', 'Old video number 1'), ('Images', None)):
        fresh(A); profile(A)
        opened = open_tab(A, tab)
        time.sleep(4); A.shot('profile-offline-' + tab.lower())
        check(f'profile offline: {tab} tab opens', opened)
        if text: check(f'profile offline: {tab} content', scroll_to(A, text, 6, exact=False), ' | '.join(A.words())[:200])
        else:
            scroll_to(A, 'Posts', 3); A.sh('input swipe 360 1200 360 600 400'); time.sleep(3); A.shot('profile-offline-images-list')
            check('profile offline: saved images drawn', colour_on_screen(A, (0, 200, 255)) + colour_on_screen(A, (255, 0, 255)) > 1500 and 'No images found' not in ' | '.join(A.words()), str(A.words()[:12]))
    fresh(A); profile(A)
    d = scroll_to(A, 'Like', 8, exact=False)
    if d:
        press(A, d); check('profile offline: a like says there is no internet', seen(A, 'No internet connection', 8), str(A.words()[:12])); A.shot('offline-like')
    else: check('profile offline: found a Like button', False)

def nearby_basic():
    open_host(A, B); join(B, A, 'Ana Test'); accept(A, B, 'Ben'); A.shot('nearby-host'); B.shot('nearby-guest')
    at, bt = talk_button(A), talk_button(B)
    talk('nearby host to joiner', A, at, B, 'outB', 'toGuest')
    talk('nearby joiner to host', B, bt, A, 'outA', 'toHost')
    # one talker at a time
    before = len(proxy_lines()); t = hold(A, at, 8); time.sleep(2)
    check('nearby: the other phone shows who is talking', seen(B, 'is talking', 8))
    u = hold(B, bt, 3); u.join()
    check('nearby: a second talker is not let in', not chunks(before, 'toHost') and not mic_on(B))
    t.join(); time.sleep(2)

def nearby_limit():
    at = talk_button(A); t = hold(A, at, 75); time.sleep(8)
    check('60 s limit: talking', seen(B, 'is talking', 8))
    time.sleep(48); B.shot('limit-before'); check('60 s limit: still talking before it', seen(B, 'is talking', 3))
    time.sleep(10); A.shot('limit-after')
    check('60 s limit: the turn ends on both phones', gone(B, 'is talking', 8) and not mic_on(A))
    t.join(); time.sleep(2)

def nearby_background():
    at = talk_button(A); B.sh('input keyevent 3'); time.sleep(12)
    before = len(proxy_lines()); t = hold(A, at, 7); time.sleep(2); got = heard('outB', 3.5); t.join()
    check('nearby: voice still reaches the joiner with its app in the background', len(chunks(before, 'toGuest')) > 20, str(len(chunks(before, 'toGuest'))))
    check('nearby: still heard with the joiner app in the background', got[0] >= 0.3, str(got))
    B.sh(f'am start -n {PKG}/com.connect.app.MainActivity >/dev/null'); time.sleep(5); B.shot('back-from-background')
    check('nearby: still connected on return', seen(B, 'Connected', 15) and seen(A, 'Connected', 15), str(B.words()[:8]))

def nearby_lost():
    hole(True); time.sleep(14); A.shot('lost-host'); B.shot('lost-guest')
    check('lost link: the host says so', seen(A, 'Lost the link', 10), str(A.words()[:8]))
    check('lost link: the joiner says reconnecting', seen(B, 'Reconnecting', 10), str(B.words()[:8]))
    hole(False)
    check('lost link: comes back by itself, nobody asked again', seen(B, 'Connected', 40) and seen(A, 'Connected', 20) and not A.find('Accept'))
    at, bt = talk_button(A), talk_button(B)
    talk('after reconnect', B, bt, A, 'outA', 'toHost')

def nearby_leave():
    leave(B); A.shot('joiner-left')
    check('joiner leaves: the host shows it and waits', seen(A, 'left. Waiting', 15), str(A.words()[:8]))
    check('joiner leaves: joiner screen closed', gone(B, 'Hold to talk', 10))
    join(B, A, 'Ana Test'); accept(A, B, 'Ben'); leave(A); B.shot('host-left')
    check('host leaves: the joiner is told', seen(B, 'ended the walkie-talkie', 15), str(B.words()[:8]))
    ok = B.find('OK')
    if ok: press(B, ok)
    check('host leaves: nothing left on either screen', gone(B, 'Hold to talk', 10) and gone(A, 'Hold to talk', 10))

def nearby_reversed():
    open_host(B, A); join(A, B, 'Ben Test'); accept(B, A, 'Ana')
    at, bt = talk_button(A), talk_button(B)
    talk('reversed: host Ben to Ana', B, bt, A, 'outA', 'toGuest')
    talk('reversed: joiner Ana to host Ben', A, at, B, 'outB', 'toHost')

def call(P, on):
    print(subprocess.run([ADB, '-s', P.serial, 'emu', 'gsm', 'call' if on else 'cancel', '5551234'], capture_output=True, text=True, timeout=30).stdout, flush=True)

def nearby_call_on_host():
    call(B, True); time.sleep(6); B.shot('call-on-host'); A.shot('call-on-host-other')
    check('a call on the host ends it for the joiner', seen(A, 'ended the walkie-talkie', 15), str(A.words()[:8]))
    call(B, False); time.sleep(4)
    ok = A.find('OK')
    if ok: press(A, ok)
    fresh(B); check('after the call: nothing left open on the host', gone(B, 'Hold to talk', 5))

def nearby_call_on_joiner():
    open_host(A, B); join(B, A, 'Ana Test'); accept(A, B, 'Ben')
    call(B, True); time.sleep(6); B.shot('call-on-joiner')
    check('a call on the joiner closes it there; the host shows it', seen(A, 'left. Waiting', 15), str(A.words()[:8]))
    call(B, False); time.sleep(4); fresh(B)
    check('after the call: joiner screen clean', gone(B, 'Hold to talk', 5))

def nearby_long_lost():
    join(B, A, 'Ana Test'); accept(A, B, 'Ben')
    hole(True); time.sleep(150); B.shot('long-lost')
    check('a link that stays lost closes with a message, no stuck screen', seen(B, 'was lost', 20), str(B.words()[:8]))
    hole(False); ok = B.find('OK')
    if ok: press(B, ok)
    check('and the host keeps waiting, usable', seen(A, 'Lost the link', 5) or seen(A, 'Waiting', 5))
    leave(A)

def nobody_there():
    walkie_screen(B); B.tap('Join a nearby walkie-talkie', 30)
    check('search with nobody hosting ends with a clear message', seen(B, 'No walkie-talkie found', 60), str(B.words()[:10])); B.shot('nobody')

def second_account():
    uncut(A)
    fresh(A); menu(A); b = scroll_to(A, 'Add another account', 10, exact=False)
    press(A, b); time.sleep(2)
    if not A.find('Email address'):
        n = A.find('Add another account') or A.find('Add account')
        if n: press(A, n); time.sleep(3)
    A.tap('Email address', 30); A.sh('input text ben@example.com'); A.tap('Password'); A.sh('input text test-only-1'); back(A); A.tap('Log in'); time.sleep(10)
    n = A.find('Not now')
    if n: press(A, n)
    check('second account added', A.wait('Menu', 90))
    cut(A); fresh(A); profile(A); time.sleep(6); A.shot('second-account-offline')
    words = ' | '.join(A.words())
    check('second account offline: shows its own name', 'Ben Test' in words, words[:250])
    check('second account offline: nothing of the first one', 'Ana Test' not in words.replace('Ana Test ·', '') and 'bio of Ana' not in words and 'by Ana' not in words, words[:250])
    check('second account offline: says posts need internet', scroll_to(A, 'Connect to the internet to load your posts', 4, exact=False))
    fresh(A); menu(A); s = scroll_to(A, 'Switch account', 10, exact=False); press(A, s); time.sleep(2)
    A.tap('Switch to Ana Test', 20); time.sleep(12); A.wait('Menu', 90); fresh(A); profile(A); time.sleep(5); A.shot('first-account-again')
    check('back on the first account, still offline: its own saved page', seen(A, 'Offline test bio of Ana'))
    f = files(A, ANA); check('its files are there', 'data.json' in f, str(f))
    fresh(A); menu(A); o = scroll_to(A, 'Log out', 12, exact=False); press(A, o); time.sleep(2)
    c = [n for n in A.nodes() if n[1].lower() == 'log out']; press(A, c[-1][2]); time.sleep(20); A.shot('logged-out')
    check('logging out removes that account\'s saved profile', not files(A, ANA), str(files(A, ANA)))

ONLY = [x for x in open(f'{HERE}/only.txt').read().split(',') if x.strip()] if os.path.exists(f'{HERE}/only.txt') else []
for name, f in (('profile online', profile_online), ('walkie online (regression)', online_walkie), ('internet off', go_offline),
                ('profile offline', profile_offline), ('nearby', nearby_basic), ('nearby 60 s limit', nearby_limit), ('nearby background', nearby_background),
                ('nearby lost link', nearby_lost), ('nearby leave', nearby_leave), ('nearby roles reversed', nearby_reversed), ('call on host', nearby_call_on_host),
                ('call on joiner', nearby_call_on_joiner), ('link lost for good', nearby_long_lost), ('nobody hosting', nobody_there), ('second account', second_account)):
    if not ONLY or name in ONLY: section(name, f)

for P in (A, B):
    try:
        P.crashes(); open(f'log-{P.who}.txt', 'w').write(P.sh('logcat -d *:W', t=90))
        for b in P.bad: check('no crash', False, b)
    except Exception: traceback.print_exc()
print('\n==== SUMMARY', sum(ok for _, ok in results), 'of', len(results), 'passed')
for n, ok in results:
    if not ok: print('FAILED', n)
sys.exit(0 if all(ok for _, ok in results) else 1)
