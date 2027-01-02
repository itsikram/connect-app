"""One group of Carrom checks on a fresh emulator.   run.py solo|bot|online|rtl|still|light|small|duo|nearby|tour|update|calls|agent"""
import traceback
from lab import *
part = sys.argv[1]; os.makedirs('shots', exist_ok=True); bad = []
def ready(who, name):
    P = Phone(who, name[0])
    for _ in range(100):
        if P.sh('getprop sys.boot_completed').strip() == '1': break
        time.sleep(2)
    P.adb('root'); time.sleep(3); P.adb('wait-for-device'); P.say('booted', P.sh('wm size; wm density; whoami').replace('\n', ' '), mem())
    P.sh('settings put global hide_error_dialogs 1; settings put secure stylus_handwriting_enabled 0; svc power stayon true; logcat -G 8M; ' + '; '.join('pm disable-user --user 0 ' + a for a in 'com.google.android.googlequicksearchbox com.google.android.apps.messaging com.google.android.apps.photos com.google.android.youtube com.google.android.apps.maps com.google.android.calendar com.android.chrome com.google.android.apps.youtube.music com.google.android.dialer com.google.android.apps.wellbeing'.split()), t=90)
    P.net(); P.install(os.environ.get('FIRST')); ok = P.login(name)
    for _ in range(2):
        if ok: break
        # The emulator now and then has no network at first.
        P.say('sign-in failed, once more'); P.shot('sign-in-failed'); P.sh('svc wifi disable; svc data disable'); time.sleep(3); P.sh('svc wifi enable; svc data enable'); time.sleep(12); P.net(); P.stop(); time.sleep(2); ok = P.login(name)
    P.say('signed in' if ok else 'NOT SIGNED IN'); P.shot('home')
    if not ok: raise RuntimeError('not signed in')
    return P
def again(P):
    """Closes the app and opens it at the Carrom menu."""
    fresh(P); menu(P)
def fresh(P): P.stop(); time.sleep(1); P.launch(); P.wait('Menu', 120); time.sleep(3)
def menu(P): P.tile(); P.wait('carrom-mode-online', 40); time.sleep(1.5); P.shot('menu')
def local(P): P.tap('Pass &amp; play'); time.sleep(2); P.shot('new'); P.tap('carrom-start'); time.sleep(5); P.shot('table')
def run(*a, secs=600):
    r = subprocess.run([sys.executable, '-u', *a], capture_output=True, text=True, timeout=secs); print(r.stdout[-9000:], r.stderr[-1800:], flush=True)
    if r.returncode: bad.append(' '.join(a))
def solo(P, *a): local(P); run('solo.py', *a)
def g_solo(P): menu(P); solo(P, '1', '2')
def g_aim(P): menu(P); local(P); run('aim.py')
def g_bot(P): menu(P); run('bot.py', 'medium', 'points', '3'); run('bot.py', 'hard', 'classic', '2')
def g_online(P): menu(P); run('online.py', '1'); again(P); run('online.py', '2')
def g_rtl(P):
    P.sh(f'cmd locale set-app-locales {PKG} --locales ar'); again(P); P.say(P.sh(f'cmd locale get-app-locales {PKG}').strip()); P.tap('How to play'); time.sleep(2); P.shot('howto'); P.touch('input keyevent 4'); time.sleep(1.5)
    solo(P, '1'); again(P); run('bot.py', 'medium', 'classic', '2')
def g_still(P): P.sh('settings put global transition_animation_scale 0'); again(P); solo(P, 'still', '1', '2')
def g_light(P):
    db = f'/data/data/{PKG}/databases/RKStorage'; P.stop(); time.sleep(1); P.adb('pull', db, 'RK.db'); import sqlite3; c = sqlite3.connect('RK.db'); c.execute('insert or replace into catalystLocalStorage values(?,?)', ('@app_theme', 'light')); c.commit(); c.close()
    P.adb('push', 'RK.db', db); P.sh(f'chown $(stat -c %u:%g /data/data/{PKG}) {db}; restorecon {db}; rm -f {db}-journal {db}-wal {db}-shm'); again(P); P.tap('How to play'); time.sleep(2); P.shot('howto'); P.touch('input keyevent 4'); time.sleep(1.5)
    solo(P, '1', '2')
    # the strips behind the status bar: dark in every game, light again outside
    for g in ('Chess', 'Ludo'):
        fresh(P); P.tile(g); time.sleep(5); P.shot('strip-' + g.lower())
    P.touch('input keyevent 4'); time.sleep(3); P.shot('strip-outside'); print('RESULT strips', 'ALL RIGHT' if not P.bad else P.bad)
def keep(name):
    for f in os.listdir('shots'):
        if f.startswith('emu-'): os.replace('shots/' + f, f'shots/{name}-{f[4:]}')
def g_small(P):
    for size, dens in (('540x960', 240), ('640x1136', 320)):
        P.sh(f'wm size {size}; wm density {dens}'); time.sleep(3); P.say('screen', size, dens); again(P); solo(P, '1')
        keep(size + '-solo'); again(P); run('bot.py', 'hard', 'classic', '1'); keep(size + '-bot')
def g_duo(P): Q = ready('emu2', 'ben'); menu(P); menu(Q); run('duo.py', '10', secs=900)
def g_nearby(P): menu(P); run('nearby.py', 'host'); again(P); run('nearby.py', 'join')
from tour import g_tour, g_update, g_calls, g_agent
from parlor import g_games, g_gamesonline, g_stream, g_widgets
from rooms import g_rooms
from secret import g_secret
from private import g_private, g_private36, g_privatekeep
from doors import g_profile, g_oldprofile, g_fullstart, g_fullstart2, g_oldfullstart, g_oldfullstart2, g_full, g_oldfull, g_full2, g_oldfull2, g_share, g_doors, g_song, g_picture, g_oldpicture, g_picture2, g_oldpicture2
if part in ('solo', 'aim', 'bot', 'still', 'light', 'small', 'rtl'): os.environ['ONPHONE'] = '1'
if part.startswith('lan'):
    # two phones on one Wi-Fi, the internet cut
    r = subprocess.run([sys.executable, '-u', 'lan2.py', *'boot install login cut find pair chat audio keyboard video decline ring_off_screen walkie crashes'.split()]); print('RESULT lan', 'ALL RIGHT' if not r.returncode else 'NOT RIGHT'); sys.exit(r.returncode)
P = None
try: P = ready('emu', 'ana'); globals()['g_' + part](P)
except Exception:
    traceback.print_exc(); bad.append('the script stopped')
    if P: P.say(P.words()[:20]); P.shot('stopped')
if P:
    P.crashes(); bad += P.bad; open('log.txt', 'w').write(P.sh('logcat -d *:W', t=90))
print('RESULT', part, 'ALL RIGHT' if not bad else f'NOT RIGHT {bad}'); sys.exit(1 if bad else 0)
