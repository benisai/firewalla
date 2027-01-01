"""Hardware inventory and local boot evidence. Never display credentials or full Netplan files."""
import ipaddress
import json
import os
import platform
import shutil
import subprocess
import sys
from pathlib import Path

PRIVATE = [ipaddress.ip_network(net) for net in ('10.0.0.0/8','172.16.0.0/12','192.168.0.0/16')]


def command(*args):
    try:
        return subprocess.check_output(args, text=True, timeout=4, stderr=subprocess.DEVNULL).strip()
    except (OSError, subprocess.SubprocessError):
        return None


def read(path):
    try:
        return Path(path).read_text().strip()
    except OSError:
        return '?'


def inventory(links, routes, ssh):
    local = ssh.split()[2] if len(ssh.split()) == 4 else None
    for item in links:
        name = item['ifname']
        if name == 'lo':
            continue
        details = []
        for addr in item.get('addr_info', []):
            if addr.get('local') == local:
                details.append('SSH')
            if addr['family'] == 'inet':
                ip = ipaddress.ip_address(addr['local'])
                cidr = str(ip) if any(ip in net for net in PRIVATE) else '[redacted]'
                details.append(cidr+'/'+str(addr['prefixlen'])+(' dynamic' if addr.get('dynamic') else ' static'))
            elif addr.get('scope') == 'global':
                details.append('IPv6 global')
        if any(route.get('dev') == name for route in routes):
            details.append('IPv4 default route')
        base = Path('/sys/class/net') / name
        driver = (base/'device/driver').resolve().name if (base/'device/driver').exists() else '?'
        speed = read(base/'speed')
        if speed.isdigit():
            details.append(speed+' Mbps')
        print(name, item.get('operstate','?'), 'driver='+driver, ', '.join(details) or 'no global address')


def main():
    if platform.system() != 'Linux':
        sys.exit('Run --preflight on the Ubuntu host.')
    os.environ['PATH'] = '/usr/sbin:/usr/bin:/sbin:/bin'
    release = next((l.split('=',1)[1] for l in read('/etc/os-release').splitlines() if l.startswith('PRETTY_NAME=')), '?')
    print(release, platform.machine(), os.cpu_count(), 'CPUs,', shutil.disk_usage('/').free//2**30, 'GiB free')
    print('RAM:', os.sysconf('SC_PHYS_PAGES')*os.sysconf('SC_PAGE_SIZE')//2**20, 'MiB')
    links = command('ip','-j','address','show')
    routes = command('ip','-j','-4','route','show','default')
    if not links or not routes:
        sys.exit('Cannot inspect addresses and routes. Check iproute2.')
    inventory(json.loads(links),json.loads(routes),os.getenv('SSH_CONNECTION',''))
    print('IPv4 forwarding:', read('/proc/sys/net/ipv4/ip_forward'))
    print('Netplan:', 'available' if shutil.which('netplan') else 'missing')
    units = ['systemd-networkd','NetworkManager','systemd-resolved','ssh','firewalla-network']
    installed = Path('/opt/firewalla/.firewalla-managed').exists()
    if installed:
        units += ['redis-server','firewalla-zeek']+['firewalla@'+role for role in ['router','main','api','monitor','speed']]
    for unit in units:
        print(unit, 'active' if command('systemctl','is-active','--quiet',unit) is not None else 'inactive or absent')
    if os.geteuid()==0:
        rules = command('iptables','-S','FORWARD')
        print('FORWARD rules:', sum(line.startswith('-A ') for line in rules.splitlines()) if rules is not None else 'unavailable')
    if installed:
        raw = command('redis-cli','--raw','GET','firewalla:standalone:network')
        if raw:
            snap = json.loads(raw)
            print('Interface counters:',len(snap.get('links',[])), 'Zeek:',(snap.get('zeek') or {}).get('state','off'))
        if os.geteuid()==0:
            import sqlite3
            try:
                with sqlite3.connect('file:/var/lib/firewalla-flows/flows.sqlite?mode=ro',uri=True) as db:
                    for table in ['history','bandwidth']:
                        print(table, 'rows:',db.execute('SELECT count(*) FROM '+table).fetchone()[0])
            except sqlite3.Error:
                print('Measurement database unavailable or awaiting upgrade.')
    print('Inventory only. No changes applied.')


def hardware_issues(release, machine, ports, routes, installed):
    issues = []
    if release.get('ID') != 'ubuntu' or release.get('VERSION_ID') not in ('22.04', '24.04', '26.04', '26.10'):
        issues.append('Ubuntu version outside installer targets')
    if machine != 'x86_64':
        issues.append('Installer requires amd64')
    if len(ports) < 2:
        issues.append('Need two independent Ethernet ports for router mode')
    defaults = {r.get('dev') for r in routes}
    if not defaults.intersection(ports):
        issues.append('No default route on an eligible Ethernet port')
    if not installed:
        if len(defaults) != 1:
            issues.append('Fresh setup requires a single default uplink')
        for name in defaults.intersection(ports):
            ips = [a for a in ports[name]['addr_info'] if a['family'] == 'inet']
            if not ips or not all(a.get('dynamic') for a in ips):
                issues.append('Fresh setup requires a DHCPv4 uplink')
        if not any(name not in defaults and not any(a['family']=='inet' or a.get('scope')=='global'
                   for a in port['addr_info']) for name, port in ports.items()):
            issues.append('No spare unaddressed Ethernet port')
    return issues


def hardware():
    import runpy
    links = json.loads(command('ip','-j','address','show') or '[]')
    routes = json.loads(command('ip','-j','-4','route','show','default') or '[]')
    ports = runpy.run_path(str(Path(__file__).with_name('wizard.py')))['ethernet_ports'](links)
    release = dict(line.split('=',1) for line in read('/etc/os-release').replace('"','').splitlines() if '=' in line)
    installed = Path('/opt/firewalla/.firewalla-managed').exists()
    print('Kernel', platform.release(), platform.machine(), '·', release.get('PRETTY_NAME','unknown OS'))
    print('Eligible Ethernet ports:', len(ports))
    for name in ports:
        base = Path('/sys/class/net') / name
        driver = (base/'device/driver').resolve().name if (base/'device/driver').exists() else '?'
        print(name, 'driver='+driver, 'carrier='+read(base/'carrier'), 'Mbps='+read(base/'speed'),
              'duplex='+read(base/'duplex'), 'MTU='+read(base/'mtu'))
    issues = hardware_issues(release, platform.machine(), ports, routes, installed)
    if not shutil.which('netplan') or command('systemctl','is-active','systemd-networkd') != 'active':
        issues.append('Check Netplan and systemd-networkd')
    if issues:
        sys.exit('; '.join(issues))
    print('Basic router prerequisites passed. Verify cabling and throughput separately.')


def sample():
    import time
    issues, units = [], {}
    for unit in ['firewalla@'+role for role in ('router','main','api','monitor','speed')] + [
            'firewalla-network','firewalla-hardening','firewalla-zeek','redis-server']:
        result = command('systemctl','show','--property=ActiveState,InvocationID,NRestarts',unit)
        props = dict(line.split('=',1) for line in (result or '').splitlines() if '=' in line)
        if props.get('ActiveState') != 'active' or not props.get('InvocationID'):
            issues.append(unit)
        units[unit] = (props.get('InvocationID'), props.get('NRestarts'))
    ttl = command('redis-cli','--raw','ttl','firewalla:standalone:network')
    if not ttl or not ttl.isdigit() or int(ttl) < 1:
        issues.append('snapshot')
    if read('/proc/sys/net/ipv4/ip_forward') != '1':
        issues.append('forwarding')
    for port, route, expected in [(8837,'v1/config/interfaces','200'), (8838,'v1/system/diagnostics','401')]:
        if command('curl','-q','--noproxy','*','-s','--max-time','3','-o','/dev/null','-w','%{http_code}',
                   f'http://127.0.0.1:{port}/{route}') != expected:
            issues.append('FireRouter' if port == 8837 else 'FireApi')
    try:
        z = json.loads(read('/run/firewalla-zeek/status.json'))
        if z['state'] != 'running' or z.get('flowError') or abs(time.time()*1000-z['checkedAt']) > 60000:
            issues.append('Zeek capture')
    except (KeyError, TypeError, ValueError):
        issues.append('Zeek status')
    disk = shutil.disk_usage('/var/lib')
    if disk.free < max(2**30, disk.total*.05):
        issues.append('low disk')
    return issues, units, disk.free


def soak(minutes, probe=sample, clock=None, sleep=None):
    import time
    clock, sleep = clock or time.monotonic, sleep or time.sleep
    start = last = clock()
    previous = {}
    faults = 0
    for index in range(minutes+1):
        due = start + index*60
        sleep(max(0,due-clock()))
        current = clock()
        issues, units, free = probe()
        if current-last > 75 or current-due > 15 or clock()-current > 45:
            issues.append('sampling gap')
        for name in units:
            if name in previous and units[name] != previous[name]:
                issues.append(name+' restarted')
        previous, last = units, current
        faults += bool(issues)
        print(time.strftime('%Y-%m-%dT%H:%M:%SZ', time.gmtime()), index, 'freeMiB='+str(free//2**20),
              ', '.join(issues) if issues else 'OK', flush=True)
    print('Samples:', minutes+1, 'failed:', faults, flush=True)
    return int(faults > 0)


def boot_facts(root, installer):
    import hashlib
    def digest(path):
        return hashlib.sha256(path.read_bytes()).hexdigest()
    boot = (root/'proc/sys/kernel/random/boot_id').read_text().strip()
    if not boot:
        raise ValueError('Missing boot ID')
    return dict(boot=boot, machine=digest(root/'etc/machine-id'), installer=digest(installer),
                owner=digest(root/'etc/firewalla/admin.sha256'),
                netplan={p.name:digest(p) for p in (root/'etc/netplan').glob('*.yaml')})


def record_boot(root, installer, kind, network):
    import hashlib
    import tempfile
    folder = root/'etc/firewalla'
    if kind not in ('clean', 'retry', 'managed') or (folder/'safeguard-checkpoint').exists():
        raise ValueError('Cannot record this trial')
    facts = boot_facts(root, installer)
    facts.update(kind=kind, profile=hashlib.sha256(network.read_bytes()).hexdigest())
    with tempfile.NamedTemporaryFile(dir=folder, mode='w', delete=False) as f:
        json.dump(facts, f)
        f.flush()
        os.fsync(f.fileno())
    os.replace(f.name, folder/'boot-test.json')
    fd = os.open(folder, os.O_DIRECTORY | os.O_RDONLY)
    try:
        os.fsync(fd)
    finally:
        os.close(fd)


def verify_boot(root, installer, reverted, run=command, probe=sample):
    import hashlib
    folder = root/'etc/firewalla'
    def require(ok, message):
        if not ok:
            raise ValueError(message)
    require(not (folder/'safeguard-checkpoint').exists(), 'Trial or recovery still pending')
    require((folder/'boot-test.json').is_file(), 'No baseline. Use --reboot-baseline on an existing router.')
    saved = json.loads((folder/'boot-test.json').read_text())
    facts = boot_facts(root, installer)
    before = saved.get('boot')
    require(before and before != facts.pop('boot'), 'No reboot since the baseline')
    for field, value in facts.items():
        require(saved.get(field) == value, 'Changed since setup: '+field)
    kind = saved.get('kind')
    require(kind in ('clean','retry','managed'), 'Unknown baseline')
    if reverted or kind != 'managed':
        marker = 'trial-reverted' if reverted else 'trial-saved'
        require(kind != 'managed' and read(folder/marker) == before, 'Missing matching '+marker+' evidence')
    overlay = root/'run/netplan/99-firewalla-router.yaml'
    if reverted:
        for path in [overlay, folder/'network.json', folder/'confirmed', folder/'hardening.json']:
            require(not path.exists(), 'Trial state remains at '+str(path))
        require(read(root/'proc/sys/net/ipv4/ip_forward') == '0', 'Forwarding still enabled')
        for unit in ('firewalla-network.service','firewalla-hardening.service','firewalla-watchdog.timer'):
            for prop, expected in [('ActiveState','inactive'),('UnitFileState','disabled')]:
                require(run('systemctl','show','-p',prop,'--value',unit)==expected, unit+' expected '+expected)
        for tool in ('iptables','ip6tables'):
            rules = run(tool,'-w','3','-S')
            require(rules and 'FIREWALLA' not in rules, tool+' cleanup unverified')
        nat = run('iptables','-w','3','-t','nat','-S')
        require(nat and 'firewalla-router' not in nat, 'Trial NAT still present or unavailable')
        require(run('ip','-4','route','show','default'), 'No IPv4 default route')
        require(run('systemctl','is-active','firewalla@api')=='active', 'Observation API unavailable')
    else:
        profile = hashlib.sha256((folder/'network.json').read_bytes()).hexdigest()
        require(profile == saved.get('profile') == read(folder/'confirmed'), 'Router profile changed')
        require(overlay.is_file(), 'FireRouter Netplan overlay missing')
        issues, units, _ = probe()
        require(not issues, 'Boot health failed: '+', '.join(issues))
        for unit, (_, restarts) in units.items():
            require(restarts == '0', unit+' restarted or restart count unavailable')
        plan = json.loads((folder/'network.json').read_text())
        gateway = ipaddress.IPv4Address(next(iter(plan['dhcp'].values()))['gateway'])
        for route, expected in [('dashboard/','200'),('v1/administrators','401')]:
            code = run('curl','-q','--noproxy','*','-s','--max-time','3','-o','/dev/null',
                       '-w','%{http_code}',f'http://{gateway}/{route}')
            require(code == expected, 'LAN web check failed for '+route)
        if kind == 'clean':
            require(not (folder/'wan-web.enabled').exists(), 'Unexpected WAN dashboard access')
    return kind


if __name__ == '__main__':
    os.environ['PATH'] = '/usr/sbin:/usr/bin:/sbin:/bin'
    if len(sys.argv) == 1:
        main()
    elif platform.system() != 'Linux':
        sys.exit('Run on the Ubuntu router.')
    elif sys.argv[1] in ('--record-boot','--reboot-check','--rollback-check'):
        try:
            if sys.argv[1]=='--record-boot' and len(sys.argv)==5:
                record_boot(Path('/'),Path(sys.argv[2]),sys.argv[3],Path(sys.argv[4]))
            elif sys.argv[1]!='--record-boot' and len(sys.argv)==3:
                print(verify_boot(Path('/'),Path(sys.argv[2]),sys.argv[1]=='--rollback-check'))
            else:
                sys.exit('Use the bundled installer for reboot checks')
        except (OSError, ValueError) as err:
            sys.exit('Boot test: '+str(err))
    elif sys.argv[1:] == ['--hardware']:
        hardware()
    elif len(sys.argv)==3 and sys.argv[1]=='--soak' and sys.argv[2].isdigit() and 1 <= int(sys.argv[2]) <= 10080:
        sys.exit(soak(int(sys.argv[2])))
    else:
        sys.exit('Use --hardware or --soak MINUTES (1 to 10080).')
