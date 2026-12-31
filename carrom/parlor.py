"""Version 2.4.42: Chor Police, Call Break and 8 Ball Pool (computer without internet, and online), YouTube songs that play at once, the home screen widgets."""
from lab import *
from tour import ck, server, relaunch, until, front, pid
from doors import playing, probe, see
TILES = {'police': 'Chor Police', 'callbreak': 'Call Break', 'pool': '8 Ball Pool'}
def ids(P, start): return [(i, b) for i, t, b, e in P.nodes() if i.startswith(start) and e and b[3] > b[1]]
def press(P, b): P.touch(f'input tap {(b[0]+b[2])//2} {(b[1]+b[3])//2}')
def internet(P, on):
    P.sh('cmd connectivity airplane-mode disable; svc wifi enable; svc data enable' if on else 'cmd connectivity airplane-mode enable; svc wifi disable; svc data disable'); time.sleep(8 if on else 4)
    P.say('internet', 'on' if on else 'off', P.sh('ping -c1 -W2 10.0.2.2 2>&1 | tail -1').strip()[-60:])
def still(P): P.sh('settings put global transition_animation_scale 0')
def menu(P, g): relaunch(P); ck(P, f'{TILES[g]} is in the Menu', P.tile(TILES[g])); return ck(P, f'{TILES[g]} opens', P.wait(f'{g}-mode-computer', 40), P.words()[:12])
def computer(P, g):
    if not menu(P, g): return False
    P.shot(g + '-menu'); P.tap(f'{g}-mode-computer'); time.sleep(1.5); P.shot(g + '-new'); P.reach(f'{g}-level-easy'); time.sleep(.5); P.reach(f'{g}-start'); time.sleep(5); P.shot(g + '-table'); return True
def police(P, secs=420):
    end = time.time() + secs; guesses = rounds = 0
    while time.time() < end:
        N = P.nodes(1); g = next(((i, b) for i, t, b, e in N if i.startswith('police-guess-') and e), None); n = next((b for i, t, b, e in N if i == 'police-next' and e), None)
        if any(i == 'police-result' for i, *_ in N): break
        if g: press(P, g[1]); guesses += 1; time.sleep(1.5); P.shot(f'police-guess{guesses}')
        elif n: rounds += 1; press(P, n)
        time.sleep(1)
    P.shot('police-result'); P.say('guesses', guesses, 'rounds passed by hand', rounds, P.words()[:24]); return P.find('police-result')
def cards(P, most, secs=600):
    """Bids 2, then plays the first card that may be played."""
    end = time.time() + secs; bids = played = 0
    while time.time() < end and played < most:
        N = P.nodes(1); bid = next((b for i, t, b, e in N if i == 'callbreak-bid-2' and e), None); mine = [(i, b) for i, t, b, e in N if re.match(r'callbreak-card-\d', i) and e]
        if any(i in ('callbreak-next', 'callbreak-result') for i, *_ in N): break
        if bid: press(P, bid); bids += 1; time.sleep(1.5); P.shot('callbreak-after-bid')
        elif mine:
            left = len([1 for i, *_ in N if re.match(r'callbreak-card-\d', i)])
            for i, b in mine:
                press(P, b); time.sleep(1.4)
                if len(ids(P, 'callbreak-card-')) < left: played += 1; break
            if played in (1, 7): P.shot(f'callbreak-card{played}')
        time.sleep(.6)
    P.say('bids', bids, 'cards', played, P.words()[:20]); return bids, played
def shots(P, n):
    ok = 0
    for k in range(n):
        end = time.time() + 90
        while time.time() < end:
            N = P.nodes(1); 
            if any(i == 'pool-result' for i, *_ in N): P.shot('pool-result'); return ok
            t = next((b for i, t, b, e in N if i == 'pool-touch' and e), None); c = next((b for i, t, b, e in N if i.startswith('pool-choose-') and e), None)
            if c: press(P, c)
            if t: break
            time.sleep(1)
        else: P.say('my turn never came', P.words()[:16]); P.shot('pool-no-turn'); break
        w = P.find('pool-power'); f = P.find('pool-felt') or P.find('pool-table'); before = P.picture().crop(f).resize((240, 420)).tobytes()
        if k: P.touch(f'input swipe {(t[0]+t[2])//2} {(t[1]+t[3])//2} {(t[0]+t[2])//2 + 60*(-1)**k} {(t[1]+t[3])//2 - 90} 400'); time.sleep(1)
        P.shot(f'pool-aim{k}'); x, y = (w[0]+w[2])//2, w[1] + (w[3]-w[1])//10; P.touch(f'input swipe {x} {y} {x} {y + int((w[3]-w[1])*.62)} 700'); time.sleep(1); P.shot(f'pool-moving{k}'); time.sleep(6); P.shot(f'pool-after{k}')
        after = P.picture().crop(f).resize((240, 420)).tobytes(); moved = sum(abs(a - b) > 40 for a, b in zip(before, after)); P.say('shot', k + 1, 'points of the picture that changed', moved, P.words()[:14]); ok += moved > 300
    return ok
def g_games(P):
    still(P); internet(P, False)
    if computer(P, 'police'): ck(P, 'Chor Police without internet: a whole game to the result', police(P)); P.crashes()
    if computer(P, 'callbreak'):
        b, c = cards(P, 13); time.sleep(5); P.shot('callbreak-round'); ck(P, 'Call Break without internet: a bid and all 13 cards of a round', b == 1 and c == 13, (b, c)); P.say('after the round', P.words()[:24])
        relaunch(P); P.tile('Call Break'); P.wait('callbreak-your-games', 30); P.shot('callbreak-kept'); g = ids(P, 'callbreak-game-'); ck(P, 'Call Break: the game is still there after closing the app', g)
        if g: press(P, g[0][1]); ck(P, 'and it opens again', P.wait('callbreak-table', 30)); time.sleep(3); P.shot('callbreak-again')
        P.crashes()
    if computer(P, 'pool'): n = shots(P, 3); ck(P, 'Pool without internet: three shots move the balls, the computer plays in between', n == 3, n); P.crashes()
    internet(P, True)
def g_gamesonline(P):
    still(P); heard = []; ben = subprocess.Popen(['node', 'parlorben.js'], cwd=HERE, stdout=subprocess.PIPE, stderr=subprocess.STDOUT, text=True)
    threading.Thread(target=lambda: [heard.append(l.strip()) for l in ben.stdout], daemon=True).start(); until(lambda: any('up' in h for h in heard), bool, 15)
    for g in ('callbreak', 'police', 'pool'):
        if not menu(P, g): continue
        P.tap(f'{g}-mode-online'); time.sleep(2); P.shot(g + '-online'); P.reach(f'{g}-person-' + 'b' * 24); time.sleep(1); P.shot(g + '-picked'); P.reach(f'{g}-start'); lobby = P.wait(f'{g}-lobby', 20); P.shot(g + '-lobby')
        ck(P, f'{TILES[g]} online: Ben gets the invitation', until(lambda: any(f'"invited":"{g}"' in h for h in heard), bool, 20), heard[-3:]); ck(P, f'{TILES[g]} online: the waiting room is shown', lobby)
        if not ck(P, f'{TILES[g]} online: Ben is in', until(lambda: any(f'"accepted":"{g}","ok":true' in h for h in heard), bool, 25), heard[-3:]): continue
        time.sleep(3)
        if P.find(f'{g}-play-computer'): P.tap(f'{g}-play-computer'); time.sleep(3)
        ck(P, f'{TILES[g]} online: the table opens', P.wait(f'{g}-table', 30), P.words()[:14]); P.shot(g + '-online-table')
        if g == 'callbreak': b, c = cards(P, 5); ck(P, 'Call Break online: I bid and play five cards', b == 1 and c == 5, (b, c))
        elif g == 'police': ck(P, 'Chor Police online: a whole game to the result', police(P))
        else: n = shots(P, 2); ck(P, 'Pool online: two shots of mine', n == 2, n)
        P.shot(g + '-online-end'); mine = [h for h in heard if f'"moved":"{g}"' in h]; ck(P, f'{TILES[g]} online: Ben plays, and his moves count', mine and all('"ok":true' in h for h in mine) if g != 'police' else True, (len(mine), mine[-2:])); P.crashes()
    ben.kill(); P.say('from the server:', [l[:150] for l in server('GAME ')][-6:])
def g_stream(P):
    """A YouTube song that is not saved yet plays from our server while its download is still on the way."""
    ctl('prep=150'); P.tile('Media Player'); time.sleep(5); b = P.wait('Search Watches', 40); press(P, b); time.sleep(2); P.sh('input text river'); ok = P.wait('River Song', 30); P.sh('input keyevent 4'); time.sleep(1.5)
    if not ck(P, 'a YouTube song is found', ok, P.words()[:20]): return
    P.tap('River Song'); t = time.time(); time.sleep(2.5); P.shot('stream-picked'); b = P.find('OK'); b and press(P, b)
    r = until(lambda: playing(P), bool, 45); P.say(f'plays after {time.time()-t:.0f} s', P.words()[:20]); P.shot('stream-playing'); asked = server('STREAMLINK'); ck(P, 'the app asks our server for a stream', asked, asked[-2:]); ck(P, 'the song plays before its download is ready', r and not server('YOUTUBE ready'), server('YOUTUBE')[-2:]); probe(P, 'stream')
    ck(P, 'the download is ready later', until(lambda: server('YOUTUBE ready'), bool, 200)); time.sleep(15); P.shot('stream-saved'); ck(P, 'and the song plays on', playing(P)); files = P.sh('find /sdcard /data/data/' + PKG + '/files -name "*.mp4" -size +20k 2>/dev/null').split(); ck(P, 'the song is on the phone', files, files)
    ctl('prep=5&nostream=1'); P.sh('input keyevent 3'); relaunch(P); ck(P, 'afterwards the app opens as always', front(P))
def g_widgets(P):
    b = P.find('Search'); press(P, b) if b else P.tap('Search'); time.sleep(2); P.sh('input text widget'); time.sleep(3); P.shot('w-search'); P.tap('Home screen widgets', 20); time.sleep(4)
    if P.find('Search people'): P.tap('Home screen widgets', 5); time.sleep(4)
    W, H = map(int, re.findall(r'(\d+)x(\d+)', P.sh('wm size'))[-1]); P.shot('w-settings'); placed = []
    for name in ('Notes', 'Health', 'Ludo', 'Music'):
        b = None
        for _ in range(9):
            b = P.find(f'Add the {name} widget to the home screen')
            if b and b[3] < H * .93: break
            P.sh(f'input swipe {W//2} {int(H*.75)} {W//2} {int(H*.5)} 400'); time.sleep(1.2)
        if not ck(P, f'Settings can add the {name} widget', b): continue
        P.sh(f'input tap {(b[0]+b[2])//2} {(b[1]+b[3])//2}'); time.sleep(4); P.shot('w-ask-' + name); a = P.find('Add to home screen') or P.find('Add automatically') or P.find('Add to Home')
        if ck(P, f'Android offers the {name} widget', a, P.words()[:12]): P.sh(f'input tap {(a[0]+a[2])//2} {(a[1]+a[3])//2}'); time.sleep(4); placed.append(name)
        if not front(P): P.launch(); time.sleep(3)
    have = sorted(set(re.findall(PKG + r'/com\.connect\.app\.assistant\.(Assistant\w+Widget)', (re.search(r'\nWidgets:(.*?)\n(?:Hosts|Grants):', P.sh('dumpsys appwidget').replace('\r', ''), re.S) or [0, ''])[1]))); ck(P, 'Android has all four on its home screen', len(have) == 4, have)
    def turn(way): a, b = (int(W*.1), int(W*.9)) if way < 0 else (int(W*.9), int(W*.1)); P.sh(f'input swipe {a} {int(H*.7)} {b} {int(H*.7)} 250'); time.sleep(2)
    P.sh('input keyevent 3'); time.sleep(5); seen = {}; turn(-1); turn(-1)
    for page in range(4):
        P.shot(f'w-home{page}'); w = P.words(); P.say('home screen', page, w[:50])
        for name in ('Notes', 'Health', 'Ludo'):
            if name not in seen and any(x == name or x.startswith(name + ' ·') for x in w): seen[name] = page
        if 'Music' not in seen and any('Play something in Connect' in x or x == 'Music' for x in w): seen['Music'] = page
        turn(1)
    def show(name): P.sh('input keyevent 3'); time.sleep(2); turn(-1); turn(-1); [turn(1) for _ in range(seen[name])]
    ck(P, 'all four are drawn on the home screen', len(seen) == 4, seen)
    ck(P, 'the widgets ask our server', server('WNOTES') and server('WHEALTH') and server('WLUDO'), [len(server(x)) for x in ('WNOTES', 'WHEALTH', 'WLUDO')])
    if 'Health' in seen:
        show('Health'); w = P.words(); ck(P, 'Health shows the water of today', any('500' in x and '2,500' in x for x in w), w[:30]); b = P.find('+250') or P.find('+250 ml') or next((b for i, t, b, e in P.nodes() if t.startswith('+')), None)
        if ck(P, 'Health has a water button', b, w[:30]): P.sh(f'input tap {(b[0]+b[2])//2} {(b[1]+b[3])//2}'); time.sleep(6); P.shot('w-water'); w = P.words(); ck(P, 'one tap adds a glass, on the widget and at the server', any('750' in x for x in w) and server('WWATER 750'), (w[:30], server('WWATER')))
    if 'Notes' in seen:
        show('Notes'); ck(P, 'Notes shows the newest note', any('Shopping list' in x for x in P.words()), P.words()[:30])
        b = next((b for i, t, b, e in P.nodes() if t.startswith('Notes ·')), None)
        if b: P.sh(f'input tap {(b[0]+b[2])//2} {(b[1]+b[3])//2}'); time.sleep(7); P.shot('w-notes-tapped'); ck(P, 'a tap on Notes opens Notes in Connect', front(P), P.words()[:14])
    if 'Music' in seen:
        ctl('prep=5'); relaunch(P); P.tile('Media Player'); time.sleep(5); b = P.wait('Search Watches', 40); press(P, b); time.sleep(2); P.sh('input text river'); P.wait('River Song', 30); P.sh('input keyevent 4'); time.sleep(1.5); P.tap('River Song'); time.sleep(3); b = P.find('OK'); b and press(P, b)
        ck(P, 'a song plays in Connect', until(lambda: playing(P), bool, 60)); until(lambda: server('YOUTUBE ready'), bool, 60); time.sleep(8); show('Music'); time.sleep(2); P.shot('w-music'); w = P.words(); ck(P, 'the Music widget shows that song', any('River Song' in x or 'A video' in x for x in w), w[:20]); ck(P, 'and it plays on behind the home screen', playing(P))
        for name, want in (('Pause', False), ('Play', True), ('Pause', False)):
            b = P.find(name)
            if not ck(P, f'the Music widget has a {name} button', b, P.words()[:20]): break
            P.sh(f'input tap {(b[0]+b[2])//2} {(b[1]+b[3])//2}'); ck(P, f'{name} on the widget works', until(lambda: playing(P) == want, bool, 20)); time.sleep(3); P.shot('w-music-' + name)
    P.crashes()
