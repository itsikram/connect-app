"""Pass & play on one phone, a game must be on the screen:   solo.py emu 1|2"""
from lab import *
w = 'emu'; P = Phone(w, 'a'); print(mem())
def again():
    if 'open' not in sys.argv: P.spot('restart'); time.sleep(1)
    P.tap('carrom-ask-yes'); time.sleep(2.5); return P.rest(0)
try:
    P.calibrate('still' in sys.argv); b = P.board(); s = again(); flip = lambda s: s['turnSeat'] == 1
    P.check('a new game after Restart', b, flip(s), 'restart')
    if '1' in sys.argv:
        P.frames(); P.pull(b, 0.02, 0.36, 500); P.shot('moving'); s = P.rest(1); P.frames('a break shot and the turning board'); P.check('after the break', b, flip(s), 'break')
        P.pull(b, -0.03, 0.34, 500); s = P.rest(2); P.check('after the second shot', b, flip(s), 'second')
        P.spot('replay'); time.sleep(0.5); P.shot('replaying'); P.spot('replay'); time.sleep(1.5); P.check('after a replay that was skipped', b, flip(s), 'replay')
        P.spot('replay'); s = P.rest(2); P.check('after a whole replay', b, flip(s), 'replay2')
        P.pull(b, 0.08, 0.36, 500); s = P.rest(3); P.check('after the third shot', b, flip(s), 'third')
        again(); s = P.state(); P.check('a new game after Restart, again', b, flip(s), 'restart2')
    if '2' in sys.argv:
        if not os.environ.get('ONPHONE'):
            ctl('refuse=1'); P.pull(b, 0.02, 0.36, 500); P.shot('refused-moving'); time.sleep(5); P.rest(0); s = P.state(); P.check('after a shot the server refused', b, flip(s), 'refused')
        P.pull(b, 0.02, 0.36, 500); s = P.rest(1); P.check('the shot after that', b, flip(s), 'after-refused')
        x, y = P.SPOTS['slider']; P.touch(f'input swipe {x} {y} {x - 150} {y} 500'); time.sleep(0.8); P.shot('slid')
        P.pull(b, 0.1, 0.34, 400); P.touch('input keyevent 3'); time.sleep(2); P.launch(); time.sleep(3); s = P.rest(2); P.check('after leaving the app in the middle of a shot', b, flip(s), 'away')
        P.spot('pause'); time.sleep(1.5); P.shot('paused'); P.say('paused:', P.words()[:14]); P.tap('carrom-resume'); time.sleep(1.5); P.check('after a pause', b, flip(s), 'resumed')
        P.spot('giveup'); time.sleep(1); P.shot('giveup'); P.tap('carrom-ask-yes'); time.sleep(2.5); P.shot('result'); P.say('result:', P.words()[:16])
    P.crashes()
except (Somebody, RuntimeError) as e: P.say('STOPPED:', e); P.shot('stopped'); P.bad.append(str(e))
print('RESULT', w, 'ALL RIGHT' if not P.bad else P.bad, mem())
sys.exit(1 if P.bad else 0)
