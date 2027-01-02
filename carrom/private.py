"""Version 2.4.47: the Private Browser on the signed app. probe.js writes down what a site receives; and the other web pages of the app keep their own cookies."""
import atexit
from lab import *
from tour import ck, relaunch, pid
U = ['10.0.2.2:4470/']
def log():
    try: return [json.loads(l) for l in open(HERE + '/probe.log', encoding='utf8') if l.strip()]
    except FileNotFoundError: return []
def serve():
    x = lambda c: subprocess.run(c, shell=True, cwd=HERE, check=True, capture_output=True)
    x("printf 'subjectAltName=IP:10.0.2.2\\nextendedKeyUsage=serverAuth\\n' > tls/p.ext; openssl req -newkey rsa:2048 -nodes -keyout tls/p.key -out tls/p.csr -subj '/CN=10.0.2.2'; openssl x509 -req -in tls/p.csr -CA tls/ca.pem -CAkey tls/ca.key -CAcreateserial -days 30 -extfile tls/p.ext -out tls/p.pem")
    s = subprocess.Popen(['node', 'probe.js'], cwd=HERE); atexit.register(s.kill); time.sleep(2)
def why(P):
    """The browser's own words for a page that did not open."""
    P.say('curl:', P.sh('curl -sS -m 8 -o /dev/null -w "%{http_code}" https://10.0.2.2:4470/page 2>&1')[-300:]); P.say('log:', P.sh('logcat -d | grep -iE "x509|ssl|cert|net_error|ReactNativeJS|RNCWebView" | grep -v tile_manager | tail -25')); P.say('probe', len(log()))
def tunnel(P):
    """The same page under a real address with an ordinary certificate."""
    import urllib.request; urllib.request.urlretrieve('https://github.com/cloudflare/cloudflared/releases/latest/download/cloudflared-linux-amd64', HERE + '/cfd'); os.chmod(HERE + '/cfd', 0o755)
    out = open(HERE + '/tunnel.log', 'w'); s = subprocess.Popen([HERE + '/cfd', 'tunnel', '--no-autoupdate', '--url', 'http://127.0.0.1:4471'], stdout=out, stderr=out); atexit.register(s.kill)
    for _ in range(40):
        time.sleep(1); m = re.search(r'https://([a-z0-9-]+\.trycloudflare\.com)', open(HERE + '/tunnel.log').read())
        if m: break
    time.sleep(12); U[0] = m.group(1) + '/' if m else U[0]; P.say('now under', U[0])
def bar(P):
    """The address bar: between its two buttons, whatever address it shows."""
    a, b = P.wait('What is hidden', 30), P.find('New identity'); P.sh(f'input tap {(a[2]+b[0])//2} {(a[1]+a[3])//2}'); time.sleep(1.5)
def visit(P, path='page', wait=True):
    n = len(log()); bar(P); P.sh(f'input text {U[0]}{path}'); time.sleep(.5); P.sh('input keyevent 66')
    if not wait: return None
    for _ in range(60):
        time.sleep(1); l = log()
        if len(l) > n: time.sleep(1); return l[n]
    P.shot('no-report'); P.say('no report', P.words()[:20]); return None
def enter(P):
    ck(P, 'the Menu has Private Browser', P.tile('Private Browser')); ok = P.wait('New identity', 60); time.sleep(7); return ok
def cookies(P, where='Default'):
    """Rows in the cookie file of one WebView profile."""
    return P.sh(f'for f in $(ls -d /data/data/{PKG}/app_webview/"{where}"/Cookies 2>/dev/null); do sqlite3 "$f" "select host_key,name from cookies"; done').split()
def profiles(P): return P.sh(f'ls /data/data/{PKG}/app_webview').split('\n')
SAME = ('canvas', 'audio', 'cores', 'mem', 'h', 'dpr', 'gl')
def g_private(P):
    serve(); real = P.sh('getprop ro.product.model').strip(); P.say('the phone is', real, P.sh('dumpsys package com.google.android.webview | grep -m1 versionName').strip())
    # Another page of the app first: its cookies must survive everything below.
    P.tile('Facebook'); time.sleep(25); P.shot('facebook-before'); P.sh('input keyevent 3'); time.sleep(8); before = cookies(P); P.say('cookies of the other pages', before); ck(P, 'another web page of the app works and has cookies', before)
    relaunch(P); ck(P, 'it opens', enter(P)); P.shot('start'); P.say(P.words()[:12]); was = pid(P)
    a = visit(P); P.shot('probe'); 
    if not a: why(P); tunnel(P); a = visit(P); P.shot('probe2')
    ck(P, 'a typed address opens', a)
    if not a: return
    P.say('FIRST', json.dumps(a)); H = a['head']; whole = json.dumps(a)
    P.say('KNOWN: the app is named as', H.get('x-requested-with')); ck(P, 'the real phone is nowhere', real.lower() not in whole.lower() and 'sdk_gphone' not in whole)
    ck(P, 'the words of a common Chrome', re.fullmatch(r'Mozilla/5\.0 \(Linux; Android 10; K\) AppleWebKit/537\.36 \(KHTML, like Gecko\) Chrome/\d+\.0\.0\.0 Mobile Safari/537\.36', a['ua']) and H['user-agent'] == a['ua'], a['ua'])
    ck(P, 'no sign of a web view in the client hints', 'WebView' not in json.dumps(a['hints']) and 'WebView' not in H.get('sec-ch-ua', ''), a['hints']); ck(P, 'the model is one of ours', isinstance(a['hints'], dict) and a['hints'].get('model') and a['hints']['model'] != real, a['hints'])
    ck(P, 'the page script ran, also in a frame', a['plat'] == 'Linux armv81' and not a['sw'] and a['frame'] == f"{a['mem']}/{a['h']}" and re.match('ARM|Qualcomm', str(a['gl'])), [a['plat'], a['frame'], a['gl']]); ck(P, 'a clean start', a['cookie'] == 0 and a['ls'] == 0 and a['idb'] == 'new')
    b = visit(P); ck(P, 'the same identity is remembered and answers alike', b and b['cookie'] == 1 and b['ls'] == 1 and all(a[k] == b[k] for k in SAME), b and [b['cookie'], b['ls'], [k for k in SAME if a[k] != b[k]]])
    P.tap('New identity'); time.sleep(9); P.shot('new-identity'); c = visit(P); P.say('SECOND', json.dumps(c))
    ck(P, 'New identity: nothing left of the old one', c and c['cookie'] == 0 and c['ls'] == 0 and c['idb'] == 'new'); ck(P, 'New identity: another phone, drawing and sound', c and c['hints'].get('model') != a['hints'].get('model') and c['canvas'] != a['canvas'] and c['audio'] != a['audio'], c and [c['hints'].get('model'), a['hints'].get('model')])
    # The camera is allowed for Connect here, so a site would get it at once.
    visit(P, 'cam', wait=False); time.sleep(6); N = P.words(); P.shot('camera-question'); ck(P, 'a site must ask for the camera', any('use your camera' in w for w in N), N[:12]); n = len(log())
    b0 = P.find('Cancel'); P.sh(f'input tap {(b0[0]+b0[2])//2} {(b0[1]+b0[3])//2}') if b0 else P.sh('input keyevent 4'); time.sleep(5); l = log(); ck(P, 'and No means no', len(l) > n and 'NotAllowedError' in str(l[-1].get('cam')), l[-1].get('cam'))
    visit(P, 'file'); time.sleep(8); d = [x for x in log() if x.get('download')]; ck(P, 'a download arrives', 'probe-file' in P.sh('ls /sdcard/Download'), P.sh('ls /sdcard/Download')); P.say('download requests', [(x['head'].get('user-agent'), x['head'].get('cookie')) for x in d])
    P.tap('What is hidden'); time.sleep(2); P.shot('sheet'); ck(P, 'the sheet tells that Connect is seen', P.find('That you use the Connect app')); ck(P, 'the sheet names the phone', any('Sites see a' in w for w in P.words())); P.tap('Keep this identity when I leave'); time.sleep(1); P.shot('sheet-keep'); P.sh('input keyevent 4'); time.sleep(2)
    k = visit(P); ck(P, 'the app never closed', pid(P) == was); P.say('profiles', profiles(P)); relaunch(P); enter(P); k2 = visit(P)
    ck(P, 'a kept identity is still there after the app was closed', k and k2 and k2['cookie'] == k['cookie'] + 1 and k2['hints'] == k['hints'] and k2['canvas'] == k['canvas'], k2 and [k['cookie'], k2['cookie']]); P.say('profiles', profiles(P))
    P.tap('What is hidden'); time.sleep(2); P.tap('Keep this identity when I leave'); time.sleep(1); P.sh('input keyevent 4'); time.sleep(2); relaunch(P); enter(P); z = visit(P); ck(P, 'not kept: the next visit starts clean', z and z['cookie'] == 0 and z['ls'] == 0 and z['canvas'] != k2['canvas'], z and z['cookie'])
    # Leaving by Back, with the app still open, wipes as well.
    for _ in range(8):
        if P.find('Notes') or not P.find('New identity'): break
        P.sh('input keyevent 4'); time.sleep(2)
    time.sleep(3); P.shot('left'); P.sh('input swipe 360 700 360 1000 400'); time.sleep(2); enter(P); z2 = visit(P); ck(P, 'left with Back and opened again: clean', z2 and z2['cookie'] == 0 and z2['ls'] == 0, z2 and z2['cookie']); P.say('profiles', profiles(P))
    # A real site, and words that are searched.
    bar(P); P.sh('input text www.wikipedia.org'); P.sh('input keyevent 66'); time.sleep(14); P.shot('wikipedia'); ck(P, 'a real site opens', any('ikipedia' in w for w in P.words()), P.words()[:10])
    bar(P); P.sh('input text weather%sin%sdhaka'); P.sh('input keyevent 66'); time.sleep(14); P.shot('search'); P.say('search', P.words()[:14])
    after = cookies(P); ck(P, 'the cookies of the other pages are all still there', set(before) <= set(after), sorted(set(before) - set(after))); ck(P, 'and none of ours among them', not any(x.endswith('|seen') for x in after))
    relaunch(P); P.tile('Facebook'); time.sleep(20); P.shot('facebook-after'); ck(P, 'the other pages still open', pid(P)); ck(P, 'without "identity not applied"', 'Identity not applied' not in P.sh('logcat -d -s PrivateBrowser:*'))
def g_private36(P): g_private(P)

def g_privatekeep(P):
    """Only keeping and leaving: a kept identity after the app was closed, and Back out of the browser."""
    serve(); tunnel(P); enter(P); visit(P); P.tap('What is hidden'); time.sleep(2); P.tap('Keep this identity when I leave'); time.sleep(1); P.shot('keep-on'); P.sh('input keyevent 4'); time.sleep(2); k = visit(P)
    time.sleep(40)  # Android writes cookies to the disk about every 30 seconds
    relaunch(P); enter(P); k2 = visit(P); ck(P, 'a kept identity is all there after the app was closed', k and k2 and k2['cookie'] == k['cookie'] + 1 and k2['ls'] == k['ls'] + 1 and k2['idb'] == 'old' and k2['hints'] == k['hints'] and all(k[x] == k2[x] for x in SAME), k2 and [k['cookie'], k2['cookie'], k['ls'], k2['ls']])
    def back_and_in():
        for _ in range(10):
            if not P.find('What is hidden'): break
            P.sh('input keyevent 4'); time.sleep(2)
        time.sleep(4); P.shot('left'); ck(P, 'Back leaves the browser', not P.find('What is hidden') and P.find('Facebook') or P.find('Notes'))
        for _ in range(8):
            b = next((b for i, t, b, e in P.nodes() if t == 'Private Browser' and 150 < b[1] and b[3] < 1380), None)
            if b: P.sh(f'input tap {(b[0]+b[2])//2} {(b[1]+b[3])//2}'); break
            P.sh('input swipe 360 1100 360 700 500'); time.sleep(1.5)
        P.wait('What is hidden', 40); time.sleep(8); return visit(P)
    k3 = back_and_in(); ck(P, 'kept: still there after Back', k3 and k3['cookie'] == k2['cookie'] + 1 and k3['canvas'] == k['canvas'], k3 and k3['cookie'])
    P.tap('What is hidden'); time.sleep(2); P.tap('Keep this identity when I leave'); time.sleep(1); P.shot('keep-off'); P.sh('input keyevent 4'); time.sleep(2)
    z = back_and_in(); ck(P, 'not kept: clean after Back, in the same run of the app', z and z['cookie'] == 0 and z['ls'] == 0 and z['idb'] == 'new' and z['canvas'] != k['canvas'], z and [z['cookie'], z['ls']])
    bar(P); P.sh('input text www.wikipedia.org'); P.sh('input keyevent 66'); time.sleep(14); P.shot('wikipedia'); ck(P, 'a real site opens', any('ikipedia' in w for w in P.words()), P.words()[:10])
    bar(P); P.sh('input text weather%sin%sdhaka'); P.sh('input keyevent 66'); time.sleep(14); P.shot('search'); ck(P, 'words are searched', any('duckduckgo.com/?q=weather' in w for w in P.words()), P.words()[:6])
    after = cookies(P); ck(P, 'no private cookie among those of the other pages', not any(x.endswith('|seen') for x in after), after)
