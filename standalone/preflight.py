"""Read-only inventory. Do not display credentials, full Netplan files or flow data."""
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


if __name__ == '__main__':
    main()
