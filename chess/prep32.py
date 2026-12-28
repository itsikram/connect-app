"""Sets the fresh emulator up: certificate, redirect to the stand-in, app, made-up account, test files."""
import socket, subprocess, sys, time
from drv import *
APK = 'app.apk'; NEW = APK; DB = f'/data/data/{PKG}/databases/RKStorage'
def boot():
    for _ in range(60):
        if sh('getprop sys.boot_completed', t=8).strip() == '1': break
        time.sleep(2)
    say('booted', sh('uptime').strip(), '|', mem()); adb('root'); time.sleep(3); adb('wait-for-device', t=40); say('user', sh('whoami').strip())
def net():
    adb('push', BASE + '/tls/ca.0', '/data/local/tmp/' + open(BASE + '/tls/hash').read().strip() + '.0'); adb('push', BASE + '/ca.sh', '/data/local/tmp/ca.sh'); say(sh('sh /data/local/tmp/ca.sh', t=60).strip())
    for h in ('onlinestorefrontsigns.com', 'connect-bd.online'):
        for ip in socket.gethostbyname_ex(h)[2]: sh(f'iptables -t nat -I OUTPUT -p tcp -d {ip} --dport 443 -j DNAT --to-destination 10.0.2.2:4463; iptables -I OUTPUT -d {ip} -j REJECT'); say(h, ip, 'led to the stand-in')
    sh('settings put global hide_error_dialogs 1; settings put global window_animation_scale 0; settings put global transition_animation_scale 0; settings put secure stylus_handwriting_enabled 0; svc power stayon true; mkdir -p /sdcard/Pictures /sdcard/Movies')
def app():
    say(adb('install', APK, t=170).strip()[-60:]); say(re.sub(r'\s+', ' ', sh(f'dumpsys package {PKG} | grep -E "versionName|versionCode" | head -2')))
    sh('for p in ACCESS_FINE_LOCATION ACCESS_COARSE_LOCATION CAMERA RECORD_AUDIO POST_NOTIFICATIONS READ_MEDIA_IMAGES READ_MEDIA_VIDEO READ_MEDIA_AUDIO BLUETOOTH_CONNECT BLUETOOTH_SCAN READ_PHONE_STATE; do pm grant %s android.permission.$p; done; appops set %s SYSTEM_ALERT_WINDOW allow' % (PKG, PKG), t=60)
def account():
    safe(); launch()
    for _ in range(40):
        if 'y' in sh(f'[ -f {DB} ] && echo y'): break
        time.sleep(2)
    time.sleep(6); sh(f'am force-stop {PKG}'); time.sleep(1)
    adb('pull', DB, BASE + '/RK.db'); print(subprocess.run([sys.executable, 'seed.py', 'RK.db', __import__('os').environ.get('THEME', 'dark')], cwd=BASE, capture_output=True, text=True).stderr[-300:]); adb('push', BASE + '/RK.db', DB)
    sh(f'chown $(stat -c %u:%g /data/data/{PKG}) {DB}; restorecon {DB}; rm -f {DB}-journal {DB}-wal {DB}-shm'); sh('logcat -c')
    say('ready', mem())
def update():
    say(adb('install', '-r', NEW, t=240).strip()[-60:]); say(re.sub(r'\s+', ' ', sh(f'dumpsys package {PKG} | grep -E "versionName|versionCode" | head -2')))
def app30():
    global APK
    APK = NEW; app()
def launch(): sh(f'am start -a android.intent.action.MAIN -c android.intent.category.LAUNCHER -n {PKG}/.MainActivity')
if __name__ == '__main__':
    for s in sys.argv[1:]: globals()[s]()
