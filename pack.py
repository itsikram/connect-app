"""The test app: the base app with Carrom's code and pictures, under its own name.   pack.py base.apk out.apk"""
import re, sys, zipfile
a = zipfile.ZipFile(sys.argv[1]); t = zipfile.ZipFile('table.zip'); new = open('index.hbc', 'rb').read(); o = zipfile.ZipFile(sys.argv[2], 'w'); old = a.read('assets/index.android.bundle'); assert new[:12] == old[:12], 'bytecode version differs'
def put(n, data, kind, date=(1981, 1, 1, 1, 1, 2)): z = zipfile.ZipInfo(n, date); z.compress_type = kind; o.writestr(z, data)
key = re.findall(rb'AIza[0-9A-Za-z_\-]{35}', a.read('resources.arsc')); arsc = t.read('resources.arsc'); assert len(key) == arsc.count(b'#' * 39) == 1, (len(key), arsc.count(b'#' * 39)); arsc = arsc.replace(b'#' * 39, key[0])
have = set()
for i in a.infolist():
    n = i.filename; have.add(n)
    if n.startswith('META-INF/') and n.endswith(('.SF', '.RSA', '.MF', '.EC', '.DSA')): continue
    put(n, new if n == 'assets/index.android.bundle' else arsc if n == 'resources.arsc' else t.read(n) if n == 'AndroidManifest.xml' else a.read(n), i.compress_type, i.date_time)
extra = [n for n in t.namelist() if n not in have]
for n in extra: put(n, t.read(n), zipfile.ZIP_STORED)
o.close(); print('bundle', len(old), '->', len(new), '| new files', len(extra))
