"""Connect between two phones on one Wi-Fi without internet, on two emulators.
python lan.py <step> [<step> ...]   A = Ana (5570), B = Ben (5572). Each step can run again on its own."""
import re, subprocess, sys, time, traceback
from lab import *
results = []
NB = os.environ.get('NB', 'Ben Test')
HONOR = '192.168.1.101:41113'
class Honor: pass
def check(name, ok, info=''):
    results.append((name, bool(ok))); print(f'{time.time()-T0:5.0f}s CHECK {"PASS" if ok else "FAIL"} {name} {info}', flush=True)
def words(P): return ' | '.join(P.words())
def seen(P, text, secs=20):
    end = time.time() + secs
    while True:
        w = words(P)
        if re.search(text, w, re.I): return True
        if time.time() > end: P.say('did not see', repr(text), '| screen:', w[:400]); return False
        time.sleep(0.5)
def gone(P, text, secs=20):
    end = time.time() + secs
    while time.time() < end:
        if not re.search(text, words(P), re.I): return True
        time.sleep(0.5)
    return False
def node(P, pattern, by='any'):
    for i, t, b, e in P.nodes():
        if (by != 'text' and re.fullmatch(pattern, i or '')) or (by != 'id' and re.fullmatch(pattern, t or '', re.I)): return b
def press(P, pattern, secs=20):
    end = time.time() + secs
    while time.time() < end:
        b = node(P, pattern)
        if b: P.sh(f'input tap {(b[0]+b[2])//2} {(b[1]+b[3])//2}'); return b
        time.sleep(0.4)
    P.shot('no-' + re.sub(r'\W+', '', pattern)[:30]); raise RuntimeError(f'{P.who}: nothing called {pattern!r} | {words(P)[:300]}')
def back(P, n=1):
    for _ in range(n): P.sh('input keyevent 4'); time.sleep(1.2)
def fresh(P): P.stop(); time.sleep(1); P.sh(f'am start -n {PKG}/com.connect.app.MainActivity >/dev/null'); P.wait('Menu', 150); time.sleep(3)
def typed(P, text): P.sh("input text '%s'" % text.replace(' ', '%s'))
def ip(P): return next(iter(re.findall(r'wlan0\s+inet (\d+\.\d+\.\d+\.\d+)', P.sh('ip -4 -o addr'))), '')
def shell(P, c): return P.sh(c).strip()

def boot():
    for P in BOTH:
        for _ in range(200):
            if shell(P, 'getprop sys.boot_completed') == '1': break
            time.sleep(2)
        P.adb('root'); time.sleep(3); P.adb('wait-for-device')
        P.sh('settings put global hide_error_dialogs 1; settings put secure stylus_handwriting_enabled 0; svc power stayon true; svc data disable; logcat -G 8M; ' + '; '.join('pm disable-user --user 0 ' + a for a in 'com.google.android.googlequicksearchbox com.google.android.apps.messaging com.google.android.youtube com.google.android.apps.maps com.google.android.calendar com.android.chrome com.google.android.apps.youtube.music com.google.android.apps.wellbeing'.split()), t=120)
        P.say('booted', shell(P, 'wm size; whoami; free -m | head -2').replace('\n', ' '), 'wlan0', ip(P))
    if not B: return
    end = time.time() + 120; kicked = False
    while time.time() < end and not (ip(A) and ip(B) and '1 received' in A.sh(f'ping -c1 -W2 {ip(B)}')):
        if not kicked and time.time() > end - 80:
            kicked = True
            for P in BOTH: P.sh('svc wifi disable'); time.sleep(3); P.sh('svc wifi enable')
        time.sleep(3)
    for P in BOTH: P.say('network:', shell(P, 'ip -4 -o addr | grep -v " lo "; cat /sys/class/net/wlan0/address; ip neigh | head -5; dumpsys wifi | grep -m1 -E "mWifiInfo"')[:700].replace('\n', ' ; '))
    a, b = ip(A), ip(B)
    check('the two phones have addresses of their own on one Wi-Fi', a and b and a != b and a.rsplit('.', 1)[0] == b.rsplit('.', 1)[0], f'{a} / {b}')
    check('they reach each other', '1 received' in A.sh(f'ping -c1 -W3 {b}'), A.sh(f'ping -c1 -W3 {b}')[-160:].replace('\n', ' '))
    if not results[-1][1]: print('\n==== SUMMARY the two emulators can not reach each other, nothing was tried'); print('RESULT unlinked'); sys.exit(3)
def install():
    for P in BOTH: P.net(); P.install()
def login():
    for P, name in [(A, 'ana'), (B, 'ben')][:len(BOTH)]: check(f'{name} is signed in', P.login(name)); P.shot('signed-in')

def cut(P=None):
    """No internet and no server, but the Wi-Fi stays, and phones on it still reach each other."""
    for P in [P for P in BOTH if P.who != 'honor']:
        net = ip(P).rsplit('.', 1)[0] + '.0/24'
        P.sh('iptables -N CUT 2>/dev/null; iptables -F CUT; iptables -A CUT -o lo -j ACCEPT; iptables -A CUT -p tcp -m multiport --sports 5555 -j ACCEPT; '
             f'iptables -A CUT -d 10.0.2.2 -j REJECT; iptables -A CUT -d {net} -j ACCEPT; iptables -A CUT -d 224.0.0.0/4 -j ACCEPT; iptables -A CUT -j REJECT; '
             'iptables -C OUTPUT -j CUT 2>/dev/null || iptables -I OUTPUT -j CUT; ip6tables -I OUTPUT -j REJECT; ip6tables -I OUTPUT -o lo -j ACCEPT')
    for P, O in ((A, B), (B, A))[:len(BOTH)]:
        if P.who == 'honor' or O and O.who == 'honor': continue
        out = shell(P, 'ping -c1 -W2 8.8.8.8 >/dev/null 2>&1 && echo yes || echo no'); srv = shell(P, '(echo | nc -w3 10.0.2.2 4463) >/dev/null 2>&1 && echo yes || echo no')
        peer = shell(P, f'ping -c1 -W3 {ip(O)} >/dev/null 2>&1 && echo yes || echo no') if O else 'yes'
        check(f'{P.who}: internet and server cut, the other phone still there', (out, srv, peer) == ('no', 'no', 'yes'), f'internet={out} server={srv} other phone={peer}')
def uncut():
    for P in BOTH: P.sh('iptables -D OUTPUT -j CUT; ip6tables -D OUTPUT -j REJECT; ip6tables -D OUTPUT -o lo -j ACCEPT')
    time.sleep(3)

def messages(P): press(P, 'Message', 30); time.sleep(1.5)
def find():
    for P in BOTH: messages(P)
    t = time.time()
    check('A: Messages says there is no internet', seen(A, 'No internet', 90)); check('B: Messages says there is no internet', seen(B, 'No internet', 90))
    check('A finds Ben', seen(A, f'(Connect to|Chat with) {NB}', 60), f'{time.time()-t:.0f} s'); check('B finds Ana', seen(B, 'Connect to Ana Test|Chat with Ana Test', 60), f'{time.time()-t:.0f} s')
    A.shot('found'); B.shot('found')
def kept():
    """The chats seen with internet are still there without it, after a full restart."""
    uncut(); fresh(A); messages(A); check('with internet: the chats are listed', seen(A, 'Ben Test.*(Are you free|You:)', 40)); check('with internet: no offline card', 'No internet' not in words(A)); A.shot('list-online')
    cut(); fresh(A); messages(A); check('without: the offline card', seen(A, 'No internet', 90)); check('without: the chats are still listed', seen(A, 'Ben Test', 10), words(A)[:300]); A.shot('list-offline')
def code(P):
    end = time.time() + 20
    while time.time() < end:
        m = re.search(r'\b(\d) (\d) (\d) (\d)\b', words(P)) or re.search(r'(?<!\d)(\d)(\d)(\d)(\d)(?!\d)', words(P))
        if m: return ''.join(m.groups())
        time.sleep(0.5)
def pair():
    press(A, f'Connect to {NB}'); a, b = code(A), code(B); A.shot('code'); B.shot('code')
    check('both phones show the same number', a and a == b, f'{a} / {b}')
    press(A, 'lan-yes|Yes, same'); time.sleep(1); check('A waits for Ben', seen(A, f'Waiting for {NB}', 5)); press(B, 'lan-yes|Yes, same')
    check('both are ready', seen(A, 'Ready to chat and call', 20) and seen(B, 'Ready to chat and call', 20)); A.shot('paired'); B.shot('paired')

def in_chat(P, secs=8):
    end = time.time() + secs
    while time.time() < end:
        if node(P, 'composer-attach', 'id'): return True
        time.sleep(0.4)
    return False
def open_chat(P, name):
    if in_chat(P, 1) and name in words(P): return True
    if not node(P, f'Chat with {name}'): press(P, 'Message', 20); time.sleep(3)
    b = node(P, f'Chat with {name}'); P.say('chat button at', b)
    if not b: raise RuntimeError(f'{P.who}: no chat button | ' + words(P)[:300])
    P.sh(f'input tap {b[0]+30} {(b[1]+b[3])//2}'); ok = in_chat(P, 12); P.shot('chat-opened'); check(f'{P.who}: the chat with {name} opens', ok)
    if not ok: raise RuntimeError(f'{P.who}: the chat did not open')
def say(P, text):
    if not in_chat(P): raise RuntimeError(f'{P.who}: not in a chat | ' + words(P)[:300])
    N = P.nodes(); y = next(b for i, t, b, e in N if i == 'composer-attach'); b = max((b for i, t, b, e in N if t == 'Message' and abs((b[1]+b[3]) - (y[1]+y[3])) < 60), key=lambda b: b[2] - b[0])
    P.sh(f'input tap {(b[0]+b[2])//2} {(b[1]+b[3])//2}'); time.sleep(1); typed(P, text); time.sleep(0.6); press(P, 'Send message')
def chat():
    open_chat(A, NB); open_chat(B, 'Ana Test'); check('the first message is in the chat', seen(B, 'Offline one from Ana', 10))
    say(B, 'Offline two from Ben'); check('Ana gets the answer', seen(A, 'Offline two from Ben', 15)); say(A, 'Offline three from Ana'); check('Ben gets the next one', seen(B, 'Offline three from Ana', 15)); time.sleep(2); A.shot('chat'); B.shot('chat')
def told(P, text): return P.sh(f"dumpsys notification --noredact | grep -cF '{text}'").strip() not in ('', '0')  # only yes or no: other apps' notifications are nobody's business
def notice():
    """The emulated phone is the one that is put away: the Honor is never locked."""
    open_chat(B, 'Ana Test'); open_chat(A, NB)
    A.sh('input keyevent 3'); time.sleep(4); say(B, 'While you were away'); time.sleep(5)
    check('Ana is told while Connect is off her screen', told(A, 'While you were away'))
    A.sh('cmd statusbar expand-notifications'); time.sleep(2); A.shot('notification'); A.sh('cmd statusbar collapse'); time.sleep(1)
    A.sh('input keyevent 223'); time.sleep(20); say(B, 'Your screen was off'); time.sleep(6)
    check('Ana is told while her screen is off', told(A, 'Your screen was off'))
    A.sh('input keyevent 224; wm dismiss-keyguard'); time.sleep(2); A.sh(f'am start -n {PKG}/com.connect.app.MainActivity >/dev/null'); time.sleep(3)
    check('both are in the chat', seen(A, 'While you were away', 10) and seen(A, 'Your screen was off', 5)); A.shot('after-away')
def sound(P): return 'talks' if re.search(r'state:started.*|player.*started', P.sh(f'dumpsys audio | grep -A60 "players:" | grep -i started | head -3')) else ''
def mic(P): return 'running' in P.sh(f'appops get {PKG} RECORD_AUDIO').lower()
def cam(P): return 'running' in P.sh(f'appops get {PKG} CAMERA').lower()
def call_menu(P, which):
    if not in_chat(P, 3): open_chat(P, 'Ana Test' if P is B else NB)
    m = next(b for i, t, b, e in P.nodes() if t == 'Shared media'); P.sh(f'input tap {m[0] - (m[2]-m[0]) + 8} {(m[1]+m[3])//2}'); time.sleep(1.2); press(P, which)  # the round phone button left of Shared media has no name
def at(P, fx, fy): w, h = 720, 1600; P.sh(f'input tap {int(w*fx)} {int(h*fy)}')  # the Honor's screen cannot be read as text while a call timer runs
def end_on_b():
    if B.who != 'honor': return press(B, 'End call')
    at(B, 0.5, 0.35); time.sleep(0.7); B.shot('before-end'); at(B, 0.791, 0.899)
def keys(P): return 'mInputShown=true' in P.sh('dumpsys input_method | grep mInputShown')
def no_keys():
    for P in BOTH:
        if keys(P): P.sh('input keyevent 4'); time.sleep(1)
def dot():
    """A dot that an earlier tap of mine typed into the Honor's message box."""
    if keys(B): B.sh('input keyevent 67'); time.sleep(1); no_keys(); B.shot('no-dot'); print([t for i, t, b, e in B.nodes() if t in ('.', 'Message')])
def talk(kind):
    no_keys()
    call_menu(A, 'Audio Call' if kind == 'audio' else 'Video Call')
    check(f'{kind}: Ben\'s phone rings', seen(B, 'Incoming (voice|audio|video) call|Accept', 20)); check(f'{kind}: Ana sees that it rings', seen(A, 'Ringing|Calling|Call seen', 5)); A.shot(kind + '-ringing'); B.shot(kind + '-ringing')
    if not re.search('Incoming (voice|audio|video) call', words(B)): raise RuntimeError('no incoming call on the screen: Accept is not touched')
    press(B, 'Accept'); t = time.time(); check(f'{kind}: Ana is connected', seen(A, r'(^|\| )0\d:\d\d \|', 40), f'{time.time()-t:.0f} s'); time.sleep(5)
    A.shot(kind + '-call'); B.shot(kind + '-call'); check(f'{kind}: both microphones are in use', mic(A) and mic(B), f'{mic(A)} {mic(B)}')
    if kind == 'video': check('video: both cameras are in use', cam(A) and cam(B), f'{cam(A)} {cam(B)}')
    time.sleep(12); check(f'{kind}: still connected later', seen(A, r'(^|\| )0\d:\d\d \|', 5) and mic(B)); A.shot(kind + '-call-later'); B.shot(kind + '-call-later')
def hang(kind, P, O):
    if P is A and keys(A): A.sh('input keyevent 4'); time.sleep(1.5)
    end_on_b() if P is B else press(P, 'End call'); check(f'{kind}: the other phone hangs up too', gone(O, 'End call|Mute', 12) and in_chat(O, 12)); time.sleep(2)
    check(f'{kind}: microphones let go', not mic(A) and not mic(B)); check(f'{kind}: the call is in both chats', seen(A, f'{kind} call', 8) and seen(B, f'{kind} call', 8)); A.shot(kind + '-after'); B.shot(kind + '-after')
def keyboard():
    """Ben is typing when a video call comes in: the keyboard has to go, so that Accept can be pressed."""
    no_keys(); open_chat(B, 'Ana Test'); N = B.nodes(); y = next(b for i, t, b, e in N if i == 'composer-attach'); b = max((b for i, t, b, e in N if t == 'Message' and abs((b[1]+b[3]) - (y[1]+y[3])) < 60), key=lambda b: b[2] - b[0])
    B.sh(f'input tap {(b[0]+b[2])//2} {(b[1]+b[3])//2}'); time.sleep(2.5); check('keyboard: it is open on the phone of Ben', keys(B)); B.shot('keyboard-open')
    call_menu(A, 'Video Call'); check('keyboard: the video call comes in', seen(B, 'Incoming video call', 25)); time.sleep(1.5); B.shot('keyboard-call'); check('keyboard: it closed by itself', not keys(B)); press(B, 'Accept')
    check('keyboard: Accept works, Ana is connected', seen(A, r'(^|\| )0\d:\d\d \|', 40)); time.sleep(4); hang('video', A, B)
def hang_audio(): hang('audio', B, A)
def hang_video(): hang('video', A, B)
def audio(): talk('audio'); hang('audio', B, A)
def video(): talk('video'); hang('video', A, B)
def rx():
    m = re.findall(r'bytes_received:(\d+)', A.sh('ss -tin | grep -A1 53360')); return max(map(int, m)) if m else 0
def direct():
    no_keys(); call_menu(A, 'Video Call'); check('direct: it rings', seen(B, 'Incoming video call', 20)); no_keys(); press(B, 'Accept'); time.sleep(14)
    r, t = rx(), time.time(); time.sleep(5); kb = (rx() - r) / 1000 / (time.time() - t); A.shot('direct-video'); B.shot('direct-video'); check('direct: the media does not go over the line', kb < 15, f'{kb:.1f} kB a second')
    check('direct: cameras and microphones in use', cam(A) and cam(B) and mic(A) and mic(B))
def direct_end():
    end_on_b(); t = time.time()
    while time.time() - t < 25 and (mic(A) or cam(A)): time.sleep(0.5)
    check('direct: the other phone lets go', not mic(A) and not cam(A), f'{time.time()-t:.0f} s'); time.sleep(2); check('direct: the Honor lets go', not mic(B) and not cam(B)); A.shot('direct-end'); B.shot('direct-end')
def decline():
    no_keys()
    call_menu(A, 'Audio Call'); check('decline: it rings', seen(B, 'Accept', 20)); press(B, 'Decline'); check("decline: Ana's call closes", gone(A, 'End call|Calling|Ringing', 15))
def off_net():
    B.clear(front=False); B.sh("setsid nohup sh -c 'sleep 2101; settings delete global private_dns_mode; settings delete global private_dns_specifier' >/dev/null 2>&1 &")
    B.sh('settings put global private_dns_specifier invalid.invalid; settings put global private_dns_mode hostname'); time.sleep(2); check('the Honor has no internet', 'unknown host' in B.sh('ping -c1 -W2 onlinestorefrontsigns.com 2>&1 | head -1'))
    cut(); [P.sh(f'am force-stop {PKG}') for P in BOTH]; time.sleep(1.5); [P.sh(f'am start -n {PKG}/com.connect.app.MainActivity >/dev/null') for P in BOTH]
    for P in BOTH: P.wait('Message', 60); messages(P)
    check('A is ready to chat', seen(A, f'Chat with {NB}', 40)); check('B is ready to chat', seen(B, 'Chat with Ana Test', 30))
def ring_off_screen():
    no_keys(); open_chat(A, NB); B.sh('input keyevent 3'); time.sleep(3); call_menu(A, 'Audio Call'); time.sleep(6); B.shot('ring-home')
    check('a call rings while Connect is off the screen', seen(B, 'Incoming (voice|audio|video) call', 15))
    press(A, 'End call|Cancel'); time.sleep(4); B.shot('ring-home-over'); check('and stops when Ana gives up', gone(B, 'Incoming (voice|audio|video) call', 10)); B.sh(f'am start -n {PKG}/com.connect.app.MainActivity >/dev/null'); time.sleep(3)

def hold(P, b, secs):
    if P.who == 'honor': P.clear()
    x, y = (b[0]+b[2])//2, (b[1]+b[3])//2; t = threading.Thread(target=lambda: P.adb('shell', f'input swipe {x} {y} {x+2} {y+2} {int(secs*1000)}', t=secs+40)); t.start(); return t
def walkie():
    call_menu(A, 'Walkie-talkie'); check('walkie: Ben is asked', seen(B, 'wants to talk', 20)); B.shot('walkie-asked'); press(B, 'Join')
    check('walkie: both connected', seen(A, 'Connected', 25) and seen(B, 'Connected', 25)); A.shot('walkie'); B.shot('walkie')
    for P, O, who in ((A, B, 'Ana'), (B, A, 'Ben')):
        b = P.wait('Hold to talk', 20); t = hold(P, b, 7); time.sleep(3); on, other = mic(P), mic(O); check(f'walkie: {who} talks and the other phone shows it', seen(O, 'is talking', 4)); check(f'walkie: only {who}\'s microphone is on', on and not other, f'{on} {other}'); O.shot('walkie-hears-' + who); t.join(); time.sleep(2)
    press(A, 'Leave walkie-talkie'); time.sleep(2); press(B, 'Leave walkie-talkie', 8); check('walkie: closed', gone(A, 'Hold to talk', 8) and gone(B, 'Hold to talk', 8))

def tile(P, name): P.launch(); check(f'{name}: found in the menu', P.tile(name)); time.sleep(3)
def chess():
    fresh(A); tile(A, 'Chess'); A.shot('chess-menu'); check('chess: says the games stay on this phone', seen(A, 'internet|this phone|offline', 5)); press(A, 'chess-mode-computer|Vs computer.*'); time.sleep(1.5); A.shot('chess-new'); press(A, 'chess-color-w'); press(A, 'chess-start|Start game'); time.sleep(4); A.shot('chess-board')
    press(A, 'chess-square-e2|.*e2.*'); time.sleep(0.8); press(A, 'chess-square-e4|.*e4.*'); time.sleep(8); A.shot('chess-moved'); w = words(A)
    check('chess: e4 is played and the computer answers', re.search(r'\be4\b', w) and seen(A, 'Your turn|Your move', 15), w[:300])
    fresh(A); tile(A, 'Chess'); check('chess: the game is still there after closing the app', node(A, 'chess-game-.*')); press(A, 'chess-game-.*'); time.sleep(4); A.shot('chess-again'); check('chess: it opens again with the move', seen(A, 'e4, white pawn', 10))
def chess_pass():
    fresh(A); tile(A, 'Chess'); press(A, 'chess-mode-local|Pass & play.*'); time.sleep(1); press(A, 'chess-start|Start game'); time.sleep(4); press(A, 'chess-square-d2|.*d2.*'); time.sleep(0.8); press(A, 'chess-square-d4|.*d4.*'); time.sleep(3); A.shot('chess-pass'); check('chess: pass and play works', seen(A, 'd4, white pawn', 8), words(A)[:200])
def carrom():
    fresh(A); tile(A, 'Carrom'); A.shot('carrom-menu'); press(A, 'carrom-mode-computer|Vs computer.*'); time.sleep(1.5); press(A, 'carrom-color-(w|white)', 5) if node(A, 'carrom-color-(w|white)') else None; press(A, 'carrom-start|Start game'); time.sleep(5); A.shot('carrom-board')
    A.calibrate(still=True); box = A.board(); before = A.picture('carrom-before').crop(box); A.pull(box, 0.0, 0.28); time.sleep(12); A.shot('carrom-shot'); after = A.picture().crop(box)
    from PIL import ImageChops; d = ImageChops.difference(before, after).convert('L').point(lambda p: 255 if p > 40 else 0).histogram()[255] / (after.size[0] * after.size[1]); check('carrom: the shot moved the pieces', d > 0.01, f'{d*100:.1f}% of the board changed')
    fresh(A); tile(A, 'Carrom'); check('carrom: the game is still there after closing the app', node(A, 'carrom-game-.*')); press(A, 'carrom-game-.*'); time.sleep(5); A.shot('carrom-again'); check('carrom: it opens again', not node(A, 'carrom-gone')); back(A, 2)

def online_again():
    uncut(); t = time.time(); check('A is online again', gone(A, 'No internet', 90), f'{time.time()-t:.0f} s'); check('B is online again', gone(B, 'No internet', 60)); time.sleep(12)
    log = [l for l in open(f'{HERE}/server.log', encoding='utf8') if 'SOCKETMSG' in l]; print(''.join(log[-12:]))
    for text in ('Offline one from Ana', 'Offline two from Ben'): rows = [l for l in log if text in l]; check(f'the server gets "{text}" once, with its time and "already there"', len([l for l in rows if '"again":false' in l]) == 1 and '"received":true' in rows[0] and '"sentAt":"20' in rows[0], str(len(rows)))
    A.shot('online-again'); B.shot('online-again')
def online_ana():
    A.net(); fresh(A); messages(A); check('Ana is online again', gone(A, 'No internet', 60)); time.sleep(12); A.shot('ana-online')
    log = [l for l in open(f'{HERE}/server.log', encoding='utf8') if 'SOCKETMSG' in l]; print(''.join(l[:330] + '\n' for l in log[-8:]))
    for text in ('Offline one from Ana', 'Offline three from Ana'):
        rows = [l for l in log if text in l]; check(f'the server gets "{text}", with the time it was written', bool(rows) and '"sentAt":"20' in rows[0], f'{len(rows)} times')
def crashes():
    for P in BOTH: P.crashes(); open(f'{HERE}/log-{P.who}.txt', 'w', encoding='utf8').write(P.sh('logcat -d', t=90)); [check(f'{P.who}: no crash', False, b) for b in P.bad]
def look():
    for P in BOTH: P.shot('look'); P.say(words(P)[:700])

if __name__ == '__main__':
    A, B = Phone('emu', 'a'), None if os.environ.get('ONE') else Honor() if os.environ.get('NB') else Phone('emu2', 'b'); BOTH = [P for P in (A, B) if P]
    for name in sys.argv[1:]:
        print(f'\n==== {name}', flush=True)
        try: globals()[name]()
        except Exception as e:
            traceback.print_exc(); check(f'{name}: got through', False, str(e)[:300])
            for P in BOTH:
                try: P.shot('stopped-' + name)
                except Exception: pass
    bad = [n for n, ok in results if not ok]; print('\n==== SUMMARY', sum(ok for _, ok in results), 'of', len(results), 'passed'); [print('FAILED', n) for n, ok in results if not ok]
    sys.exit(1 if bad or not results else 0)
