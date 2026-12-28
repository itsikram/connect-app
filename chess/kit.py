"""Helpers for the chess/Ludo pass: tap a square or a label, ask player 2, count sounds."""
import json, urllib.request
from drv import *
def held(what):
    a=sh('dumpsys media.audio_flinger',t=40); n=sum(int(x) for x in re.findall(r'(\d+) Tracks of which',a)); say(f'{what}: {n} sound channels')
G={}
def geom():
    """Where the board is, read from the screen (White's side)."""
    x=sh('rm -f /sdcard/u.xml; uiautomator dump /sdcard/u.xml >/dev/null 2>&1; cat /sdcard/u.xml',t=40); B=[]
    for n in re.findall(r'<node [^>]*>',x):
        if 'chess-square-' in n: B.append(list(map(int,re.findall(r'\d+',re.search(r'bounds="([^"]*)"',n)[1]))))
    if len(B)==64:
        l,t=min(b[0] for b in B),min(b[1] for b in B); r=max(b[2] for b in B); G.update(left=l,top=t,c=(r-l)/8)
    say('board',len(B),'squares',G); return len(B)==64
def sq(name,flip=False,top=408,left=32,c=82):
    left,top,c=G.get('left',left),G.get('top',top),G.get('c',c)
    f='abcdefgh'.index(name[0]); r=8-int(name[1])
    if flip: f,r=7-f,7-r
    return int(left+c*f+c/2),int(top+c*r+c/2)
def play(a,b,flip=False,drag=False,top=408):
    x,y=sq(a,flip,top); u,v=sq(b,flip,top)
    sh(f'input swipe {x} {y} {u} {v} 420' if drag else f'input tap {x} {y}; sleep 0.5; input tap {u} {v}')
def on(label,items=None):
    it=items or ui(); b=next((b for t,b in it if t==label),None) or next((b for t,b in it if label.lower() in t.lower()),None)
    if not b: say('NOT ON SCREEN',label,'|',[t for t,_ in it][:25]); return False
    sh(f'input tap {(b[0]+b[2])//2} {(b[1]+b[3])//2}'); return True
def p2(path):
    try: return json.loads(urllib.request.urlopen('http://127.0.0.1:4467/'+path,timeout=12).read() or b'null')
    except Exception as e: return {'error':str(e)}
def words(n=45): t=[x for x,_ in ui()]; say(t[:n]); return t
def front(): return PKG in sh('dumpsys activity activities | grep topResumedActivity',t=40)
def openTile(name,fresh=True):
    """Opens a Menu tile, but only taps while Connect is really in front."""
    if fresh: sh(f'am force-stop {PKG}'); time.sleep(1)
    if fresh or not front(): back_in()
    if not fresh:
        b=next((bb for t,bb in ui() if t==name and bb[3]<1380 and bb[1]>150),None)
        if b: sh(f'input tap {(b[0]+b[2])//2} {(b[1]+b[3])//2}'); time.sleep(5); return True
    b=None; end=time.time()+75
    while time.time()<end and not b:
        if front(): b=next((bb for t,bb in ui() if t=='Menu' and bb[1]>1300),None)
        if not b: time.sleep(2)
    if not b: say('Connect did not open'); return False
    time.sleep(2); on('Menu'); time.sleep(3); b=None
    for i in range(7):
        b=next((bb for t,bb in ui() if t==name and bb[3]<1380 and bb[1]>150),None)
        if b or not front(): break
        sh('input swipe 360 1150 360 650 600'); time.sleep(2)
    say(name,'at',b)
    if b: sh(f'input tap {(b[0]+b[2])//2} {(b[1]+b[3])//2}'); time.sleep(6)
    return bool(b)
