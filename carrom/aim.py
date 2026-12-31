"""The controls of 2.4.46 on one phone, a pass & play game must be on the screen: the aim stays, slide to shoot, slide back, fine steps, lens, menu."""
from lab import *
P = Phone('emu', 'a')
def ck(what, ok, more=''): P.say('OK   ' if ok else 'WRONG', what, more); ok or P.bad.append(what); return ok
def diff(a, b, box):
    """How much of this part of the screen changed, in percent."""
    x, y = a.crop(box).convert('L'), b.crop(box).convert('L'); q = list(zip(x.getdata(), y.getdata())); return 100 * sum(abs(m - n) > 24 for m, n in q) / len(q)
try:
    P.calibrate(); b = P.board(); w = b[2] - b[0]; S = P.SPOTS; n = lambda: P.state()['shots']
    seat = lambda: P.state()['turnSeat']; low = [b[0], S['#slider'][1], b[2], S['#slider'][3]]; still = P.picture('a-start')
    # 1. a finger on the board only points
    x, y = b[0] + w * .32, b[1] + w * .3; P.finger((x + 60, y + 60), (x + 30, y + 30), (x, y)); time.sleep(0.6); held = P.picture('a-lens'); P.lift(x, y); time.sleep(2.4); gone = P.picture('a-pointed')
    corner = [b[2] - round(w * .3), b[1], b[2], b[1] + round(w * .3)]; ck('a lens in the other corner while pointing', diff(still, held, corner) > 25, diff(still, held, corner)); ck('and gone afterwards', diff(still, gone, corner) < 8, diff(still, gone, corner)); ck('pointing shoots nothing', n() == 0, n()); ck('the aim stays', diff(still, gone, b) > 0.4, diff(still, gone, b))
    # 2. power, held and called off
    a, z, ty = P.track(0.55); P.finger((a, ty), ((a + z) // 2, ty), (z, ty)); time.sleep(0.6); P.shot('a-power'); P.finger  # still down
    P.sh(f'input motionevent MOVE {a + 4} {ty}'); time.sleep(0.5); P.shot('a-cancel'); P.lift(a + 2, ty); time.sleep(1.5); ck('sliding back shoots nothing', n() == 0, n())
    P.touch(f'input tap {a} {ty}'); time.sleep(1); ck('a tap on the bar shoots nothing', n() == 0, n()); P.touch(f'input swipe {z} {ty} {a} {ty} 120'); time.sleep(1); ck('a swipe the wrong way shoots nothing', n() == 0, n())
    # 3. small steps
    one = P.picture(); P.touch('input tap %d %d' % S['turnright']); time.sleep(0.3); [P.touch('input tap %d %d' % S['turnright']) for _ in range(4)]; time.sleep(2); two = P.picture('a-turned'); ck('Aim turns a little', 0 < diff(one, two, b) < 6, diff(one, two, b))
    P.touch('input swipe %d %d %d %d 1500' % (*S['turnleft'], *S['turnleft'])); time.sleep(2); three = P.picture('a-turned-long'); ck('and much when held', diff(two, three, b) > diff(one, two, b) * .8, diff(two, three, b))
    for _ in range(5): P.touch('input tap %d %d' % S['right'])
    time.sleep(2); four = P.picture('a-moved'); ck('Move moves the striker', diff(three, four, b) > 0, diff(three, four, b)); ck('and shoots nothing', n() == 0, n())
    sx, sy = S['slider']; P.touch(f'input tap {sx + 120} {sy}'); time.sleep(1.5); five = P.picture(); ck('a tap on the slider does not make the striker jump', diff(four, five, low) < 1, diff(four, five, low))
    P.touch(f'input swipe {sx} {sy} {sx - 90} {sy} 500'); time.sleep(2); six = P.picture('a-slid'); ck('sliding moves it', diff(five, six, low) > 2, diff(five, six, low))
    # 4. the shot itself, both sides
    P.frames(); P.pull(b, 0.02, 0.36, 500); P.shot('a-moving'); s = P.rest(1); P.frames('a shot from the bar'); P.check('after a shot from the bar', b, seat() == 1, 'a-shot')
    P.pull(b, -0.05, 0.12, 500); s = P.rest(2); P.check('after a soft shot', b, seat() == 1, 'a-soft')
    # 5. the menu
    P.spot('help'); time.sleep(2); P.shot('a-help'); ck('How to play opens', P.wait('Got it', 8) or P.find('Close') or len(P.words()) > 8, P.words()[:14]); P.sh('input keyevent 4'); time.sleep(1.5)
    P.spot('replay'); time.sleep(0.8); P.shot('a-replay'); P.spot('skip'); time.sleep(1.5); P.check('after a replay that was skipped', b, seat() == 1, 'a-replayed'); ck('Skip shoots nothing', n() == 2, n())
    P.spot('pullback'); time.sleep(1.5); P.touch('input tap %d %d' % (S['back'][0], S['bar'][1])); time.sleep(1); P.shot('a-pullmode'); P.oldpull(b, 0.03, 0.34, 600); s = P.rest(3); P.check('pulling back shoots when switched on', b, seat() == 1, 'a-pulled')
    P.spot('pullback'); time.sleep(1.5); P.touch('input tap %d %d' % (S['back'][0], S['bar'][1])); time.sleep(1); P.pull(b, 0.04, 0.3, 500); s = P.rest(4); P.check('and the bar again when switched off', b, seat() == 1, 'a-bar-again'); P.crashes()
except (Somebody, RuntimeError) as e: P.say('STOPPED:', e); P.shot('stopped'); P.bad.append(str(e))
print('RESULT aim', 'ALL RIGHT' if not P.bad else P.bad, mem()); sys.exit(1 if P.bad else 0)
