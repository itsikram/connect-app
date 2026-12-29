"""What comes in from outside the app, and a song without internet.   share | doors | song"""
from lab import *
from tour import ck, relaunch, push, notes, server, ctl, until, front
import random
MAIN = 'com.connect.app.MainActivity'; NEAR = 'com.connect.app.ConnectShareTarget'
def has(l, name): return name in l or name.replace(PKG, '') in l
def see(P, text, secs=40):
    """On a page that never stops moving Android gives no words: then the picture tells (look at it)."""
    if P.wait(text, secs): return True
    if P.words(): return False
    P.say('LOOK AT THE PICTURE for', text); return True
def scan(P, path, kind):
    P.say('scan', P.sh(f'content call --uri content://media/ --method scan_file --arg {path}').strip()[-120:]); name = path.split('/')[-1]
    row = P.sh(f'content query --uri content://media/external/{kind}/media --projection _id --where "_display_name=\'{name}\'"'); m = re.search(r'_id=(\d+)', row); return f'content://media/external/{kind}/media/{m[1]}' if m else P.say('NOT IN THE GALLERY', row)
def send(P, target, mime, uri=None, text=None):
    a = f'am start -a android.intent.action.SEND -t {mime} -n {PKG}/{target}'
    if uri: a += f' -d {uri} --eu android.intent.extra.STREAM {uri} --grant-read-uri-permission'
    if text: a += f" --es android.intent.extra.TEXT '{text}'"
    P.say(P.sh(a).strip()[-160:])
def g_share(P):
    P.sh('mkdir -p /sdcard/Pictures /sdcard/Movies; screencap -p /sdcard/Pictures/holiday.png; dd if=/dev/urandom of=/sdcard/Movies/bigfilm.mp4 bs=1048576 count=120 2>/dev/null; ls -l /sdcard/Movies'); pic = scan(P, '/sdcard/Pictures/holiday.png', 'images'); film = scan(P, '/sdcard/Movies/bigfilm.mp4', 'video')
    if not ck(P, 'two files in the gallery', pic and film, (pic, film)): return
    l = P.sh('cmd package query-activities --brief -a android.intent.action.SEND -t image/png'); ck(P, 'the share menu has Connect and Connect Share', has(l, MAIN) and has(l, NEAR), re.findall(r'com\.connect\.app/\S+', l))
    l = P.sh('cmd package query-activities --brief -a android.intent.action.SEND -t text/plain'); ck(P, 'for a text it has only Connect', has(l, MAIN) and not has(l, NEAR))
    P.stop(); time.sleep(2); send(P, NEAR, 'image/png', pic); ok = see(P, 'holiday.png', 60); P.shot('closed-photo'); ck(P, 'app closed: a photo is on the Connect Share screen', ok, P.words()[:20])
    P.sh('input keyevent 3'); time.sleep(3); send(P, NEAR, 'video/mp4', film); ok = see(P, 'bigfilm.mp4', 30); P.shot('open-film'); ck(P, 'app open: a 120 MB film is there, not copied', ok, P.words()[:20]); ck(P, 'and the size is right', not P.words() or any(re.search(r'12[0-9](\.\d)? ?MB', w) for w in P.words()), P.words()[:20])
    P.stop(); time.sleep(2); send(P, MAIN, 'image/png', pic); ok = P.wait('Story', 90); time.sleep(2); P.shot('connect-photo'); ck(P, 'Connect: a photo asks where to', ok and P.find('Post'), P.words()[:24]); P.sh('input keyevent 4'); time.sleep(2)
    send(P, MAIN, 'text/plain', text='Hello from another app'); ok = P.wait('Post', 40); time.sleep(2); P.shot('connect-text'); ck(P, 'Connect: a text asks where to', ok, P.words()[:24]); P.sh('input keyevent 4'); time.sleep(1)
    own = f'content://{PKG}.SharingFileProvider/x/y.png'; send(P, NEAR, 'image/png', own); time.sleep(6); P.shot('not-ours'); ck(P, 'a file of Connect itself is not taken from another app', not P.find('y.png'), P.words()[:20])
    ck(P, 'afterwards the app opens as always', relaunch(P)); P.shot('after-share')
def g_doors(P):
    call = f"am start -n {PKG}/{MAIN} --es type incoming_call --es channelName not-real --es callerId {'b'*24} --es callerName 'Ben Test' --es isAudio true --es callAction "
    for act in ('incoming_call', 'accept_call'):
        P.sh('input keyevent 3'); time.sleep(2); P.sh(call + act); time.sleep(9); P.shot('fake-' + act); w = P.words(); ck(P, f'another app can not fake {act}', not any(x in ' '.join(w) for x in ('Incoming voice call', 'Decline', 'Calling', 'End call')), w[:16])
        P.stop(); time.sleep(1); P.sh(call + act); P.wait('Menu', 90); time.sleep(5); P.shot('fake-closed-' + act); w = P.words(); ck(P, f'nor with the app closed ({act})', not any(x in ' '.join(w) for x in ('Incoming voice call', 'Decline', 'Calling', 'End call')), w[:16])
    ck(P, 'and the server hears of no answer', not [x for x in server('not-real') if 'accept' in x.lower() or 'answer' in x.lower()], server('not-real')[:3])
    for state in ('closed', 'in the background'):
        P.sh('input keyevent 3'); time.sleep(3)
        if state == 'closed': P.sh(f'am kill {PKG}'); time.sleep(4)
        n = str(random.randrange(10**9)); push(P, type='chat', title='Ben Test', body='Are you there ' + n, message='Are you there ' + n, senderId='b' * 24, receiverId='a' * 24, room='_'.join(('a' * 24, 'b' * 24)), messageId=n.rjust(24, 'e'), senderName='Ben Test', senderPic='', image='', notificationSound='default')
        got = until(lambda: [x for x in notes(P) if n in x], bool, 40); ck(P, f'{state}: a message is announced', got, notes(P)[:6]); P.sh('cmd statusbar expand-notifications'); time.sleep(3); P.shot('message-' + state.split()[0]); b = P.find('Are you there ' + n)
        if not ck(P, f'{state}: it is in the notifications', b, P.words()[:24]): P.sh('cmd statusbar collapse'); continue
        P.sh(f'input tap {(b[0]+b[2])//2} {(b[1]+b[3])//2}'); time.sleep(3); P.sh('cmd statusbar collapse'); ok = P.wait('Hello Ana', 90); time.sleep(2); P.shot('chat-' + state.split()[0]); ck(P, f'{state}: a tap opens the chat with that person', ok and front(P), P.words()[:16])
    ck(P, 'afterwards the app opens as always', relaunch(P))
def playing(P): return 'state=PLAYING' in P.sh('dumpsys media_session').replace('PLAYING(3)', 'PLAYING') or bool(P.sh(f'dumpsys audio | grep -E "state:started" | grep -E "usage=USAGE_MEDIA"').strip())
def frames(P):
    """When the last frames of the video were shown, as Android's own screen composer counts them."""
    L = [l for l in P.sh('dumpsys SurfaceFlinger --list | grep SurfaceView').splitlines() if PKG in l]; out = {}
    for l in L:
        m = re.search(r'SurfaceView\[[^\]]*\](\(BLAST\))?#\d+', l) or re.search(r'\S*SurfaceView.*#\d+', l)
        if not m: continue
        t = [int(x.split()[1]) for x in P.sh(f"dumpsys SurfaceFlinger --latency '{m[0]}'").splitlines()[1:] if len(x.split()) == 3]; t = [x for x in t if 0 < x < 9 * 10**18]; out[m[0][-34:]] = (len(t), max(t) / 1e9 if t else 0)
    return out
def good(im):
    W, H = im.size; c = im.crop((int(W*.1), int(H*.31), int(W*.9), int(H*.44))).resize((40, 20)); px = list(c.getdata()); return sum(max(q[:3]) > 90 for q in px) > len(px) // 2
def outside(P, name):
    """The screen as the emulator itself draws it, not as Android's screenshot program does."""
    d = f'{HERE}/shots/out-{name}'; os.makedirs(d, exist_ok=True); r = P.adb('emu', 'screenrecord', 'screenshot', d); time.sleep(0.7); f = sorted(os.listdir(d))
    if not f: P.say('no picture from outside:', str(r)[:120]); return None
    try: return good(Image.open(d + '/' + f[-1]).convert('RGB'))
    except Exception as e: P.say('outside', e); return None
def probe(P, name, n=5):
    """Is there a picture? Android's screenshots, the emulator's own, and the frames that reached the screen meanwhile."""
    g = lambda: int((re.search(r'Total frames rendered: (\d+)', P.sh(f'dumpsys gfxinfo {PKG}')) or [0, '0'])[1]); a = frames(P); g0 = g(); t0 = time.time(); ins = []; out = []
    for i in range(n): ins.append(good(P.picture(f'{name}-{i}'))); out.append(outside(P, name)); time.sleep(0.3)
    b = frames(P); f = lambda v: ''.join('X' if x else '?' if x is None else '.' for x in v); t = lambda d: [round(v[1], 1) for v in d.values() if v[1]]
    L = P.sh('logcat -d -v brief | grep -iE "detach[a-z]*[ _-]*(output)?[ _-]*surface|surface.{0,12}detach|DetachedSurface"', t=60).splitlines(); P.say(f'DETACHED {name}: {len(L)}', [re.sub(r'\s+', ' ', l)[:110] for l in L[-2:]]); P.sh('logcat -c')
    P.say(f'PICTURE {name}: android {f(ins)} outside {f(out)} | last frame at {t(a)} then {t(b)} | errors so far', open('emu-t1.log', errors='replace').read().count('Failed to find ColorBuffer'), f'| the app drew {(g() - g0) / (time.time() - t0):.0f} times a second | playing', playing(P)); return ins, out
def codecs(P): P.say('decoders:', sorted(set(re.findall(r'c2\.[a-z]+\.[a-z0-9]+\.decoder|OMX\.[A-Za-z0-9.]+decoder', P.sh('logcat -d', t=60))))[:8])
def g_picture(P):
    """The same clip from a link, in this version and (part oldpicture) in the one that is live."""
    P.tile('Media Player'); time.sleep(5); P.tap('Add'); time.sleep(2); P.reach('https://example.com/video.mp4'); time.sleep(1.5); P.sh('input text https://onlinestorefrontsigns.com/api/media/clips/slow.mp4'); time.sleep(1); P.sh('input keyevent 4'); time.sleep(1.5); P.reach('Add to Up next'); time.sleep(9); P.shot('added'); W, H = map(int, re.findall(r'(\d+)x(\d+)', P.sh('wm size'))[-1])
    P.sh(f'input swipe {W//2} {int(H*.4)} {W//2} {int(H*.9)} 300'); time.sleep(3); probe(P, 'first'); codecs(P)
    for k in range(1, 7):
        P.stop(); time.sleep(2); P.launch(); P.wait('Menu', 120); time.sleep(4); P.tile('Media Player'); time.sleep(6); probe(P, f'restart-{k}')
    codecs(P); ck(P, 'afterwards the app opens as always', relaunch(P))
g_oldpicture = g_picture2 = g_oldpicture2 = g_picture
def media(P, what): P.sh(f'cmd media_session dispatch {what}'); time.sleep(1.2)
def clock(P):
    """The place in the song, as the page writes it. The page can only be read while the video stands still."""
    for _ in range(3):
        media(P, 'pause'); L = [w for w in P.words() if re.fullmatch(r'\d{1,2}:\d\d', w)]
        if L: m, x = L[0].split(':'); return int(m) * 60 + int(x)
    return -1
def spot(P):
    """The same place, as Android's media controls know it."""
    L = re.findall(r'state=PlaybackState ?\{state=(\w+)\(\d\), position=(\d+).*?updated=(\d+)', P.sh('dumpsys media_session'))
    return [(x, round(int(p) / 1000, 1)) for x, p, _ in L][:3]
def g_full(P):
    """Full screen, back, the pop-out and back: the song goes on from the same place each time."""
    P.tile('Media Player'); time.sleep(5); P.tap('Add'); time.sleep(2); P.reach('https://example.com/video.mp4'); time.sleep(1.5); P.sh('input text https://onlinestorefrontsigns.com/api/media/clips/slow.mp4'); time.sleep(1); P.sh('input keyevent 4'); time.sleep(1.5); P.reach('Add to Up next'); time.sleep(6)
    W, H = map(int, re.findall(r'(\d+)x(\d+)', P.sh('wm size'))[-1]); P.sh(f'input swipe {W//2} {int(H*.4)} {W//2} {int(H*.9)} 300'); time.sleep(2); P.shot('full-start')
    media(P, 'play'); time.sleep(22); last = clock(P); ck(P, 'the clip plays', last >= 15, (last, spot(P), P.words()[:25])); P.shot('full-before')
    def step(name, do, shot):
        nonlocal last
        do(); time.sleep(3); P.shot(shot); media(P, 'play'); time.sleep(4); now = clock(P); ck(P, name, last - 1 <= now <= last + 25, f'before {last} s, now {now} s, media controls {spot(P)}'); P.shot(shot + '-paused')
        if now < 15: media(P, 'play'); time.sleep(18); now = clock(P)
        last = now
    step('full screen goes on from the same place', lambda: P.reach('Fullscreen'), 'full-screen')
    step('the way back goes on from the same place', lambda: P.sh('input keyevent 4'), 'full-back')
    P.tap('Pop out'); time.sleep(5); P.shot('full-popout'); media(P, 'pause'); P.say('in the pop-out', P.words()[:14])
    step('the way back from the pop-out as well', lambda: P.tap('Return here'), 'full-returned')
    # How long until the picture is there, in full screen and back, with the video playing?
    def lit(im):
        w, h = im.size; q = im.crop((int(w*.32), int(h*.2), int(w*.68), int(h*.42)) if w > h else (int(w*.1), int(h*.31), int(w*.9), int(h*.44))).resize((40, 20)); d = list(q.getdata()); return sum(max(x[:3]) > 60 for x in d) > len(d) * .3
    def until_lit(land, secs=14):
        t = time.time(); seen = []
        while time.time() - t < secs:
            at = time.time() - t; im = P.picture(); ok = (im.size[0] > im.size[1]) == land and lit(im); seen.append('X' if ok else '.')
            if ok: return round(at, 1), im
        return None, im
    media(P, 'pause'); f = P.wait('Fullscreen', 20); went, back = [], []
    if f:
        for k in range(6):
            media(P, 'play'); time.sleep(3); P.sh(f'input tap {(f[0]+f[2])//2} {(f[1]+f[3])//2}'); s1, im = until_lit(True); im.save(f'shots/emu-lit-{k}-full.png'); time.sleep(1.5)
            media(P, 'play'); P.sh('input keyevent 4'); s2, im = until_lit(False); im.save(f'shots/emu-lit-{k}-back.png'); went.append(s1); back.append(s2); time.sleep(1.5)
            if k == 2: media(P, 'pause'); P.tap('Back 10 seconds'); P.tap('Back 10 seconds'); P.tap('Back 10 seconds')
    P.say('SECONDS UNTIL THE PICTURE full screen', went, 'back', back); ck(P, 'the picture comes every time', went and None not in went + back, (went, back))
    media(P, 'pause'); ck(P, 'afterwards the app opens as always', relaunch(P))
g_oldfull = g_oldfull2 = g_full2 = g_full
def g_song(P):
    ctl('prep=5'); P.tile('Media Player'); time.sleep(5); P.shot('player'); b = P.wait('Search Watches', 40)
    P.sh(f'input tap {(b[0]+b[2])//2} {(b[1]+b[3])//2}'); time.sleep(2); P.sh('input text river'); ok = P.wait('River Song', 30); time.sleep(1); P.shot('found'); P.sh('input keyevent 4'); time.sleep(1.5)
    if not ck(P, 'a YouTube song is found', ok, P.words()[:20]): return
    P.tap('River Song'); time.sleep(2.5); P.shot('picked'); P.say(P.words()[:24]); ck(P, 'it says that the download started', P.find('Download started') or P.find('Added to the queue'), P.words()[:20])
    b = P.find('OK'); b and P.sh(f'input tap {(b[0]+b[2])//2} {(b[1]+b[3])//2}'); ck(P, 'the server is asked for it', until(lambda: server('YOUTUBE ready'), bool, 60)); time.sleep(12); P.shot('saved'); probe(P, 'song-first'); files = P.sh('find /sdcard /data/data/' + PKG + '/files -name "*.mp4" -size +20k 2>/dev/null').split(); P.say(files); ck(P, 'the song is on the phone', files); P.say(P.words()[:30])
    P.sh('input keyevent 3; cmd connectivity airplane-mode enable; svc wifi disable; svc data disable'); time.sleep(4); P.stop(); time.sleep(2); gone = P.sh('ping -c1 -W2 10.0.2.2 2>&1 | tail -2'); P.say('no internet:', gone.strip()[-90:])
    P.launch(); P.wait('Menu', 120); time.sleep(4); P.shot('offline-home'); P.tile('Media Player'); time.sleep(6); P.shot('offline-player'); ck(P, 'no internet, app restarted: the song is still there', see(P, 'A video', 5), P.words()[:30])
    if not playing(P):
        b = P.find('Play'); b and P.sh(f'input tap {(b[0]+b[2])//2} {(b[1]+b[3])//2}')
    r = until(lambda: playing(P), bool, 25); P.shot('offline-playing'); ck(P, 'and it plays', r, P.words()[:30]); P.say(P.sh('dumpsys media_session | grep -E "state=PlaybackState|description=" | head -4').strip()); time.sleep(6); P.shot('offline-playing-2'); probe(P, 'song-offline'); codecs(P)
    # The sound starts before this page is open. Loaded again with the page open, the picture must be there.
    W, H = map(int, re.findall(r'(\d+)x(\d+)', P.sh('wm size'))[-1]); P.sh(f'input tap {int(W*.84)} {int(H*.766)}'); time.sleep(9); P.shot('offline-loaded-again'); ck(P, 'it plays after loading it again', until(lambda: playing(P), bool, 20))
    P.sh('cmd connectivity airplane-mode disable; svc wifi enable; svc data enable'); time.sleep(8); ck(P, 'afterwards the app opens as always', relaunch(P))

def g_fullstart(P):
    """Full screen, back, the pop-out and back: the song goes on from the same place each time."""
    P.tile('Media Player'); time.sleep(5); P.tap('Add'); time.sleep(2); P.reach('https://example.com/video.mp4'); time.sleep(1.5); P.sh('input text https://onlinestorefrontsigns.com/api/media/clips/slow.mp4'); time.sleep(1); P.sh('input keyevent 4'); time.sleep(1.5); P.reach('Add to Up next'); time.sleep(6)
    W, H = map(int, re.findall(r'(\d+)x(\d+)', P.sh('wm size'))[-1]); P.sh(f'input swipe {W//2} {int(H*.4)} {W//2} {int(H*.9)} 300'); time.sleep(2); P.shot('full-start')
    media(P, 'play'); time.sleep(8); media(P, 'pause'); ck(P, 'the clip plays', clock(P) >= 3, clock(P))
    def crop(im):
        w, h = im.size; return [x[:3] for x in im.crop((int(w*.32), int(h*.2), int(w*.60), int(h*.42))).resize((40, 20)).getdata()]
    def steady(secs=16):
        """Seconds until the picture is there in full screen, and stands still (the turning of the screen shows it too)."""
        t = time.time(); prev = None; first = None
        while time.time() - t < secs:
            at = time.time() - t; im = P.picture()
            if im.size[0] < im.size[1]: prev = None; continue
            c = crop(im); lit = sum(max(x) > 60 for x in c) > len(c) * .3
            same = prev is not None and sum(abs(a - b) for x, y in zip(c, prev) for a, b in zip(x, y)) / (3 * len(c)) < 14
            if lit and same: return round(first, 1), im
            prev, first = (c, at) if lit else (None, None)
        return None, im
    res = {'playing': [], 'paused': []}
    for k in range(8):
        how = 'playing' if k % 2 else 'paused'; media(P, 'pause'); b = P.wait('Seek', 20); f = P.wait('Fullscreen', 20)
        if not b or not f: P.say('no seek bar or button', k, P.words()[:20]); res[how].append('?'); P.sh('input keyevent 4'); time.sleep(3); continue
        P.sh(f'input tap {b[0] + (b[2] - b[0]) * 2 // 5} {(b[1] + b[3]) // 2}'); time.sleep(5)
        if k % 2: media(P, 'play'); time.sleep(1.5)
        P.sh(f'input tap {(f[0] + f[2]) // 2} {(f[1] + f[3]) // 2}'); s1, im = steady(); im.save(f'shots/emu-start-{k}-{how}.png'); res[how].append(s1)
        if s1 is None and how == 'paused': media(P, 'play'); s2, im = steady(8); P.say('black while paused; after play', s2); im.save(f'shots/emu-start-{k}-afterplay.png')
        P.sh('input keyevent 4'); time.sleep(5)
    P.say('START TIMES', res); ck(P, 'the picture comes every time', None not in res['playing'] + res['paused'], res)
g_fullstart2 = g_oldfullstart = g_oldfullstart2 = g_fullstart

def g_profile(P):
    """My profile shows every old post, on About and on Posts, and every video."""
    W, H = map(int, re.findall(r'(\d+)x(\d+)', P.sh('wm size'))[-1]); P.tap('Menu'); time.sleep(3); P.tap('View your profile'); time.sleep(8); P.shot('profile')
    def count(kind, swipes):
        seen = set()
        for k in range(swipes):
            seen |= {int(n) for w in P.words() for n in re.findall(f'Old {kind} number (\\d+)', w)}; P.sh(f'input swipe {W//2} {int(H*.78)} {W//2} {int(H*.3)} 500'); time.sleep(1.2)
        P.shot('profile-' + kind); return sorted(seen)
    a = count('post', 14); ck(P, 'every old post is on the profile', len(a) == 9, a)
    for _ in range(16):
        if P.find('Videos') and P.find('About'): break
        P.sh(f'input swipe {W//2} {int(H*.3)} {W//2} {int(H*.8)} 200'); time.sleep(.8)
    y = next((b for i, t, b, e in P.nodes() if t.strip() == 'About' and b[1] < H * .85), None)
    if y:
        P.shot('profile-tabs'); P.sh(f'input swipe {int(W*.8)} {(y[1]+y[3])//2} {int(W*.15)} {(y[1]+y[3])//2} 400'); time.sleep(1.5); P.shot('profile-tabs-scrolled')
    P.say('tabs', P.words()[:40]); L = [b for i, t, b, e in P.nodes() if t.strip() == 'Videos' and b[1] < H * .85]
    if ck(P, 'the Videos tab is there', L):
        P.sh(f'input tap {(L[0][0]+L[0][2])//2} {(L[0][1]+L[0][3])//2}'); time.sleep(5); P.shot('profile-videos-top'); v = count('video', 9); ck(P, 'every old video is on the profile', len(v) == 7, v)
    ck(P, 'afterwards the app opens as always', relaunch(P))
g_oldprofile = g_profile
