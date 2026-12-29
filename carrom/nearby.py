"""Nearby play without the internet, against the app's own nearby code on this computer:   nearby.py host|join   (what the app does)"""
from lab import *
P = Phone('emu', 'a'); way = sys.argv[1]
class Peer:
    def __init__(self, role):
        self.heard = []; self.p = subprocess.Popen(['node', 'near.js', role], cwd=HERE, stdin=subprocess.PIPE, stdout=subprocess.PIPE, text=True)
        threading.Thread(target=lambda: [self.heard.append(json.loads(l)) for l in self.p.stdout], daemon=True).start()
    def hear(self, key, secs=15, value=None):
        end = time.time() + secs
        while time.time() < end:
            for h in self.heard:
                if key in h and (value is None or h[key] == value): self.heard.remove(h); return h
            time.sleep(0.1)
        P.say('BEN NEVER HEARD', key, value or ''); P.bad.append(f'ben: {key}'); return {}
    def do(self, what, wait=True, **more):
        self.p.stdin.write(json.dumps({'do': what, **more}) + '\n'); self.p.stdin.flush(); return self.hear('answer', 25, what) if wait else None
    def state(self):
        self.do('state', wait=False); return self.hear('state', 10).get('state') or {}
def seat(s): return next((i for i, n in enumerate(s['seats']) if n.startswith('Ana')), 0)
def play(ben, b, upto):
    """Shots in turn until `upto` shots were played; both sides must show the same board after each."""
    s = ben.state(); n = s['shots']
    while n < upto and s['status'] == 'playing':
        mine = s['turnSeat'] == seat(s); n += 1
        if mine: P.pull(b, 0.06 * (n % 3 - 1), 0.3, 500)
        else: ben.do('shoot', wait=False, dx=400 * (n % 3 - 1) or 300, hold=1500); time.sleep(1.5); P.shot(f'{way}-ben-aims-{n}'); a = ben.hear('answer', 20, 'shoot'); a.get('ok') or P.bad.append(f'ben could not shoot {a}')
        s = P.rest(n); P.check(f'nearby ({way}) after shot {n} by ' + ('the app' if mine else 'Ben'), b, seat(s) == 1, f'{way}-{n}')
    return s
ben = None
try:
    P.tap('carrom-mode-nearby'); time.sleep(4); P.shot(way + '-sheet')
    if way == 'host':
        P.touch('input tap 516 766'); time.sleep(3); P.shot('host-tab'); P.tap('carrom-nearby-host'); time.sleep(5); P.shot('host-room'); P.adb('forward', 'tcp:53330', 'tcp:53330'); ben = Peer('guest'); r = ben.hear('seated', 70); P.say('Ben joins', r)
        if not r.get('seated'): P.bad.append('Ben could not join')
    else:
        P.adb('forward', '--remove-all'); ben = Peer('host'); P.say('Ben hosts', ben.hear('hosting', 20)); time.sleep(12); P.shot('join-list'); b = P.wait('Join', 60); P.say('rooms', P.words()[:20])
        N = P.nodes(); r = next((b for i, t, b, e in N if i.startswith('carrom-nearby-room-')), b); P.touch(f'input tap {(r[0]+r[2])//2} {(r[1]+r[3])//2}')
    time.sleep(6); P.shot(way + '-table'); P.state = ben.state; s = ben.state(); P.say({k: v for k, v in s.items() if k != 'pieces'})
    P.calibrate(); b = P.board(); P.check(f'nearby ({way}), the opening', b, seat(s) == 1, way + '-open'); s = play(ben, b, 4); P.say('Ben saw the aim', s['aims'], 'times'); s['aims'] or P.bad.append('no aim at Ben')
    P.spot('pause'); time.sleep(2); P.shot(way + '-paused'); s = ben.state(); P.say('paused at Ben:', s['paused']); s['paused'] or P.bad.append('no pause at Ben'); P.tap('carrom-resume'); time.sleep(2); s = ben.state(); s['paused'] and P.bad.append('still paused at Ben'); s = play(ben, b, s['shots'] + 1)
    P.say('Ben gives up', ben.do('carrom:resign')); time.sleep(4); P.shot(way + '-won'); P.say('result', P.words()[:14]); P.tap('carrom-rematch'); time.sleep(1.5); P.say('Ben too', ben.do('carrom:rematch')); time.sleep(4); s = ben.state(); P.say('round', s['round'], s['status']); s['round'] == 2 or P.bad.append('no second game')
    P.check('the second nearby game', b, seat(s) == 1, way + '-r2'); play(ben, b, 2); ben.do('quit'); time.sleep(9); P.shot(way + '-ben-left'); P.say('after Ben left', P.words()[:14]); P.crashes()
except (Somebody, RuntimeError) as e: P.say('STOPPED:', e); P.shot('stopped'); P.bad.append(str(e))
if ben: ben.p.kill()
print('RESULT nearby', way, 'ALL RIGHT' if not P.bad else P.bad, mem()); sys.exit(1 if P.bad else 0)
