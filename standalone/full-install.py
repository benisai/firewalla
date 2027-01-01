"""Apply reviewed first-install choices and report live, non-gating observations."""
import ipaddress
import json
import os
from pathlib import Path
import subprocess
import sys
import tempfile
import time

ADS = '/opt/firewalla/standalone/adblock.sh'
FIELDS = {'ads', 'prevent', 'monitor', 'family', 'quarantine', 'ipsum'}
ROOT = Path('/etc/firewalla')
FEED = 'https://raw.githubusercontent.com/stamparm/ipsum/master/levels/8.txt'


def save(path, value):
    with tempfile.NamedTemporaryFile(dir=path.parent, mode='w', delete=False) as f:
        try:
            json.dump(value, f)
            f.flush()
            os.fsync(f.fileno())
            os.replace(f.name, path)
            fd = os.open(path.parent, os.O_DIRECTORY | os.O_RDONLY)
            try:
                os.fsync(fd)
            finally:
                os.close(fd)
        finally:
            Path(f.name).unlink(missing_ok=True)


def fetch_ips():
    return subprocess.check_output(['/usr/bin/curl','-qfsS','--proto','=https','--max-time','12',
                                    '--max-filesize','16384',FEED],timeout=15,text=True)


def refresh(folder, fetch=fetch_ips):
    try:
        raw=fetch()
        ips=list(dict.fromkeys(str(ipaddress.IPv4Address(s.strip())) for s in raw.splitlines() if s.strip()))
        if not 1 <= len(ips) <= 512 or len(raw)>16384:
            raise ValueError('Invalid feed size')
        for ip in ips:
            addr=ipaddress.IPv4Address(ip)
            if not addr.is_global or addr.is_multicast or addr.is_reserved:
                raise ValueError('Nonpublic feed entry')
        save(folder/'ipsum.json',dict(at=int(time.time()*1000),ips=ips))
    except (OSError, ValueError, subprocess.SubprocessError):
        print('IPsum unavailable. Retaining any unexpired list and retrying daily.',file=sys.stderr)


def run(*args):
    result = subprocess.run(args, check=True, stdin=subprocess.DEVNULL, timeout=240,
                            stdout=subprocess.PIPE if args[0]=='/usr/bin/redis-cli' else None)
    if result.stdout is not None and result.stdout.strip() != b'OK':
        # SET NX returns an empty reply after an interrupted run. Verify before accepting it.
        existing=subprocess.check_output([*args[:4],'GET',args[5]],timeout=5)
        if json.loads(existing)!=json.loads(args[6]):
            raise ValueError('Conflicting monitoring settings in Redis')


def apply(phase, choices, folder=ROOT, execute=run, fetch=fetch_ips):
    if choices is None:
        return
    if (phase not in ('remember','prepare','activate') or set(choices) != FIELDS | {'doh'}
            or any(type(choices[k]) is not bool for k in FIELDS)
            or choices['doh'] not in ('cloudflare','google','quad9','off')):
        raise ValueError('Invalid setup choices')
    pending=folder/'setup-pending.json'
    if phase=='remember':
        folder.mkdir(exist_ok=True,mode=0o755)
        save(pending,choices)
        return
    if phase == 'prepare':
        if choices['ads']:
            execute(ADS, 'bootstrap')
        if choices['ipsum'] and not (folder/'adblock/protect/subscriptions.json').exists():
            save(folder/'adblock/ipsum.enabled',True)
            refresh(folder/'adblock',fetch)
        initial = {
            'intrusion.json': dict(revision=0, mode='prevent' if choices['prevent'] else 'monitor'),
            'protect.json': dict(protect=dict(revision=0, mode='block', targets=[])),
            'new-devices.json': dict(enabled=choices['quarantine'], approved=[], pending=[]),
        }
        for name, value in initial.items():
            path=folder/name
            if path.exists():
                if json.loads(path.read_text()) != value:
                    raise ValueError('Existing settings differ at '+name)
            else:
                save(path,value)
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


def report(folder=ROOT, runtime=Path('/run/firewalla-network'), probe=subprocess.run):
    profile=json.loads((folder/'network.json').read_text())
    wan=profile['routing']['global']['default']['viaIntf']
    lan,dhcp=next(iter(profile['dhcp'].items()))
    gateway=dhcp['gateway']
    print(f"WAN {wan} • LAN {lan} • Dashboard http://{gateway}/")
    print(f"DHCP {dhcp['range']['from']}–{dhcp['range']['to']} • DNS {gateway}")
    state=json.loads((runtime/'policies.json').read_text())
    count=len(state.get('ipsum') or [])+len(state['protect']['targets'])
    with (folder/'adblock/servers').open() as f:
        ads=f.readline().strip('# \n')
    if (folder/'adblock/normal.pending').exists():
        ads+=' (Normal list pending, retries daily)'
    mode=state['protect']['mode']
    if not count and mode=='block':
        mode='no active indicators'
    print(f"Ad Block {ads} • Intrusion {state['intrusion']['mode']} • Active Protect {mode} ({count} indicators)")
    if state.get('ipsum')==[]:
        print('IPsum unavailable. Automatic retry scheduled.')
    try:
        leases=[str(ipaddress.IPv4Address(fields[2])) for fields in
                (row.split() for row in (runtime/'leases').read_text().splitlines())
                if len(fields)>=3 and int(fields[0])>time.time() and
                ipaddress.IPv4Address(fields[2]) in ipaddress.IPv4Network(gateway+'/24',strict=False)]
    except (OSError,ValueError):
        leases=[]
    reply=False
    for client in leases[:2]:
        try:
            if probe(['/usr/bin/ping','-4','-n','-I',lan,'-c','1','-W','1','--',client],
                     timeout=2,stdout=subprocess.DEVNULL,stderr=subprocess.DEVNULL).returncode==0:
                reply=True
                break
        except (OSError,subprocess.SubprocessError):
            pass
    try:
        online=probe(['/usr/bin/curl','-q','--noproxy','*','-4fsSI','--interface',wan,
                      '--max-time','4','https://example.com/'],timeout=6,
                     stdout=subprocess.DEVNULL,stderr=subprocess.DEVNULL).returncode==0
    except (OSError,subprocess.SubprocessError):
        online=False
    print('Advisory checks • WAN HTTPS '+('reachable' if online else 'unverified')+
          ' • LAN DHCP leases '+str(len(leases))+' • Client reply '+('yes' if reply else 'unverified'))
    print('Test client access separately. These observations never trigger rollback.')


if __name__ == '__main__':
    os.umask(0o077)
    try:
        if sys.argv[1]=='refresh':
            refresh(ROOT/'adblock')
        elif sys.argv[1]=='report':
            report()
        else:
            apply(sys.argv[1],json.loads(Path(sys.argv[2]).read_text()))
    except (OSError, ValueError, subprocess.SubprocessError, KeyError, StopIteration) as err:
        sys.exit('Full firewall setup failed: '+str(err))
