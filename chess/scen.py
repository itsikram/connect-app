"""The two-player checks, one part per run (each about a minute).   scen.py <part> [...]"""
from kit import *
def nodes():
    x=sh('rm -f /sdcard/u.xml; uiautomator dump /sdcard/u.xml >/dev/null 2>&1; cat /sdcard/u.xml',t=40); out=[]
    for n in re.findall(r'<node [^>]*>',x):
        g=lambda k:(re.search(' '+k+r'="([^"]*)"',n) or [0,''])[1]
        out.append((g('resource-id').split('/')[-1],g('text') or g('content-desc'),list(map(int,re.findall(r'\d+',g('bounds'))))))
    return out
def tid(i,secs=20):
    """Taps the thing with this testID."""
    end=time.time()+secs
    while time.time()<end:
        N=nodes(); b=next((b for r,t,b in N if r==i or (i.endswith('*') and r.startswith(i[:-1]))),None)
        if b: sh(f'input tap {(b[0]+b[2])//2} {(b[1]+b[3])//2}'); return True
        time.sleep(1)
    say('NOT THERE',i,'|',[r for r,_,_ in N if r][:20],[t for _,t,_ in N if t][:14]); return False
def go(name,secs=70):
    """Gets to a Menu tile from wherever the app is, and opens it."""
    end=time.time()+secs; k=0
    while time.time()<end:
        k+=1
        if not front(): back_in(); time.sleep(3); continue
        N=nodes(); T={t:b for r,t,b in N if t}; R=[r for r,_,_ in N]
        b=T.get(name)
        if b and 'Watch &amp; play' in T or (b and 'Media Player' in T):
            if 150<b[1] and b[3]<1500: sh(f'input tap {(b[0]+b[2])//2} {(b[1]+b[3])//2}'); time.sleep(5); return True
        if 'Notes' in T or 'Watch &amp; play' in T or 'Messages' in T and 'Walkie-talkie' in T: sh('input swipe 360 1150 360 650 500'); time.sleep(1.5); continue
        m=next((bb for r,t,bb in N if t=='Menu' and bb[1]>1300),None)
        if m: sh(f'input tap {(m[0]+m[2])//2} {(m[1]+m[3])//2}'); time.sleep(3); continue
        if k%3==0: sh('input swipe 360 600 360 1100 400')
        else: sh('input keyevent 4')
        time.sleep(3)
    shot('lost'); say('did not get to',name,[t for _,t,_ in N if t][:14]); return False
def until(g,f,secs=20):
    end=time.time()+secs; s=None
    while time.time()<end:
        s=p2('state?g='+g)
        try:
            if f(s): return s
        except Exception: pass
        time.sleep(0.5)
    say('DID NOT HAPPEN; last state',s); return None
def ck(name,ok,extra=''): say('PASS' if ok else 'FAIL',name,extra); return ok
N=lambda s:len((s or {}).get('moves','').split())
def mv(a,b,flip=False,drag=False):
    k=N(p2('state?g=chess')); play(a,b,flip,drag); s=until('chess',lambda s:N(s)>k,8); return ck(f'my move {a}{b}'+(' by drag' if drag else ''),bool(s),(s or {}).get('moves',''))
def do(g,e,**p): return p2(f'do?g={g}&e={e}&p='+urllib.parse.quote(json.dumps(p)))
import urllib.parse
# ---------------- chess, the app invites
def c1():
    p2('auto?g=chess&on=1'); p2('script?m=d7d5,d5e4,b8c6')
    tid('chess-mode-online',25); time.sleep(3); shot('c1a'); on('Ben Test'); time.sleep(1.5); shot('c1b'); on('Invite Ben'); s=until('chess',lambda s:s['st']=='playing'); ck('invited Ben, game starts',bool(s),(s or {}).get('on')); time.sleep(3); geom()
    mv('e2','e4'); s=until('chess',lambda s:N(s)==2); ck('Ben answers',bool(s)); time.sleep(1.5); shot('c1c'); mv('d2','d3',drag=True); s=until('chess',lambda s:N(s)==4); time.sleep(1.5); shot('c1d')
def c2():
    """Undo, draw and pause between two people."""
    p2('auto?g=chess&on=0'); tid('chess-tool-undo'); s=until('chess',lambda s:s['back']); ck('my undo request reaches Ben',bool(s),(s or {}).get('back')); time.sleep(1); shot('c2a'); k=N(s); s=until('chess',lambda s:s['back']); ck('he can still answer it',bool(s),(s or {}).get('moves'))
    do('chess','draw'); time.sleep(2); shot('c2b'); ck('I can decline his draw',tid('chess-offer-no') and bool(until('chess',lambda s:not s['draw'] and s['st']=='playing')))
    tid('chess-pause'); s=until('chess',lambda s:s['paused']); ck('pause',bool(s)); time.sleep(1.5); shot('c2c'); do('chess','resume'); s=until('chess',lambda s:not s['paused']); ck('Ben resumes',bool(s)); time.sleep(1.5); shot('c2d')
def c2x():
    s=p2('state?g=chess'); k=N(s); r=do('chess','answer',what='takeback',yes=True); s=until('chess',lambda s:not s['back']); ck('Ben agrees, my move is taken back',bool(s) and N(s)<k,(r,(s or {}).get('moves'))); time.sleep(2); shot('c2e')
def c3():
    """Ben gives up, rematch with colours changed, then he drops out and comes back."""
    do('chess','resign'); s=until('chess',lambda s:s['st']=='ended'); ck('Ben gives up',bool(s),(s or {}).get('result')); time.sleep(4); shot('c3a'); N0=nodes(); say([t for _,t,_ in N0 if t][-16:])
    on('Rematch'); time.sleep(2); say('rematch state',(p2('state?g=chess') or {}).get('rematch')); do('chess','rematch'); s=until('chess',lambda s:s['st']=='playing' and s['round']==2); ck('rematch starts',bool(s),(s or {}).get('on')); time.sleep(4); shot('c3b')
def c4():
    p2('script?m=e2e4,g1f3'); p2('auto?g=chess&on=1'); s=until('chess',lambda s:N(s)>=1); ck('Ben (now white) moves first',bool(s),(s or {}).get('moves')); time.sleep(1.5); mv('e7','e5',flip=True); until('chess',lambda s:N(s)==3); mv('b8','c6',flip=True,drag=True); time.sleep(2); shot('c4a')
    p2('drop'); time.sleep(6); shot('c4b'); p2('back'); time.sleep(5); shot('c4c'); say('after',p2('state?g=chess'))
def c5():
    """Ben invites from his side while I am on the home page."""
    sh('input keyevent 4'); time.sleep(2); shot('c5a'); say(p2('invite?g=chess&color=w')); time.sleep(4); shot('c5b'); words(30)
# ---------------- Ludo
def l1():
    p2('auto?g=ludo&on=1')
    if openTile('Ludo',fresh=False): shot('l1a'); words(30)
def roll(n=6):
    """Rolls and moves for me while Ben plays by himself."""
    for i in range(n):
        s=until('ludo',lambda s:s['cur']==0 and s['phase']=='roll' and not s['paused'],25)
        if not s: return False
        sh('input tap 360 %d'%DICE); time.sleep(3.2); s=p2('state?g=ludo'); say('rolled',s and (s['dice'],s['phase'],s['steps']))
        if s and s['phase']=='move' and s['cur']==0:
            m=[b for r,t,b in nodes() if t=='Move this token']
            if m: b=m[0]; sh(f'input tap {(b[0]+b[2])//2} {(b[1]+b[3])//2}'); time.sleep(2)
            else: say('no movable token on the page')
    return True
DICE=800
if __name__=='__main__':
    for a in sys.argv[1:]: globals()[a]()
