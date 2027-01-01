"""Apply the wizard's first-install choices through the standalone policy engines."""
import json
import os
from pathlib import Path
import subprocess
import sys

ADS = '/opt/firewalla/standalone/adblock.sh'
FIELDS = {'ads', 'prevent', 'monitor', 'family', 'quarantine'}


def run(*args):
    result = subprocess.run(args, check=True, stdin=subprocess.DEVNULL, timeout=240,
                            stdout=subprocess.PIPE if args[0]=='/usr/bin/redis-cli' else None)
    if result.stdout is not None and result.stdout.strip() != b'OK':
        raise ValueError('Could not initialize monitoring. Check the dedicated Redis database.')


def apply(phase, choices, folder=Path('/etc/firewalla'), execute=run):
    if choices is None:  # Existing installation. Keep its settings.
        return
    if (phase not in ('prepare','activate') or set(choices) != FIELDS | {'doh'}
            or any(type(choices[k]) is not bool for k in FIELDS)
            or choices['doh'] not in ('cloudflare','google','quad9','off')):
        raise ValueError('Invalid setup choices')
    if phase == 'prepare':
        if choices['ads']:
            execute(ADS, 'enable')
        # Use the existing policies.js init transaction to install these on LAN startup.
        initial = {
            'intrusion.json': dict(revision=0, mode='prevent' if choices['prevent'] else 'monitor'),
            'protect.json': dict(protect=dict(revision=0, mode='block', targets=[])),
            'new-devices.json': dict(enabled=choices['quarantine'], approved=[], pending=[]),
        }
        for name, value in initial.items():
            with (folder/name).open('x') as f:
                json.dump(value, f)
        return

    if choices['doh'] != 'off':
        execute(ADS, 'doh', choices['doh'])
    if choices['family']:
        execute(ADS, 'family', 'default', 'on')
        execute(ADS, 'safeSearch', 'default', 'on')
    if choices['monitor']:
        config = json.dumps(dict(enabled=True, target='1.1.1.1', minutes=5))
        execute('/usr/bin/redis-cli','--raw','-h','127.0.0.1','SET',
                'firewalla:standalone:quality:config',config,'NX')


if __name__ == '__main__':
    os.umask(0o077)
    try:
        apply(sys.argv[1],json.loads(Path(sys.argv[2]).read_text()))
    except (OSError, ValueError, subprocess.SubprocessError) as err:
        sys.exit('Full firewall setup failed: '+str(err))
