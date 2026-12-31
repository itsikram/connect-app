"""A game against the computer on one phone:  bot.py emu easy|medium|hard classic|points <my shots>"""
from lab import *
import random
w = 'emu'; P = Phone(w, 'a'); level = next((x for x in sys.argv if x in ('easy', 'medium', 'hard')), 'medium'); variant = 'points' if 'points' in sys.argv else 'classic'; most = int(sys.argv[-1]) if sys.argv[-1].isdigit() else 3; random.seed(3)
def players():
    o = P.sh(f'dumpsys audio | grep -A400 "players:" | grep -E "u/pid:$(dumpsys package {PKG} | grep -m1 -oE "(userId|appId)=[0-9]+" | grep -oE "[0-9]+")/"'); return len(o.split('\n')) - 1, len(re.findall('state:started', o))
try:
    for _ in range(3):
        if P.find('carrom-mode-computer'): break
        P.touch('input keyevent 4'); time.sleep(2)
    P.shot('menu2'); P.tap('carrom-mode-computer'); P.reach('carrom-level-' + level); P.shot('bot-level'); P.reach('carrom-variant-' + variant); P.shot('bot-new'); P.reach('carrom-color-w'); P.tap('carrom-start'); time.sleep(4); b = P.board(); P.shot('bot-open'); shots = 0; P.frames()
    mine = P.state().get('gameId')
    for n in range(most):
        for _ in range(60):
            s = P.state()
            if s.get('turnSeat', 0) == 0 or s.get('status') != 'playing' or s['gameId'] != mine: break
            time.sleep(0.7)
        if s.get('status') != 'playing' or s['gameId'] != mine: break
        P.rest(s['shots']); P.pull(b, random.uniform(-0.1, 0.1), random.uniform(0.28, 0.38), 400)
        if n == 0: P.say('sound players (all, playing)', players())
        s = P.rest(s['shots'] + 1); s = P.state(); P.say('server', s.get('shots'), 'shots, turn', s.get('turnSeat'))
    for _ in range(40):
        s = P.state()
        if s.get('turnSeat', 0) == 0 or s.get('status') != 'playing': break
        time.sleep(0.7)
    if P.state().get('gameId') != mine: P.wait('Play again', 30) or P.bad.append('no result shown'); P.shot('bot-over'); P.say('the game is over: the result is shown')  # finished games leave the list
    else: s = P.rest(s['shots']); P.check(f'{variant} against the computer ({level})', b, False, 'bot-end')
    P.frames('the whole game against the computer'); P.crashes()
except (Somebody, RuntimeError) as e: P.say('STOPPED:', e); P.shot('stopped'); P.bad.append(str(e))
print('RESULT bot', 'ALL RIGHT' if not P.bad else P.bad, mem())
sys.exit(1 if P.bad else 0)
