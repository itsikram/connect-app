"""Plays Ana's (red) turns in a two-player Ludo game on the emulator; Ben plays from the PC.   ludoplay.py <seconds> <picture name>"""
from scen import *
src=open('constants.ts',encoding='utf8').read(); P=[tuple(map(int,x)) for x in re.findall(r'\{ x: (\d+), y: (\d+) \}',src[src.index('  0: ['):src.index('  1: [')])]
ALL=[[tuple(map(int,x)) for x in re.findall(r'\{ x: (\d+), y: (\d+) \}',b)] for b in re.split(r'\n  \d: \[',src[src.index('PATHS'):src.index('YARD_ORIGINS')])[1:]]
YHOME=[(514,912),(596,912),(514,994),(596,994)]
HOME=[(128,528),(210,528),(128,612),(210,612)]
def spot(i,st): return HOME[i] if st==0 else (int(42+(P[st-1][0]+.5)*42.67),int(442+(P[st-1][1]+.5)*42.67))
def real(x,y):
    """The middle of the token that can move and is nearest to where it should be (the board does not start at the same height in every kind of game)."""
    c=[((b[0]+b[2])//2,(b[1]+b[3])//2) for t,b in tokens()]
    return min(c,key=lambda q:abs(q[0]-x)+abs(q[1]-y)) if c else (x,y)
def tokens(): return [(t,b) for r,t,b in nodes() if t=='Move this token']
def turns(secs,name,seat=0):
    global P,HOME
    if seat==1: P=ALL[3]; HOME=YHOME
    end=time.time()+secs; rolls=moves=0; last=None; waited=[]
    while time.time()<end:
        s=p2('state?g=ludo')
        if not s or s.get('st')!='playing' or s['paused'] or s['cur']!=seat: time.sleep(0.25); continue
        if s['phase']=='roll':
            t=time.time(); sh('input tap 360 760'); k=time.time()
            while time.time()-k<4 and (p2('state?g=ludo') or {}).get('phase')=='roll' and (p2('state?g=ludo') or {}).get('cur')==seat: time.sleep(0.1)
            z=p2('state?g=ludo'); 
            if z['phase']!='roll' or z['cur']!=seat: rolls+=1
            else: waited.append('dice not ready')
        elif s['phase']=='move':
            st=[int(x) for x in s['steps'][seat].split('.')]; can=[i for i,v in enumerate(st) if (v>0 or s['dice']==6) and v+s['dice']<=59 and v<59]
            if not can: time.sleep(0.3); continue
            i=max(can,key=lambda i:st[i]); x,y=real(*spot(i,st[i])); sh(f'input tap {x} {y}'); time.sleep(0.9); z=p2('state?g=ludo'); moves+=z['steps'][seat]!=s['steps'][seat]
        else: time.sleep(0.2)
    s=p2('state?g=ludo'); say(f'{rolls} rolls and {moves} moves by hand in {secs}s;',s['steps'],s['on'],'cur',s['cur'],s['phase'],'| taps before the dice was ready:',len(waited)); shot(name); return rolls
if __name__=='__main__': turns(float(sys.argv[1]),sys.argv[2])
