"""The signed app itself: every tab and Menu page, updating over the live version, calls that ring by push, and the assistant."""
from lab import *
SKIP = re.compile(r'log ?out|sign ?out|switch|delete|install|update|^menu$|^home$|^connects$|^videos$|^message$|back to top|search|voice input|hold a tile', re.I)
def pid(P): return P.sh(f'pidof {PKG}').strip()
def front(P): return PKG in P.sh('dumpsys activity activities | grep -m1 topResumedActivity')
def ck(P, what, ok, extra=''):
    P.say('PASS' if ok else 'FAIL', what, extra)
    if not ok: P.bad.append(what); P.shot('fail-' + re.sub(r'\W+', '-', what)[:40])
    return bool(ok)
def server(word): return [l.strip() for l in open(HERE + '/server.log', encoding='utf8') if word in l]
def relaunch(P): P.stop(); time.sleep(1); P.launch(); b = P.wait('Menu', 120); time.sleep(3); return b
def buttons(P):
    """Everything in the list on this page that can be pressed and has a name of its own or inside it."""
    x = P.sh('rm -f /sdcard/lab.xml; timeout 20 uiautomator dump /sdcard/lab.xml >/dev/null 2>&1; cat /sdcard/lab.xml'); out = []; H = int(re.findall(r'\d+x(\d+)', P.sh('wm size'))[-1])
    for n in re.findall(r'<node [^>]*>', x):
        g = lambda k: (re.search(' ' + k + r'="([^"]*)"', n) or [0, ''])[1]; b = list(map(int, re.findall(r'\d+', g('bounds')))); t = g('text') or g('content-desc')
        if g('clickable') == 'true': out.append([t, b])
        elif t and out and not out[-1][0] and b[0] >= out[-1][1][0] and b[1] >= out[-1][1][1] and b[2] <= out[-1][1][2] and b[3] <= out[-1][1][3]: out[-1][0] = t
    return [(t.split(',')[0].split('\n')[0].strip(), b) for t, b in out if t and H * 0.1 < b[1] and b[3] < H * 0.87 and b[3] - b[1] > 40]
def menu(P, step):
    W, H = map(int, re.findall(r'(\d+)x(\d+)', P.sh('wm size'))[-1]); relaunch(P); P.tap('Menu'); time.sleep(2.5)
    for _ in range(step): P.sh(f'input swipe {W//2} {round(H*0.7)} {W//2} {round(H*0.42)} 500'); time.sleep(1)
def g_tour(P):
    p0 = pid(P)
    for tab in ('Connects', 'Videos', 'Message', 'Home'):
        P.tap(tab); time.sleep(4); P.shot('tab-' + tab); P.say(tab, P.words()[:14]); ck(P, f'the {tab} tab opens', front(P) and pid(P) == p0)
    # A chat: the message must reach the server and stay on the screen.
    P.tap('Message'); time.sleep(3); P.tap('Ben Test'); time.sleep(5); P.shot('chat'); P.say('chat', P.words()[-14:])
    N = P.nodes(); b = next((b for i, t, b, e in N if re.search(r'type a message|message\.\.\.|^message$|write', t, re.I) and b[1] > 900), None)
    if ck(P, 'the chat has a message box', b):
        P.sh(f'input tap {(b[0]+b[2])//2} {(b[1]+b[3])//2}'); time.sleep(2); P.sh('input text Hello%sfrom%sthe%stest'); time.sleep(1.5); P.shot('typed'); W = int(re.findall(r'(\d+)x\d+', P.sh('wm size'))[-1]); b = next((b for i, t, b, e in P.nodes() if t == 'Hello from the test'), None)
        if ck(P, 'the text is in the box', b): P.sh(f'input tap {W-66} {(b[1]+b[3])//2}'); time.sleep(4); P.shot('sent'); ck(P, 'the message reaches the server', any('Hello from the test' in l for l in server('')), server('Hello')[-1:])
    seen, step, empty = {}, 0, 0
    menu(P, 0); P.shot('menu-top')
    while step < 10 and time.time() - T0 < 1500:
        todo = [(t, b) for t, b in buttons(P) if t not in seen and not SKIP.search(t)]; W0 = {t for t, _ in buttons(P)} if todo else set()
        if not todo:
            W, H = map(int, re.findall(r'(\d+)x(\d+)', P.sh('wm size'))[-1]); P.sh(f'input swipe {W//2} {round(H*0.7)} {W//2} {round(H*0.42)} 500'); step += 1; empty += 1; time.sleep(1.2)
            if empty > 3: break
            continue
        empty = 0; t, b = todo[0]; seen[t] = 0; was = pid(P); P.sh(f'input tap {(b[0]+b[2])//2} {(b[1]+b[3])//2}'); time.sleep(4.5); P.shot(f'page-{len(seen):02}-' + re.sub(r'\W+', '-', t)[:30]); w = P.words()[:9]; here = front(P)
        if P.find('Error loading page'): ck(P, f'{t} loads', False, w)
        P.say(f'page {len(seen)}', t, '|', w); ck(P, f'{t} opens and Connect keeps running', pid(P) == was and was, '' if here else '(another app is in front)')
        for _ in range(4):
            if front(P) and len(W0 & {x for x, _ in buttons(P)}) > len(W0) * 0.6: break
            P.sh('input keyevent 4'); time.sleep(1.5)
        else: menu(P, step)
    ck(P, 'the Menu has its pages', len(seen) >= 20, len(seen)); P.say('opened:', list(seen))
def g_update(P):
    """Signed in on the live version, then this one over it, as every phone does."""
    old = P.version(); ck(P, 'first the live version', '2.4.39' in old, old); P.sh('input keyevent 3'); time.sleep(2); P.install('app.apk'); new = P.version(); ck(P, 'updated to this version', os.environ.get('NEW', '2.4.40') in new, new)
    ck(P, 'it opens, still signed in', relaunch(P)); P.shot('after-update'); ck(P, 'no sign-in screen', not P.find('Email address')); P.tap('Message'); time.sleep(3); P.shot('after-update-messages'); ck(P, 'the messages are there', P.find('Ben Test'))
    P.sh('input keyevent 4'); relaunch(P); ck(P, 'the new game is in the Menu', P.tile('Carrom')); time.sleep(4); P.shot('after-update-carrom')
N0 = [0]
def push(P, **d):
    """The same broadcast Google's service sends for a push. The short exemption is what a high-priority push gets."""
    N0[0] += 1; q = lambda v: "'" + str(v).replace("'", '') + "'"
    P.sh(f'cmd deviceidle tempwhitelist -d 60000 {PKG}; am broadcast -a com.google.android.c2dm.intent.RECEIVE -n {PKG}/com.google.firebase.iid.FirebaseInstanceIdReceiver --es google.message_id test-{N0[0]}-{int(time.time())} --es from 1 --es google.delivered_priority high --es google.original_priority high ' + ' '.join(f'--es {k} {q(v)}' for k, v in d.items()))
def call(P, ch): push(P, type='incoming_call', callerId='b' * 24, callerName='Ben Test', isAudio='true', channelName=ch, title='Incoming audio call', body='Ben Test is calling you')
def missed(P, ch, **more):
    ctl(f'over={ch}' + ('&why=answered_elsewhere' if more else '')); push(P, type='missed_call', callerId='b' * 24, senderId='b' * 24, isVideo='false', channelName=ch, title='Missed audio call', body='Ben Test tried to reach you', **more)
def ringing(P):
    """(Android's ring with its notification, sound): with the call screen in front the app itself makes the sound."""
    s = 'IncomingCallRingService' in P.sh(f'dumpsys activity services {PKG} | grep ServiceRecord'); a = P.sh('dumpsys audio | grep -E "state:started" | grep -iE "RINGTONE"').strip(); return s, bool(a)
loud = lambda v: v[1]
def notes(P): return [x.strip()[:90] for x in P.sh(f'dumpsys notification --noredact | grep -E "android.title=|android.text="').splitlines()]
def gone(P): return sum('Missed' in x for x in notes(P))
def until(f, want, secs=10):
    end = time.time() + secs
    while time.time() < end:
        v = f()
        if want(v): return v
        time.sleep(0.4)
    return f()
def g_calls(P):
    for state, k in (('in the background', 'one'), ('closed, screen off', 'two'), ('only a notification allowed', 'three')):
        P.sh('input keyevent 224; wm dismiss-keyguard; input keyevent 3'); time.sleep(3); alone = k == 'three'
        if alone: P.sh(f'appops set {PKG} SYSTEM_ALERT_WINDOW deny')
        if k == 'two': P.sh(f'am kill {PKG}; input keyevent 223'); time.sleep(4); P.say('process', pid(P) or 'gone', P.sh('dumpsys power | grep -m1 mWakefulness=').strip())
        def decline(ch, where):
            look = lambda: next((b for i, t, b, e in P.nodes() if 'decline' in t.lower() and len(t) < 20), None); b = look()
            if not b and 'notification' in where:
                # Folded below another one: open it, as a person would.
                N = P.nodes(); k0 = next((n for n, x in enumerate(N) if 'Incoming audio call' in x[1]), None); f = k0 is not None and next((x[2] for x in N[k0:] if x[1] == 'Expand'), None)
                if f: P.say('unfolding the call'); P.sh(f'input tap {(f[0]+f[2])//2} {(f[1]+f[3])//2}'); time.sleep(2); P.shot(ch + '-unfolded'); b = look()
            if not ck(P, f'{state}: {where} has Decline', b, P.words()[:24]): return
            P.sh(f'input tap {(b[0]+b[2])//2} {(b[1]+b[3])//2}'); r = until(lambda: ringing(P), lambda v: not any(v)); ck(P, f'{state}: Decline {where} stops it', not any(r), r); l = until(lambda: [x for x in server(ch) if 'reject' in x], bool); ck(P, f'{state}: and the server is told ({where})', bool(l), re.sub(r'"pushToken":"[^"]+"', '"pushToken":"(there)"', str(l[-1:])))
        call(P, k + '-a'); r = until(lambda: ringing(P), loud, 15); P.shot(k + '-ringing'); ck(P, f'{state}: a call rings', loud(r), r)
        missed(P, 'an-older-call'); time.sleep(4); r = ringing(P); ck(P, f'{state}: an old push does not stop it', loud(r), r)
        m = gone(P); t = time.time(); missed(P, k + '-a', callHandled='answered'); r = until(lambda: ringing(P), lambda v: not any(v)); ck(P, f'{state}: answered on another phone, this one goes quiet', not any(r), f'{r} {time.time()-t:.1f} s'); time.sleep(2); n = notes(P); ck(P, f'{state}: and says nothing about it', gone(P) <= m, n[:6]); P.shot(k + '-quiet')
        time.sleep(8); ck(P, f'{state}: no call screen is left over', not P.find('Incoming voice call')); P.sh('input keyevent 224; wm dismiss-keyguard; input keyevent 3'); time.sleep(3)
        call(P, k + '-b'); r = until(lambda: ringing(P), loud, 15); ck(P, f'{state}: the next call rings', loud(r), r); time.sleep(3); seen = front(P); m = gone(P); missed(P, k + '-b'); r = until(lambda: ringing(P), lambda v: not any(v)); time.sleep(2); n = notes(P); ck(P, f'{state}: hung up, it stops', not any(r), r); ck(P, f'{state}: a missed call is shown' if not seen else f'{state}: no extra notification for a call seen on the screen', (gone(P) > m) != seen, n[:6]); P.shot(k + '-missed'); P.sh('service call notification 1; input keyevent 3'); time.sleep(3)
        if not alone:
            call(P, k + '-c'); s = P.wait('Incoming voice call', 60); time.sleep(4); P.shot(k + '-screen'); ck(P, f'{state}: the call screen opens by itself', s); decline(k + '-c', 'on the call screen'); time.sleep(3)
            P.sh('input keyevent 3'); time.sleep(3); call(P, k + '-d'); P.wait('Incoming voice call', 60); time.sleep(4); P.sh('input keyevent 3'); time.sleep(3); r = until(lambda: ringing(P), all, 12); ck(P, f'{state}: left with Home, it keeps ringing with a notification', all(r), r); P.say(notes(P)[:6]); P.shot(k + '-left')
            missed(P, 'an-older-call'); time.sleep(2); r = ringing(P); ck(P, f'{state}: and is not stopped by an old push', all(r), r)
        else: call(P, k + '-d'); until(lambda: ringing(P), all, 15); ck(P, f'{state}: the screen in use is not taken over', not front(P))
        P.sh('cmd statusbar expand-notifications'); time.sleep(3); P.shot(k + '-notification'); decline(k + '-d', 'in the notification'); P.sh('cmd statusbar collapse'); time.sleep(3)
    b = server('"reason":"busy"'); ck(P, 'no call was refused as busy', not b, re.sub(r'"pushToken":"[^"]+"', '', str(b[:2])))
    P.sh(f'input keyevent 224; wm dismiss-keyguard; appops set {PKG} SYSTEM_ALERT_WINDOW allow'); relaunch(P); ck(P, 'afterwards the app opens as always', P.find('Menu') and not P.find('Incoming voice call')); P.shot('after-calls')
def g_agent(P):
    P.tap('Menu'); time.sleep(2); W, H = map(int, re.findall(r'(\d+)x(\d+)', P.sh('wm size'))[-1]); P.tap('Ask AI'); time.sleep(5); P.shot('agent'); P.say(P.words()[:30])
    def say(text):
        n = len(server('ASKED')); N = P.nodes(); b = next((b for i, t, b, e in N if t.startswith('Ask anything') or (i and 'input' in i)), None)
        if not ck(P, 'the assistant has a field', b, [t for _, t, _, _ in N if t][-14:]): return
        P.sh(f'input tap {(b[0]+b[2])//2} {(b[1]+b[3])//2}'); time.sleep(2); P.sh('input text ' + text.replace(' ', '%s')); time.sleep(1.5); s = next((b for i, t, b, e in P.nodes() if t == 'Send'), None)
        if ck(P, 'and a Send button', s): P.sh(f'input tap {(s[0]+s[2])//2} {(s[1]+s[3])//2}'); time.sleep(6); P.shot('agent-' + str(n)); a = server('ASKED'); P.say(a[n:]); ck(P, f'"{text}" is answered', len(a) > n and P.find('Answer number'))
    say('How are you today'); say('And tomorrow'); say('New topic. Tell me about carrom'); P.say(P.words()[:40]); ck(P, 'the new topic is marked', P.find('New topic'))
    # The microphone: asked for, shown as listening, and given back.
    uid = (re.search(r'(?:userId|appId)=(\d+)', P.sh(f'dumpsys package {PKG} | grep -m1 -E "userId=|appId="')) or [0, '?'])[1]; rec = lambda: P.sh(f'dumpsys audio | grep -E "rec (start|stop|update)" | grep "uid:{uid}" | tail -4').strip()
    b = next((b for i, t, b, e in P.nodes() if t in ('Voice input', 'Tap to talk')), None)
    if b: P.sh(f'input tap {(b[0]+b[2])//2} {(b[1]+b[3])//2}'); time.sleep(6); P.shot('agent-mic'); P.say('microphone', rec().splitlines()[-2:]); P.say(P.words()[:24]); P.sh('input keyevent 4'); time.sleep(2); P.sh('input keyevent 4'); time.sleep(4); r = rec(); P.say('after closing', r.splitlines()[-2:]); ck(P, 'the microphone is given back', not r or 'rec stop' in r.splitlines()[-1])
    else: P.say('no voice button found', P.words()[-14:])
