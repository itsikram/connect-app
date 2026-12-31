"""Version 2.4.45: the popup of a secret message: press and hold, Copy, See again later, Unlock, vanishing. The server's own code answers."""
import urllib.parse, urllib.request
from lab import *
from tour import ck, server, relaunch, until, push
TEXT = 'The spare key is under the blue flower pot near the back door. Please water the plants, feed the cat twice a day, and lock the garden gate before you leave the house in the evening. Thank you, number '
def ask(**q): return json.loads(urllib.request.urlopen('http://127.0.0.1:4465/secret?' + urllib.parse.urlencode(q), timeout=20).read())
def screen(P):
    """Every window, also the popup: a plain dump can describe the page behind it."""
    x = P.sh('rm -f /sdcard/w.xml; timeout 20 uiautomator dump --windows /sdcard/w.xml >/dev/null 2>&1; cat /sdcard/w.xml'); out = []
    for n in re.findall(r'<node [^>]*>', x):
        g = lambda k: (re.search(' ' + k + r'="([^"]*)"', n) or [0, ''])[1]; out.append((g('text') or g('content-desc'), list(map(int, re.findall(r'\d+', g('bounds'))))))
    return [(t, b) for t, b in out if t]
def spot(N, name): return next((b for t, b in N if t == name), None) or next((b for t, b in N if name.lower() in t.lower()), None)
def look(P, name, secs=25):
    end = time.time() + secs
    while time.time() < end:
        N = screen(P); b = spot(N, name)
        if b: return b
        time.sleep(.5)
def tap(P, b): P.sh(f'input tap {(b[0]+b[2])//2} {(b[1]+b[3])//2}')
def chat(P): relaunch(P); P.tap('Message'); time.sleep(3); P.tap('Ben Test'); time.sleep(5)
def pin(P):
    """The phone's own lock."""
    for _ in range(12):
        N = screen(P); w = ' | '.join(t for t, _ in N)
        if re.search(r'PIN|Unlock to view', w): break
        time.sleep(.7)
    P.say('lock screen:', w[-200:]); P.sh('input text 1234; input keyevent 66'); time.sleep(1.5)
def done(P):
    """The Done button of the popup, by its colour: while the clock runs the screen never rests, so the list of buttons can not be read."""
    r, g, b = P.picture().getpixel((522, 1075)); return r < 70 and g > 160 and b > 180
SPOTS = {'Copy text': [186, 1048, 240, 1102], 'Unlock: turn': [290, 1048, 344, 1102], 'See again later': [394, 1048, 448, 1102], 'Done': [504, 1040, 653, 1110]}
def opened(P, name):
    b = look(P, 'Unlock and open secure message')
    if not ck(P, name + ': the sealed message can be opened', b, P.words()[-12:]): return None
    before = len(server('SECRET open 200')); tap(P, b); time.sleep(1.5)
    if len(server('SECRET open 200')) == before: pin(P)
    ck(P, name + ': the server hands out the content', until(lambda: len(server('SECRET open 200')) > before, bool, 15), server('SECRET')[-2:]); up = until(lambda: done(P), bool, 15); P.say('popup on the screen', up); return time.time()
class Hold:
    """A finger on the message. While it stays, the time stands still, so the screen can be read."""
    def __init__(self, P, secs): self.t = threading.Thread(target=lambda: P.adb('shell', f'input swipe 360 760 361 761 {int(secs*1000)}', t=secs + 40)); self.t.start(); self.end = time.time() + secs
    def left(self): return self.end - time.time()
def g_secret(P):
    P.sh('settings put global transition_animation_scale 0; locksettings set-pin 1234; settings put system screen_off_timeout 1800000'); P.say('lock:', P.sh('locksettings get-disabled').strip())
    # 1. hold longer than the message would stay, copy, vanish by itself
    a = ask(add=TEXT + 'one')['id']; chat(P); P.shot('secret-sealed'); t = opened(P, 'first')
    H = Hold(P, 45); time.sleep(3); N = screen(P); P.shot('secret-held'); w = ' | '.join(t for t, _ in N); names = {k: spot(N, k) for k in ('Copy text', 'Unlock: turn', 'See again later', 'Done')}
    ck(P, 'the popup shows the text and the sender', 'number one' in w and 'Ben Test' in w, w[-400:]); ck(P, 'all buttons are there', all(names.values()), names); names = {k: names[k] or SPOTS[k] for k in SPOTS}; ck(P, 'holding does not open the menu of the bubble', 'Translate' not in w and 'Report' not in w); ck(P, 'it says Paused', 'Paused' in w, w[-300:])
    clock = lambda N: next((t for t, _ in N if 'left to read' in t), ''); c1 = clock(N); time.sleep(12); c2 = clock(screen(P)); ck(P, 'the clock stands still while held', c1 and c1 == c2, (c1, c2))
    while H.left() > 2: time.sleep(.5)
    P.shot('secret-held-long'); ck(P, 'still open after 40 seconds of holding', done(P) and not server('SECRET finish')); H.t.join()
    tap(P, names['Copy text']); time.sleep(.7); P.shot('secret-copied'); end = until(lambda: server('SECRET finish 200'), bool, 60); ck(P, 'when the time is over the server is told', end, server('SECRET')[-2:])
    d = ask(look=a); ck(P, 'the content is wiped on the server', d['row'] and d['row']['payload'] == 0, d); time.sleep(1.5); P.shot('secret-gone'); ck(P, 'the chat says it has vanished', look(P, 'has vanished', 10))
    b = next((b for i, t, b, e in P.nodes() if t.lower().startswith('message') and b[1] > 900), None) or look(P, 'Message')
    P.sh(f'input tap {(b[0]+b[2])//2} {(b[1]+b[3])//2}'); time.sleep(1.5); P.sh('input keyevent 279'); time.sleep(1.5); P.shot('secret-pasted'); ck(P, 'Copy put the text on the clipboard', look(P, 'number one', 6)); P.sh('input keyevent KEYCODE_MOVE_END; ' + 'input keyevent --longpress ' + ' '.join(['67'] * 40)); P.crashes()
    # 2. see again later, twice opened, then Done
    k = ask(add=TEXT + 'two')['id']; chat(P); opened(P, 'second'); H = Hold(P, 16); time.sleep(2); w = ' | '.join(t for t, _ in screen(P)); ck(P, 'second: its own text', 'number two' in w); H.t.join(); tap(P, names['See again later'])
    ck(P, 'See again later: the server keeps it', until(lambda: server('SECRET keep 200'), bool, 12), server('SECRET')[-2:]); time.sleep(2); P.shot('secret-kept'); ck(P, 'the chat says it is kept', look(P, 'Kept to see again', 10), P.words()[-10:]); d = ask(look=k); ck(P, 'it is sealed again, with its content', d['row'] and not d['row']['opened'] and d['row']['payload'] > 0, d)
    chat(P); ck(P, 'also after closing the app', look(P, 'Kept to see again', 15)); opened(P, 'kept'); H = Hold(P, 16); time.sleep(2); w = ' | '.join(t for t, _ in screen(P)); ck(P, 'kept: the same text again', 'number two' in w, w[-200:]); H.t.join(); tap(P, names['Done'])
    ck(P, 'Done: gone for good', until(lambda: ask(look=k), lambda d: d['row'] and d['row']['payload'] == 0, 12), ask(look=k)); P.crashes()
    # 3. unlock
    u = ask(add=TEXT + 'three')['id']; chat(P); opened(P, 'third'); H = Hold(P, 6); H.t.join(); tap(P, names['Unlock: turn']); ck(P, 'Unlock: the server makes it a normal message', until(lambda: ask(look=u), lambda d: d['row'] is None and d['message']['type'] == 'text', 12), ask(look=u))
    time.sleep(2); P.shot('secret-unlocked'); ck(P, 'its text stands in the chat', look(P, 'number three', 10), P.words()[-8:]); chat(P); P.shot('secret-unlocked-again'); ck(P, 'also after closing the app', look(P, 'number three', 15))
    ck(P, 'no error in the server code', not server('SECRET ERR'), server('SECRET ERR')[:2]); P.crashes()
