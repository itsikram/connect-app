"""Links to the website, on a fresh emulator with the unchanged signed app.   run.py first|open"""
import traceback
from lab import *
part = sys.argv[1]; os.makedirs('shots', exist_ok=True); bad = []
SITE = 'https://connect-bd.online'; CHROME = 'com.android.chrome'
def ck(P, what, ok, extra=''):
    P.say('PASS' if ok else 'FAIL', what, extra)
    if not ok: bad.append(what)
    return bool(ok)
def top(P):
    m = re.search(r'u\d+ (\S+)', P.sh('dumpsys activity activities | grep -m1 topResumedActivity')); return m[1] if m else '?'
def tap_link(P, link):
    """As a message or mail app opens it: no app named, Android decides."""
    return P.sh(f"am start -a android.intent.action.VIEW -c android.intent.category.BROWSABLE -d '{link}'").strip()
def icon(P): P.sh(f'am start -a android.intent.action.MAIN -c android.intent.category.LAUNCHER -n {PKG}/.MainActivity')  # as the home screen does it
def green(P, name):
    """The linked story is a green page from top to bottom, the one before it is red."""
    im = P.picture(name); px = [im.getpixel((x, y)) for x in (90, 360, 630) for y in (500, 900, 1250)]; return sum(g > r + 12 and g > b for r, g, b in px) >= 7
def server(word): return [l.strip() for l in open(HERE + '/server.log', encoding='utf8') if word in l]
def name(link): return re.sub(r'\W+', '-', link.split('online')[-1]).strip('-') or 'home'
def boot():
    P = Phone('emu', 'a')
    for _ in range(100):
        if P.sh('getprop sys.boot_completed').strip() == '1': break
        time.sleep(2)
    P.adb('root'); time.sleep(3); P.adb('wait-for-device'); P.say('booted', P.sh('getprop ro.build.version.release; wm size').replace('\n', ' '), mem())
    P.sh('settings put global hide_error_dialogs 1; settings put secure stylus_handwriting_enabled 0; svc power stayon true; logcat -G 8M; ' + '; '.join('pm disable-user --user 0 com.google.android.' + a for a in 'googlequicksearchbox apps.messaging apps.photos youtube apps.maps calendar apps.youtube.music dialer apps.wellbeing'.split()), t=90)
    P.sh(f'echo "chrome --disable-fre --no-default-browser-check --no-first-run" > /data/local/tmp/chrome-command-line; chmod 644 /data/local/tmp/chrome-command-line; am set-debug-app --persistent {CHROME}')
    return P
def verify(P):
    """Android itself asks the live website whether this app may have its links."""
    P.install(); end = time.time() + 200; asked = 0; o = ''
    while time.time() < end:
        o = P.sh(f'pm get-app-links {PKG}')
        if len(re.findall(r'connect-bd\.online: verified', o)) == 2: break
        if time.time() - T0 > asked + 45: asked = time.time() - T0; P.sh(f'pm verify-app-links --re-verify {PKG}')
        time.sleep(5)
    P.say(re.sub(r'\s+', ' ', o)[:420])
    ok = ck(P, 'Android verified connect-bd.online and www against the live website', len(re.findall(r'connect-bd\.online: verified', o)) == 2)
    if not ok: P.sh(f'pm set-app-links --package {PKG} 2 connect-bd.online www.connect-bd.online')
    r = P.sh(f"cmd package resolve-activity --brief -a android.intent.action.VIEW -c android.intent.category.BROWSABLE -c android.intent.category.DEFAULT -d '{SITE}/post/q30'"); ck(P, 'a link belongs to the app, nobody is asked', 'AppLinkActivity' in r, r.strip().splitlines()[-1:])
def sign_in(P):
    P.tap('Email address'); P.touch('input text ana@example.com'); P.tap('Password'); P.touch('input text test-only-1'); P.touch('input keyevent 4'); time.sleep(1); P.tap('Log in'); time.sleep(5)
    if P.find('Not now'): P.tap('Not now')
def in_app(P, link, want, secs=45, hide=None):
    before = P.words(); r = tap_link(P, link); time.sleep(2.5); b = P.wait(want, secs) if want else True; time.sleep(1.5); t = top(P); P.shot(name(link)); w = P.words()
    return ck(P, f'{link} opens in the app', b and t.startswith(PKG) and not (hide and any(hide in x for x in w)), (t, w[:14]))
def in_browser(P, link):
    tap_link(P, link); time.sleep(5); a = top(P); time.sleep(9); b = top(P); P.shot('browser-' + name(link))
    return ck(P, f'{link} opens in the browser and stays there', a.startswith(CHROME) and b.startswith(CHROME), (a, b))
def g_first(P):
    tap_link(P, SITE + '/post/q30'); time.sleep(8); t = top(P); ck(P, 'without the app the link opens the browser', t.startswith(CHROME), t); P.sh('input keyevent 3; am force-stop ' + CHROME)
    verify(P); P.net()
    tap_link(P, SITE + '/post/q30'); b = P.wait('Email address', 200); P.shot('signed-out'); ck(P, 'signed out: the app opens on its sign-in page', b and top(P).startswith(PKG), top(P))
    sign_in(P); b = P.wait('joining tomorrow? #31', 90); time.sleep(2); P.shot('after-sign-in'); ck(P, 'after signing in the linked post is there', b and server('SINGLEPOST q30'), P.words()[:14])
    P.sh('input keyevent 4'); time.sleep(3); P.shot('after-back'); ck(P, 'back goes to Home, not out of the app', top(P).startswith(PKG) and not P.find('joining tomorrow? #31'), P.words()[:12])
    n = len(server('SINGLEPOST')); P.stop(); time.sleep(2); icon(P); P.wait('Menu', 120); time.sleep(6); P.shot('opened-normally'); ck(P, 'opened from its icon later: no old link', len(server('SINGLEPOST')) == n, P.words()[:10])
    # A link opens the closed app; Android ends the app; it is opened again from the recent apps.
    P.stop(); time.sleep(2); in_app(P, SITE + '/post/q24', 'joining tomorrow? #25', 120); P.sh('input keyevent 4'); time.sleep(2); P.sh('input keyevent 3'); time.sleep(4); P.sh(f'am kill {PKG}'); time.sleep(4); gone = not P.sh(f'pidof {PKG}').strip(); n = len(server('SINGLEPOST'))
    r = P.sh('dumpsys activity recents | grep -E "Recent #[0-9]+" | head -9'); P.say('app ended', gone, '| recents', re.sub(r'\s+', ' ', r)[:900]); ck(P, 'the recent apps list has Connect once', len(re.findall(r'I=' + re.escape(PKG), r)) == 1, r.count('I=' + PKG))
    P.sh('input keyevent 187'); time.sleep(4); P.shot('recents'); P.sh('input tap 360 760'); P.wait('Menu', 120); time.sleep(6); P.shot('from-recents'); ck(P, 'opened from the recent apps: no old link', top(P).startswith(PKG) and len(server('SINGLEPOST')) == n, (top(P), P.words()[:10]))
def story(P):
    tap_link(P, SITE + '/story/' + '62' * 12); seen = []
    for i in range(10): seen.append(green(P, f'story-{i}')); time.sleep(0.6)
    ck(P, 'a story link shows that story', any(seen), ''.join('X' if x else '.' for x in seen))
    tap_link(P, SITE + '/story/' + '62' * 12); time.sleep(3); tap_link(P, SITE + '/post/q24'); b = P.wait('joining tomorrow? #25', 40); time.sleep(1); P.shot('post-over-story'); ck(P, 'a link that comes during a story closes it', b, P.words()[:8])
def g_open(P):
    verify(P); P.net(); P.launch(); P.wait('Email address', 200); sign_in(P)
    if not P.wait('Menu', 90): raise RuntimeError('not signed in')
    P.shot('home')
    for link, want in ((SITE + '/post/q30', 'joining tomorrow? #31'), ('https://www.connect-bd.online/ben', 'Ben Test'), ('http://connect-bd.online/message/ben', 'Are you free tonight'), (SITE + '/ana', 'Ana Test'), (SITE + '/cleo/images', 'Cleo Test'),
                       (SITE + '/watch/' + '5' * 24, 'The linked video'), (SITE + '/settings/privacy', 'Privacy'), (SITE + '/habits', 'Habit'), (SITE + '/ludo-game', 'Ludo'), (SITE + '/walkie-talkie', 'Walkie'), (SITE + '/connects', 'Connects'), (SITE + '/search?input=river', 'No results for river'), (SITE + '/ben', 'Disconnect'), (SITE + '/search?input=dhaka', 'No results for dhaka'), (SITE + '/', 'on your mind')):
        try: in_app(P, link, want, hide=None if 'search' in link else 'No results for')
        except Exception as e: ck(P, link + ' opens in the app', False, e)
    story(P)
    for link in ('/post/q30', '/connects', '/message/ben', '/settings/privacy'): in_app(P, SITE + link, {'/post/q30': 'joining tomorrow? #31', '/connects': 'People you may know', '/message/ben': 'Are you free tonight', '/settings/privacy': 'Who can see your posts'}[link], hide='No results for')
    # A search link from every kind of page: another tab, a video, no header at all (chat, game).
    for link, want, word in (('/connects', 'People you may know', 'alpha'), ('/watch', None, 'bravo'), ('/message/ben', 'Are you free tonight', 'delta'), ('/ludo-game', 'Play Ludo', 'echo'), ('/post/q30', 'joining tomorrow? #31', 'golf')):
        in_app(P, SITE + link, want, hide='No results for'); in_app(P, SITE + '/search?input=' + word, 'No results for ' + word)
    for link in ('/privacy', '/download-app', '/reset-password/abc', '/nobody-has-this-name'): in_browser(P, SITE + link)
    in_browser(P, 'https://example.com/')
    # A link inside a chat of the app.
    in_app(P, SITE + '/message/ben', 'Are you free tonight'); n = len(server('SINGLEPOST q30')); b = P.find('https://connect-bd.online/post/q30') or P.find('connect-bd.online/post/q30')
    if ck(P, 'the chat shows the link Ben sent', b, P.words()[-14:]):
        P.sh(f'input tap {(b[0]+b[2])//2} {(b[1]+b[3])//2}'); w = P.wait('joining tomorrow? #31', 40); time.sleep(1); P.shot('from-chat'); ck(P, 'a link in a chat opens in the app too', w and top(P).startswith(PKG) and len(server('SINGLEPOST q30')) > n, top(P))
    # With the app closed.
    P.stop(); time.sleep(2); in_browser(P, SITE + '/download-app'); P.sh('am force-stop ' + CHROME)
    P.stop(); time.sleep(2); in_app(P, SITE + '/message/ben', 'Are you free tonight', 120)
    P.stop(); time.sleep(2); in_app(P, SITE + '/search?input=river', 'No results for river', 120)
    P.stop(); time.sleep(2); P.sh('input keyevent 3'); tap_link(P, SITE + '/story/' + '62' * 12); seen = []
    for i in range(45): seen.append(green(P, 'story-closed')); time.sleep(0.5)
    ck(P, 'app closed: a story link shows that story', any(seen), ''.join('X' if x else '.' for x in seen))
P = None
try: P = boot(); globals()['g_' + part](P)
except Exception:
    traceback.print_exc(); bad.append('the script stopped')
    if P: P.say(P.words()[:20]); P.shot('stopped')
if P:
    P.crashes(); bad += P.bad; open('log.txt', 'w').write(P.sh('logcat -d *:W', t=90))
print('RESULT', part, 'ALL RIGHT' if not bad else f'NOT RIGHT {bad}'); sys.exit(1 if bad else 0)
