"""Which threads of Connect work, over a few seconds.   cpu.py [seconds] [label]"""
from kit import *
s=6
def snap(pid):
    o=sh(f'cd /proc/{pid}/task; for t in *; do echo "$(cat $t/stat 2>/dev/null)"; done',t=40); d={}
    for l in o.splitlines():
        m=re.match(r'(\d+) \((.*)\) \S (.*)',l)
        if m: r=m.group(3).split(); d[m.group(1)]=(m.group(2),int(r[10])+int(r[11]))
    return d
def show(label=''):
    pid=sh(f'pidof {PKG}').strip(); a=snap(pid); t=time.time(); time.sleep(s); b=snap(pid); el=time.time()-t
    r=sorted(((v[1]-a.get(k,(0,0))[1])/el,v[0]) for k,v in b.items())[::-1]
    say(label,f'all threads {sum(x for x,_ in r):.0f}% of one core;',', '.join(f'{n} {c:.0f}%' for c,n in r[:9] if c>=0.5))
if __name__=='__main__': show(' '.join(sys.argv[2:]))
