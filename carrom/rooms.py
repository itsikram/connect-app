"""Version 2.4.44: the levels of the Ludo computer, room IDs with a password from both sides, invitations in the chat and as a notification."""
from lab import *
from tour import ck, server, relaunch, until, front, push
ANA, BEN = 'a' * 24, 'b' * 24
class Ben:
    def __init__(self):
        self.p = subprocess.Popen(['node', 'roomben.js'], cwd=HERE, stdin=subprocess.PIPE, stdout=subprocess.PIPE, stderr=subprocess.STDOUT, text=True); self.heard = []; self.n = 0
        threading.Thread(target=self.listen, daemon=True).start(); until(lambda: any(h.get('up') for h in self.heard), bool, 15)
    def listen(self):
        for l in self.p.stdout:
            try: self.heard.append(json.loads(l))
            except ValueError: print('ben:', l.strip()[:300])
    def ask(self, event, **payload):
        self.n += 1; n = self.n; self.p.stdin.write(json.dumps({'n': n, 'event': event, 'payload': payload}) + '\n'); self.p.stdin.flush()
        return (until(lambda: next((h['answer'] for h in self.heard if h.get('n') == n), None), lambda v: v is not None, 12)) or {}
    def status(self, gameId): return next((h['status'] for h in reversed(self.heard) if h.get('gameId') == gameId), None)
def write(P, field, text): P.tap(field); time.sleep(.6); P.touch('input keyevent KEYCODE_MOVE_END; input keyevent ' + ' '.join(['67'] * 12)); P.touch(f'input text {text}'); time.sleep(.6)
def down(P): P.touch('input keyevent 4'); time.sleep(1.2)
def code(P):
    b = P.wait('room-code', 25); t = next((t for i, t, _, _ in P.nodes() if i == 'room-code' and t), '') or next((t for _, t, _, _ in P.nodes() if re.fullmatch(r'\d{4} \d{4}', t)), '')
    return re.sub(r'\D', '', t)
def g_rooms(P):
    P.sh('settings put global transition_animation_scale 0'); ben = Ben()
    # 1. the level of the computer
    relaunch(P); P.tile('Ludo'); P.tap('ludo-mode-computer', 40); time.sleep(1.5); P.shot('ludo-new'); P.reach('ludo-level-hard'); time.sleep(1); P.shot('ludo-hard'); P.reach('ludo-start')
    time.sleep(6); P.shot('ludo-hard-table')  # the board never stops moving, so its words cannot be read: the list of games tells the level
    # 2. my room, with a password; Ben comes in with the ID
    relaunch(P); P.tile('Ludo'); ck(P, 'Ludo against the hard computer', until(lambda: any('Vs computer · Hard' in w for w in P.words()), bool, 30), P.words()[:20]); P.shot('ludo-games'); P.tap('ludo-mode-online', 40); time.sleep(1.5); b = P.find('2'); b and P.touch(f'input tap {(b[0]+b[2])//2} {(b[1]+b[3])//2}'); time.sleep(.6); P.shot('ludo-online'); P.reach('ludo-start')
    c = code(P); P.shot('ludo-lobby'); ck(P, 'Ludo: my room has an ID of 8 digits', len(c) == 8, c)
    write(P, 'room-password', 'mango7'); P.shot('ludo-lobby-typing'); P.tap('room-password-set'); ck(P, 'the password is set and I see it', P.wait('Password: mango7', 15), P.words()[:16])
    if not P.find('Share'): down(P)
    P.shot('ludo-lobby-locked'); a = ben.ask('room:enter', code=c); ck(P, 'without the password nobody comes in', a.get('error') == 'password', a); a = ben.ask('room:enter', code=c, password='nope'); ck(P, 'nor with a wrong one', a.get('error') == 'wrong_password', a)
    a = ben.ask('room:enter', code=c, password='mango7'); ck(P, 'Ben comes in with ID and password', a.get('ok'), a); g = a.get('gameId'); a = ben.ask('ludo:join', gameId=g); ck(P, 'the match starts', until(lambda: ben.status(g) == 'playing', bool, 15), [a, ben.heard[-2:]]); time.sleep(5); P.shot('ludo-started')
    for y in (802, 868): P.touch(f'input tap 360 {y}'); time.sleep(2.5)
    ck(P, 'my dice reaches the server', until(lambda: server('ludo:roll') or server('ludo:move'), bool, 10), server('ludo:')[-3:]); time.sleep(1); P.shot('ludo-rolled'); P.crashes()
    # 3. Ben's room; I type the ID in the menu, first without the password
    g = ben.ask('chess:create', opponent={'kind': 'open'}, color='w', host={'name': 'Ben Test'}); r = ben.ask('room:password', game='chess', gameId=g.get('gameId'), password='kiwi99'); c = (ben.ask('room:get', game='chess', gameId=g.get('gameId')).get('room') or {}).get('code'); P.say('Ben has a room', c, r)
    relaunch(P); P.tile('Chess'); P.tap('chess-join-room', 40); time.sleep(1.5); P.shot('join-empty'); write(P, 'room-entry-code', c); P.shot('join-typed'); P.tap('room-entry-join'); ck(P, 'I am asked for the password', P.wait('room-entry-problem', 15), P.words()[:16]); P.shot('join-asked')
    write(P, 'room-entry-password', 'kiwi99'); P.tap('room-entry-join'); ck(P, 'and then I sit in the game of Ben', until(lambda: ben.status(g.get('gameId')) == 'playing', bool, 20), ben.heard[-2:]); time.sleep(2); P.shot('join-done'); P.crashes()
    # 4. an ID of another game, typed in the chess menu
    g = ben.ask('carrom:create', opponent={'kind': 'open'}, variant='classic', color='w', host={'name': 'Ben Test'}); c = (ben.ask('room:get', game='carrom', gameId=g.get('gameId')).get('room') or {}).get('code')
    relaunch(P); P.tile('Chess'); P.tap('chess-join-room', 40); time.sleep(1.5); write(P, 'room-entry-code', c); P.tap('room-entry-join'); ck(P, 'an ID of a Carrom game opens Carrom', until(lambda: ben.status(g.get('gameId')) == 'playing', bool, 20), P.words()[:10]); time.sleep(2); P.shot('join-carrom'); P.crashes()
    # 5. an invitation: a message in the chat, with a button that takes the seat
    relaunch(P); g = ben.ask('chess:create', opponent={'kind': 'invite', 'profileId': ANA, 'name': 'Ana Test'}, color='w', host={'name': 'Ben Test'}); P.say('Ben invites', {k: g.get(k) for k in ('ok', 'error', 'gameId')}); time.sleep(1.2); P.shot('invite-toast'); ck(P, 'the invitation: one message, one bell entry, one push', until(lambda: (len(server('INBOX game to a')), len(server('BELL chess_invite')), len(server('PUSH a'))) == (1, 1, 1), bool, 10), server('INBOX')[-2:])
    relaunch(P); P.tap('Message'); time.sleep(3); P.shot('invite-list'); ck(P, 'the list of chats names it', any("play Chess" in w for w in P.words()), P.words()[:20]); P.tap('Ben Test'); b = P.wait('game-invite-open', 25); time.sleep(1); P.shot('invite-card'); ck(P, 'the chat shows the invitation', b, P.words()[-14:])
    if b: P.tap('game-invite-open'); ck(P, 'Join takes the seat', until(lambda: ben.status(g.get('gameId')) == 'playing', bool, 25), P.words()[:12]); time.sleep(2); P.shot('invite-joined')
    P.crashes()
    # 6. the notification, with the app closed
    g = ben.ask('carrom:create', opponent={'kind': 'invite', 'profileId': ANA, 'name': 'Ana Test'}, variant='classic', color='w', host={'name': 'Ben Test'}); d = json.loads(until(lambda: server('PUSH a'), lambda v: any('carrom' in x for x in v), 10)[-1].split('PUSH a ', 1)[1]); P.say('the push', d)
    P.sh('input keyevent 3'); time.sleep(2); P.sh(f'am kill {PKG}'); time.sleep(2); P.say('running:', P.sh(f'pidof {PKG}').strip() or 'no')
    push(P, title=d['title'], body=d['body'], **{k: v for k, v in d['data'].items() if v}); ok = until(lambda: 'invited you to play Carrom' in P.sh('dumpsys notification --noredact'), bool, 25); ck(P, 'the notification comes with the app closed', ok); P.sh('cmd statusbar expand-notifications'); time.sleep(3); P.shot('push-shade'); b = P.find('Ben Test invited you to play Carrom')
    if ck(P, 'it can be tapped', b, P.words()[:20]):
        P.sh(f'input tap {(b[0]+b[2])//2} {(b[1]+b[3])//2}'); time.sleep(12); P.shot('push-opened'); w = P.words(); ck(P, 'the tap opens the invitation', front(P) and any('Play Ben Test?' in x for x in w), w[:16]); P.say('on screen', w[:24])
        for n in ('carrom-join-yes', 'carrom-live-accept', 'Join game', 'Accept', 'Join', 'Play'):
            if P.find(n): P.say('pressing', n); P.tap(n); break
        ck(P, 'and I take the seat', until(lambda: ben.status(g.get('gameId')) == 'playing', bool, 25), P.words()[:14]); time.sleep(2); P.shot('push-joined')
    ben.p.kill()
