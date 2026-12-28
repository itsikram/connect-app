"""the first emulator (Ana) against a scripted second player (Ben):   online.py emu 1|2|3"""
from lab import *
w = 'emu'; P = Phone(w, 'a')
class Ben:
    def __init__(self):
        self.p = subprocess.Popen(['node', 'ben.js'], cwd=HERE, stdin=subprocess.PIPE, stdout=subprocess.PIPE, text=True); self.heard = []
        threading.Thread(target=lambda: [self.heard.append(json.loads(l)) for l in self.p.stdout], daemon=True).start(); self.hear('up')
    def hear(self, key, secs=15, value=None):
        end = time.time() + secs
        while time.time() < end:
            for h in self.heard:
                if key in h and (value is None or h[key] == value): self.heard.remove(h); return h
            time.sleep(0.1)
        P.say('BEN NEVER HEARD', key, value or ''); P.bad.append(f'ben: {key}'); return {}
    def do(self, what, wait=True, **more):
        self.p.stdin.write(json.dumps({'do': what, **more}) + '\n'); self.p.stdin.flush(); return self.hear('answer', 25, what) if wait else None
    def close(self): self.p.kill()
def menu():
    """Back from a game (its moving ring gives no list of buttons) or from a sheet, to the Carrom menu."""
    for _ in range(5):
        N = P.nodes(1)
        if P.find('carrom-mode-online', N) and not P.find('carrom-start', N): return
        if N and any(t == 'Menu' for _, t, _, _ in N): P.tile(); P.wait('carrom-mode-online'); return
        P.touch('input keyevent 4'); time.sleep(1.3)
ben = Ben(); part = next((a for a in sys.argv[1:] if a in '123'), '1')
try:
    menu()
    if part == '1':
        P.tap('carrom-mode-online'); time.sleep(1.5); P.shot('on-new'); P.tap('carrom-person-' + 'b' * 24); P.tap('carrom-color-w', 5); P.tap('carrom-start'); i = ben.hear('invited'); P.say('Ben is invited', i); time.sleep(1.5); P.shot('on-lobby'); P.say('waiting room', P.words()[:14])
        P.say('accept', ben.do('accept')); time.sleep(3); b = P.board(); P.check('the opening', b, False, 'on-open')
        P.pull(b, 0.03, 0.36, 1300); s = P.rest(1); P.say('Ben saw the aim', ben.do('aims')); P.check('after my shot', b, False, 'on-1')
        n = 1
        while s['turnSeat'] == 0 and n < 4: P.pull(b, -0.09, 0.3, 400); n += 1; s = P.rest(n)
        ben.do('shoot', wait=False, hold=1800); time.sleep(1.6); P.shot('on-ben-aims'); P.say('Ben shoots', ben.hear('answer', 20, 'shoot')); s = P.rest(n + 1); P.check('after the shot of Ben', b, False, 'on-2')
        ben.do('carrom:pause'); time.sleep(1.5); P.shot('on-paused'); P.say('Ben pauses:', P.words()[:14]); ben.do('carrom:resume'); time.sleep(1)
        ben.close(); time.sleep(14); P.shot('on-away')
    if part == '2':
        P.say('Ben invites', ben.do('invite', variant='points')); time.sleep(2); P.shot('in-alert'); N = P.words(); P.say('invitation', N[:20]); P.tap('carrom-invite-accept'); time.sleep(3); b = P.board(); P.check('invited, from the side of black', b, True, 'in-open')
        ben.do('shoot', wait=False, hold=2500, shot={'x': 500, 'dx': 300, 'dy': -9995, 'power': 800}); time.sleep(1.9); P.shot('in-aims'); ben.hear('answer', 20, 'shoot'); s = P.rest(1); P.check('after the first shot of Ben', b, True, 'in-1'); n = 1
        while s['turnSeat'] == 0 and n < 4: ben.do('shoot', shot={'x': 400, 'dx': -600, 'dy': -9981, 'power': 500}); n += 1; s = P.rest(n)
        P.pull(b, 0.05, 0.33, 500); s = P.rest(n + 1); P.check('after my shot from the other side', b, True, 'in-2')
        P.say('Ben gives up', ben.do('carrom:resign')); time.sleep(3); P.shot('in-won'); P.say('result', P.words()[:14]); P.say('Ben asks for another', ben.do('carrom:rematch')); time.sleep(2); P.shot('in-again'); P.say('asked', P.words()[:16])
        P.tap('carrom-rematch', 8); time.sleep(3); s = P.state(); P.say('round', s['round'], s['status']); P.check('the second game, colours swapped, same seat', b, True, 'in-round2')
    P.crashes()
except (Somebody, RuntimeError) as e: P.say('STOPPED:', e); P.shot('stopped'); P.bad.append(str(e))
ben.close(); print('RESULT online', part, 'ALL RIGHT' if not P.bad else P.bad, mem())
sys.exit(1 if P.bad else 0)
