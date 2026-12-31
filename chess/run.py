"""One group of checks on a fresh emulator.   run.py <group>"""
import io, os, sys, threading, traceback
from scen import *
import scen, ludoplay
import prep32 as p
part=sys.argv[1]; os.makedirs('shots',exist_ok=True); bad=[]
_ck=scen.ck
def ck(name,ok,extra=''):
    if not ok: bad.append(name)
    return _ck(name,ok,extra)
scen.ck=ck
def setup():
    p.boot(); say(sh('wm size').strip(),sh('wm density').strip())
    for a in 'com.google.android.googlequicksearchbox com.google.android.apps.messaging com.google.android.apps.photos com.google.android.youtube com.google.android.apps.maps com.google.android.calendar com.android.chrome com.google.android.apps.youtube.music com.google.android.dialer com.google.android.apps.wellbeing'.split(): sh(f'pm disable-user --user 0 {a}')
    sh('logcat -G 8M'); p.net(); p.app(); p.account()
    sh('settings put global transition_animation_scale 1; settings put global window_animation_scale 1; settings put global animator_duration_scale 1')
def start(): sh(f'am force-stop {PKG}'); safe(); back_in(); ck('the app opens',bool(wait('Menu',90))); time.sleep(4)
def player(*a,**env):
    log=open('p2.out','a'); x=subprocess.Popen(['node','p2.js',*a],env={**os.environ,**env},stdout=log,stderr=log); time.sleep(4); return x
def local():
    ck('Chess opens from the Menu',go('Chess')); shot('menu'); tid('chess-mode-local'); time.sleep(2); shot('new'); tid('chess-start'); time.sleep(6)
    if not geom(): G.update(left=32,top=360,c=82)
    shot('board')
def film(name,secs,what):
    """Records the screen while something happens and lays the pictures of it side by side."""
    t=threading.Thread(target=lambda:sh(f'screenrecord --time-limit {secs} --bit-rate 12000000 /sdcard/{name}.mp4',t=secs+20)); t.start(); time.sleep(1.5); what(); t.join(); time.sleep(1)
    adb('pull',f'/sdcard/{name}.mp4',f'shots/{name}.mp4',t=60)
def run(*a):
    r=subprocess.run([sys.executable,*a],capture_output=True,text=True,timeout=400); print(r.stdout[-3000:],r.stderr[-1500:],flush=True); return r.stdout
def g_turn():
    start(); local()
    out=run('permove.py','0','8','turn'); ck('all 8 moves arrive, board turning','8 of 8' in out); shot('after-turning')
    def two():
        for m,F in (('g1f3',False),('g8f6',True)):
            x,y=sq(m[:2],F); u,v=sq(m[2:],F); sh(f'input tap {x} {y}; sleep 0.4; input tap {u} {v}'); time.sleep(3)
    sh(f'dumpsys gfxinfo {PKG} reset >/dev/null'); film('turn',9,two); g=sh(f'dumpsys gfxinfo {PKG}',t=60); say('frames while turning:',' | '.join(x.strip() for x in g.split('\n') if re.search(r'Total frames|Janky frames:|(50|90|99)th percentile:',x))[:300])
    tid('chess-turn-switch'); time.sleep(1); tid('chess-tool-restart'); time.sleep(1); tid('chess-ask-yes'); time.sleep(4); shot('restarted'); geom()
    out=run('permove.py','0','8'); ck('all 8 moves arrive, board still','8 of 8' in out)
    out=run('lagm.py','e2e3,e7e6,f2f3,f7f6,g2g3,g7g6,h2h3,h7h6'); ck('the turn is shown after each move','NOT WITHIN' not in out and 'NEVER' not in out); shot('end')
def g_nearby():
    start(); x=None
    for game,tile in (('ludo','Ludo'),('chess','Chess')):
        sh('settings put system screen_off_timeout 1800000'); ck(tile+' opens',go(tile)); tid(game+'-mode-nearby'); time.sleep(3); shot(game+'-near'); 
        # The page never stops moving, so its buttons cannot be asked for: these are places on the picture.
        sh('input tap 516 766'); time.sleep(2.5); game=='ludo' and sh('input tap 140 1023'); time.sleep(1); shot(game+'-host'); sh('input tap 360 1450'); time.sleep(5); shot(game+'-room')
        adb('forward','tcp:53330','tcp:53330'); x=player('guest',game,MY_IP='127.0.0.4',PHONE_IP='127.0.0.1')
        s=until(game,lambda s:s['st']=='playing',60); ck(f'nearby {game}, the app is the host: a player joins',bool(s),(s or {}).get('on')); time.sleep(4); shot(game+'-play')
        if s and game=='ludo':
            r=ludoplay.turns(75,'ludo-later',seat=next((i for i,n in enumerate(s['on']) if n.startswith('Ana')),0)); ck('Ludo rolls reach both sides',r>=3,r)
        elif s:
            geom(); flip=next((n.split('/')[1] for n in s['on'] if n.startswith('Ana')),'w')=='b'; p2('auto?g=chess&on=1')
            for a,b in ((('e7','e5'),('d7','d6')) if flip else (('e2','e4'),('d2','d3'))):
                until('chess',lambda s:s['turn']==('b' if flip else 'w'),15); mv(a,b,flip); time.sleep(2)
            shot('chess-later')
        p2('drop'); time.sleep(8); shot(game+'-gone'); words(25); p2('quit'); time.sleep(1); x.kill(); adb('forward','--remove-all'); start()
def g_online():
    x=player('online'); start(); ck('Chess opens',go('Chess')); c1(); c2(); c2x(); c3(); time.sleep(2); drags(); time.sleep(1); drop(); time.sleep(2)
    start(); ck('Ludo opens',go('Ludo')); time.sleep(2); p2('auto?g=ludo&on=1'); say(p2('invite?g=ludo')); time.sleep(4); shot('ludo-invited'); ck('his Ludo invitation can be taken',on('Join game')); s=until('ludo',lambda s:s['st']=='playing',25); ck('the Ludo game starts',bool(s),(s or {}).get('on')); time.sleep(4); shot('ludo-joined')
    if s: r=ludoplay.turns(60,'ludo-later',seat=next((i for i,n in enumerate(s['on']) if n.startswith('Ana')),1)); ck('Ludo rolls',r>=3,r)
    x.kill()
def drags():
    """I play Black, so the board is turned round: tap, then drag, each a moment after Ben's move."""
    p2('script?m=e2e4,g1f3,f1c4,b1c3,d2d3'); p2('auto?g=chess&on=1')
    if not geom(): say('the board is still moving, old place kept',G)
    for k,(a,b,d) in enumerate((('e7','e5',False),('b8','c6',True),('g8','f6',True),('d7','d6',True))):
        ck(f'Ben moves ({k+1})',bool(until('chess',lambda s:N(s)==2*k+1,15))); time.sleep(2); mv(a,b,flip=True,drag=d); shot(f'drag{k}')
def drop():
    p2('drop'); time.sleep(6); shot('c4b'); p2('back'); time.sleep(5); s=p2('state?g=chess'); ck('Ben is back in the game',bool(s) and s['st']=='playing',(s or {}).get('on')); shot('c4c')
def g_offline():
    start(); sh('svc wifi disable; svc data disable; cmd connectivity airplane-mode enable'); time.sleep(5); say('internet:',sh('ping -c 1 -W 2 10.0.2.2 | tail -2').strip()[:120])
    for tile in ('Chess','Ludo'):
        ck(tile+' opens without internet',go(tile)); time.sleep(3); shot(tile.lower()+'-off'); w=words(30); ck(tile+' shows its menu',any('Nearby' in t for t in w)); tid(tile.lower()+'-mode-nearby',10); time.sleep(3); shot(tile.lower()+'-off-nearby'); words(20); sh('input keyevent 4'); time.sleep(2); tid(tile.lower()+'-mode-computer',10); time.sleep(3); shot(tile.lower()+'-off-computer'); words(20); sh('input keyevent 4'); time.sleep(2); ck('the app still runs',front())
    sh('cmd connectivity airplane-mode disable; svc wifi enable; svc data enable'); time.sleep(12); shot('back-online'); start(); local(); ck('a game starts once the internet is back',len(G)==3 and any(r=='chess-tool-undo' for r,_,_ in nodes()))
def g_sounds():
    n={}
    def held(what):
        a=sh('dumpsys media.audio_flinger',t=40); k=sum(int(x) for x in re.findall(r'(\d+) Tracks of which',a)); n[what]=k; say(what,k,'sound channels')
    start(); held('before'); ck('Chess opens',go('Chess')); time.sleep(3); held('chess menu'); tid('chess-mode-computer'); time.sleep(2); tid('chess-start'); time.sleep(8); held('chess game')
    if geom():
        for a,b in (('e2','e4'),('d2','d4'),('g1','f3')): play(a,b); time.sleep(5)
    shot('computer'); held('after 3 moves'); tid('chess-back'); time.sleep(4); sh('input keyevent 4'); time.sleep(8); held('left chess'); ck('Ludo opens',go('Ludo')); time.sleep(4); held('ludo menu'); sh('input keyevent 4'); time.sleep(8); held('left ludo')
    ck('sounds are given back',n['left chess']<=n['before']+1 and n['left ludo']<=n['before']+1,n); say('sound errors:',sh('logcat -d | grep -c "no more tracks available"',t=40).strip())
def g_rtl():
    say(sh(f'cmd locale set-app-locales {PKG} --locales ar').strip()); start(); say(sh(f'cmd locale get-app-locales {PKG}').strip()); local()
    x,y=sq('e2'); u,v=sq('e4'); sh(f'input tap {x} {y}; sleep 0.8'); time.sleep(1); shot('chosen'); sh(f'input tap {u} {v}'); time.sleep(3); shot('moved')
    start(); ck('Ludo opens',go('Ludo')); tid('ludo-mode-computer'); time.sleep(3); shot('ludo-new'); on('Start Game'); time.sleep(9); shot('ludo-board'); sh('input tap 360 760'); time.sleep(3); shot('ludo-rolled')
try: setup(); globals()['g_'+part]()
except Exception: traceback.print_exc(); bad.append('the script stopped'); shot('stopped')
c=sh('logcat -d -b crash | grep -E "Process: com.connect|>>> com.connect" | tail -5; logcat -d | grep -E "ANR in com.connect" | tail -3',t=60).strip(); ck('no crash and no freeze',not c,c)
open('log.txt','w').write(sh('logcat -d *:W',t=90)); say('RESULT',part,'all fine' if not bad else f'NOT FINE: {bad}'); sys.exit(1 if bad else 0)
