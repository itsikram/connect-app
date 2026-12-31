"""Like lag.py for any moves in Pass & play with a still board: when is the turn passed on after each?   lagm.py <moves like e2e4,d7d5> [restart]"""
from scen import *
import io; from PIL import Image
av=sys.argv; sys.argv=[av[0]]; import cpu; sys.argv=av
geom()
sent=lambda:sum('chess:move' in l for l in open('server32.log',encoding='utf8'))
def turn():
    t=time.time(); im=Image.open(io.BytesIO(adb('exec-out','screencap','-p',raw=True,t=20))).convert('RGB'); lit=lambda y:sum(im.getpixel((500,y))); return ('w' if lit(int(G['top']+8*G['c']+74))>lit(int(G['top']-100)) else 'b'),t,im
pid=sh(f'pidof {PKG}').strip(); say('load',sh('cat /proc/loadavg').strip(),mem())
for i,m0 in enumerate(sys.argv[1].split(',')):
    o='b' if i%2==0 else 'w'; x,y=sq(m0[:2],False); u,v=sq(m0[2:],False); k=sent()
    sh(f'input tap {x} {y}; sleep 0.4; input tap {u} {v}'); t0=time.time()
    while sent()==k and time.time()-t0<5: time.sleep(0.02)
    ts=time.time()
    if sent()==k: say(m0,'NEVER SENT'); continue
    c=None; n=0
    while time.time()-ts<8:
        w,t1,im=turn(); n+=1
        if w==o: c=t1-ts; break
    time.sleep(max(0,1.5-(time.time()-ts)))
    say(m0,f'sent {ts-t0:.2f}s after the tap, turn on screen',f'{c:.2f}s later (picture {n})' if c is not None else 'NOT WITHIN 8 s')
