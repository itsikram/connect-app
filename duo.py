"""A real match between two phones: the first emulator (Ana, white) invites the emulator (Ben, black).   duo.py [most shots]
After every shot both screens must show the server's board, each from its own side."""
import random
from lab import *
A, B = Phone('emu', 'a'), Phone('emu2', 'b'); most = int(next((a for a in sys.argv[1:] if a.isdigit()), 10)); random.seed(7); print(mem()); bad = []
try:
    for p in (A, B):
        if not p.find('carrom-mode-online'): p.launch(); time.sleep(2); p.tile(); p.wait('carrom-mode-online')
    A.tap('carrom-mode-online'); A.tap('carrom-person-' + 'b' * 24); A.tap('carrom-color-w', 5); A.shot('invite'); A.tap('carrom-start')
    B.wait('carrom-invite-accept', 20); B.shot('invited'); B.tap('carrom-invite-accept'); time.sleep(4)
    A.calibrate(); B.calibrate(); a, b = A.board(), B.board(); A.check('the opening', a, False, 'duo-open'); B.check('the opening, from the other side', b, True, 'duo-open')
    for n in range(1, most + 1):
        s = A.state()
        if s['status'] != 'playing': break
        p, box = (A, a) if s['turnSeat'] == 0 else (B, b); other = B if p is A else A
        p.frames(); t = time.time(); p.pull(box, random.uniform(-0.12, 0.12), random.uniform(0.2, 0.36)); time.sleep(0.2)
        if n == 1: other.shot('duo-watching'); p.shot('duo-shooting')
        s = p.rest(n); p.frames(f'shot {n}'); other.rest(n)
        A.check(f'after shot {n} by {p.who}', a, False, f'duo-{n}'); B.check(f'after shot {n} by {p.who}', b, True, f'duo-{n}')
    # The computer takes over when somebody leaves, and an offer to play again.
    A.spot('giveup'); time.sleep(1); A.tap('carrom-ask-yes', 8); time.sleep(2); A.shot('duo-lost'); B.shot('duo-won'); A.say(A.words()[:12]); B.say(B.words()[:12])
    A.tap('carrom-rematch'); B.tap('carrom-rematch'); time.sleep(3); s = A.state(); A.say('round', s['round'], 'shots', s['shots']); A.check('the second game', a, False, 'duo-r2'); B.check('the second game', b, True, 'duo-r2')
    A.crashes(); B.crashes()
except (Somebody, RuntimeError) as e: print('STOPPED:', e); A.shot('stopped'); B.shot('stopped'); bad.append(str(e))
bad += A.bad + B.bad; print('RESULT duo', 'ALL RIGHT' if not bad else bad, mem())
sys.exit(1 if bad else 0)
