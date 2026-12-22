# Prints the id of an iPhone on the newest iOS that is installed.
import json, re, subprocess, sys

def pick(devices):
    found = []
    for runtime, phones in devices.items():
        name = runtime.rsplit('.', 1)[-1]
        # "iOS-27-0", and also names with a phone model in them: only the ending counts.
        version = re.search(r'-(\d+)-(\d+)(?:-(\d+))?$', name)
        phones = [p for p in phones if 'iPhone' in p['name'] and p.get('isAvailable', True)]
        if name.startswith('iOS') and version and phones:
            plain = re.fullmatch(r'iOS(-\d+)+', name) is not None
            found.append(([int(n or 0) for n in version.groups()], plain, name, phones[0]))
    found.sort(key=lambda f: (f[0], f[1]))
    return found

if __name__ == '__main__':
    devices = json.loads(subprocess.check_output(['xcrun', 'simctl', 'list', 'devices', 'available', '-j']))['devices']
    print('installed:', {k.rsplit('.', 1)[-1]: len(v) for k, v in devices.items()}, file=sys.stderr)
    best = pick(devices)[-1]
    print('using', best[2], best[3]['name'], file=sys.stderr)
    print(best[3]['udid'])
