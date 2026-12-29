"""Processor time Connect uses per move in Pass & play (board not turning), beyond its idle work.   permove.py <first> <count> [turn]   turn = the board turns to each player"""
import cpu; from scen import *
geom()
a,n=int(sys.argv[1]),int(sys.argv[2]); T=len(sys.argv)>3; M=[]
for w,b in (((2,3),(7,6)),((3,4),(6,5))):
    for f in 'abcdefgh': M+=[f'{f}{w[0]}{f}{w[1]}',f'{f}{b[0]}{f}{b[1]}']
sent=lambda:sum('chess:move' in l for l in open('server32.log',encoding='utf8'))
pid=sh(f'pidof {PKG}').strip()
def use(secs,what=None):
    A=cpu.snap(pid); t=time.time(); what and what(); time.sleep(max(0,secs-(time.time()-t))); B=cpu.snap(pid); el=time.time()-t; d={}
    for k,(nm,v) in B.items(): d[nm]=d.get(nm,0)+(v-A.get(k,(0,0))[1])*10
    return d,el
idle,ei=use(6); k=sent()
def moves():
    for m0 in M[a:a+n]:
        F=T and M.index(m0)%2==1; x,y=sq(m0[:2],F); u,v=sq(m0[2:],F); sh(f'input tap {x} {y}; sleep 0.4; input tap {u} {v}'); time.sleep(5)
d,el=use(0,moves); done=sent()-k
r=sorted(((v-idle.get(nm,0)*el/ei)/max(1,done),nm) for nm,v in d.items())[::-1]
say(f'{done} of {n} moves in {el:.0f}s; per move beyond idle:',', '.join(f'{nm} {x:.0f} ms' for x,nm in r[:7]),'| total',round(sum(x for x,_ in r)),'ms'); say('load',sh('cat /proc/loadavg').strip(),mem())
