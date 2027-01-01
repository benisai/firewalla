"""Collect a dedicated two-port router profile before package installation."""
import getpass
import hashlib
import os
import warnings
import ipaddress as ip
import json
from pathlib import Path
import re
import subprocess
import sys

PRIVATE = [ip.ip_network(n) for n in ('10.0.0.0/8', '172.16.0.0/12', '192.168.0.0/16')]


def query(*args):
    return json.loads(subprocess.check_output(['ip','-j','-4',*args]))


def ask(label, default, parse=str):
    while True:
        answer = input(label + (f' [{default}]' if default else '') + ' > ').strip() or default
        try:
            if not answer:
                raise ValueError('A value is required.')
            return parse(answer)
        except ValueError as err:
            print(err)


def number(value, low, high):
    if not value.isdigit() or not low <= int(value) <= high:
        raise ValueError(f'Choose a number from {low} to {high}.')
    return int(value)


def gateway(value, used):
    addr = ip.IPv4Interface(str(ip.IPv4Address(value))+'/24')
    net = addr.network
    if not any(net.subnet_of(n) for n in PRIVATE) or addr.ip in (net.network_address,net.broadcast_address):
        raise ValueError('Enter a usable private IPv4 address, e.g. 10.10.0.1.')
    if net.network_address+100 <= addr.ip <= net.network_address+249:
        raise ValueError('Addresses .100 through .249 are reserved for DHCP.')
    if any(net.overlaps(n) for n in used):
        raise ValueError('LAN overlaps an existing route or the management address.')
    return addr


def profile(wan, lan, addr):
    base = addr.network.network_address
    local = str(addr.ip)
    return {
        'interface':{'phy':{wan:{'enabled':True,'meta':{'type':'wan'},'dhcp':True},
                            lan:{'enabled':True,'meta':{'type':'lan'},'ipv4':str(addr)}}},
        'routing':{'global':{'default':{'viaIntf':wan}}},
        'dhcp':{lan:{'gateway':local,'subnetMask':str(addr.network.netmask),
                     'range':{'from':str(base+100),'to':str(base+249)},
                     'nameservers':[local],'lease':86400}},
        'dns':{lan:{'useNameserversFromWAN':True}},'nat':{'lan_wan':{'in':lan,'out':wan}}}


def ethernet_ports(links, root=Path('/sys/class/net')):
    ports = {}
    for link in links:
        name = link['ifname']
        path = root/name
        if (not re.fullmatch('[a-zA-Z][a-zA-Z0-9_-]{0,14}',name) or link.get('master') or
                link.get('link_type') != 'ether' or (path/'wireless').exists() or not (path/'device').exists()):
            continue
        ports[name] = link
    return ports


def create_password():
    # Never fall back to echoed input, including when invoked without a terminal.
    with warnings.catch_warnings():
        warnings.simplefilter('error', getpass.GetPassWarning)
        while True:
            password=getpass.getpass('Create Openwalla owner password (minimum 8 characters): ')
            if not 8 <= len(password) <= 256 or not password.strip() or any(ord(c)<32 for c in password):
                print('Use 8 to 256 characters, without control characters or all spaces.')
                continue
            if password != getpass.getpass('Confirm owner password: '):
                print('Passwords do not match. Try again.')
                continue
            salt=os.urandom(16)
            key=hashlib.scrypt(password.encode('utf-8'),salt=salt,n=131072,r=8,p=1,
                               maxmem=192*1024*1024,dklen=32)
            return 'scrypt-v1:'+salt.hex()+':'+key.hex()


def store_password(path,verifier):
    with os.fdopen(os.open(path,os.O_CREAT|os.O_EXCL|os.O_WRONLY,0o600),'w') as f:
        f.write(verifier+'\n')


def choose_features(saved=None):
    options = saved or dict(ipsum=True, ads=True, prevent=True, monitor=True, doh='off', family=False, quarantine=False)
    def choice(value):
        if value.lower() not in ('y','n','yes','no'):
            raise ValueError('Enter y or n.')
        return value.lower() in ('y','yes')
    def provider(value):
        if value.lower() not in ('off','cloudflare','google','quad9'):
            raise ValueError('Select off, cloudflare, google or quad9.')
        return value.lower()
    labels = dict(ipsum='IPsum level 8 threat feed', ads='Ad blocking', prevent='Intrusion prevention', monitor='Health probes',
                  doh='DNS over HTTPS', family='Family protection', quarantine='Quarantine new devices')
    while True:
        print('Active Protect uses your list and optionally IPsum from GitHub. Ad blocking uses HaGeZi via jsDelivr.')
        print('Ping and DNS checks use 1.1.1.1 every five minutes. Family mode adds adult filtering and SafeSearch.')
        for name, value in options.items():
            print('  '+labels[name]+': '+(value if isinstance(value,str) else 'on' if value else 'off'))
        if options['quarantine']:
            print('Unknown devices cannot get DHCP. Approve the AP and clients through an SSH tunnel first.')
        answer=input('Install now? [y] install / [c] customize settings / [N] cancel > ').strip().lower()
        if answer in ('y','yes'):
            return options
        if answer!='c':
            sys.exit('Cancelled before installation.')
        for name,label in [('ads','Ad blocking'),('prevent','Intrusion prevention (no = monitor only)'),
                           ('monitor','Scheduled health probes'),('family','Family protection and SafeSearch'),
                           ('quarantine','Quarantine new devices before DHCP'),('ipsum','Use the IPsum level 8 IPv4 list')]:
            options[name]=ask(label+' y/n','y' if options[name] else 'n',choice)
        options['doh']=ask('DNS over HTTPS (off/cloudflare/google/quad9)',options['doh'],provider)


def main(out, ssh, fresh=True, saved=None):
    routes = query('route','show')
    links = json.loads(subprocess.check_output(['ip','-j','addr','show']))
    ports = ethernet_ports(links)
    default = {r.get('dev') for r in routes if r.get('dst')=='default'}
    if len(default)!=1 or not default.issubset(ports) or len(ports)<2:
        sys.exit('Connect a single DHCP uplink and a second Ethernet port before setup.')
    wan = next(iter(default))
    fields = ssh.split()
    if ssh and (len(fields)!=4 or not any(a['local']==fields[2] for a in ports[wan]['addr_info'] if a['family']=='inet')):
        sys.exit('Run from the local console or an IPv4 SSH session on the DHCP uplink.')
    if not any(a['family']=='inet' and a.get('dynamic') for a in ports[wan]['addr_info']) or any(
            a['family']=='inet' and not a.get('dynamic') for a in ports[wan]['addr_info']):
        sys.exit('This setup requires a DHCPv4 WAN. Configure the upstream port in Ubuntu first.')
    candidates = []
    print('Firewalla setup • Ethernet ports')
    for i,(name,link) in enumerate(ports.items(),1):
        addresses = [a['local'] for a in link['addr_info'] if a.get('scope')=='global' or a['family']=='inet']
        role = ('DHCP uplink' + (' / SSH' if ssh else '')) if name==wan else ''
        if not addresses and name!=wan:
            candidates.append(name)
        print(i,name,link['address'],link.get('operstate'),','.join(addresses) or 'unassigned',role)
    if not candidates:
        sys.exit('LAN needs a spare Ethernet port without an IP address.')
    def choose(label, allowed):
        def parse(v):
            name = list(ports)[number(v,1,len(ports))-1] if v.isdigit() else v
            if name not in allowed:
                raise ValueError('Eligible ports: '+', '.join(allowed))
            return name
        return ask(label, allowed[0] if len(allowed)==1 else '', parse)
    wan = choose('WAN port (current DHCP uplink)',[wan])
    lan = choose('LAN port (isolated switch or AP, DHCP off)',candidates)
    def admin(value):
        address = ip.IPv4Address(value)
        if address.is_loopback or address.is_unspecified or address.is_multicast or address.is_reserved or query('route','get',str(address))[0].get('dev')!=wan:
            raise ValueError('Use the administrator computer IPv4 reached over WAN.')
        return str(address)
    client = admin(fields[0]) if ssh else ask('Computer IPv4 allowed to SSH over WAN','',admin)
    port = number(fields[3],1,65535) if ssh else ask('Ubuntu SSH port','22',lambda v:number(v,1,65535))
    used = [ip.ip_network(r['dst'],strict=False) for r in routes if r.get('dst','default')!='default']
    used.append(ip.ip_network(client+'/32'))
    addr = ask('LAN IP address','10.10.0.1',lambda v:gateway(v,used))
    config = profile(wan,lan,addr)
    pool = config['dhcp'][lan]['range']
    print(f"WAN {wan} DHCP • LAN {lan} {addr} • DHCP {pool['from']}–{pool['to']} (24h)")
    print(f'DNS {addr.ip} • SSH from {client} on WAN port {port}')
    print('Includes LAN HTTP dashboard (unencrypted, trusted LAN only), monitoring, speed tests, Zeek on LAN, firewall, device controls and boot startup.')
    print('Includes native DNS, DoH profiles, family and ad filtering, schedules, quotas, Smart Queue, alerts and policy diagnostics.')
    print('VPN, VLAN, multi-WAN, IPv6 and routing tools are installed. Configure peers, networks and rules in Openwalla.')
    print('An advisory WAN HTTPS check uses example.com. No response or missing clients will not undo setup.')
    print('WAN dashboard stays closed. Approved local updates install at 04:00 on new systems.')
    print('Use an isolated LAN with no DHCP server. The dashboard login is separate from Ubuntu.')
    verifier=None
    if Path('/etc/firewalla/admin.sha256').exists():
        print('Keeping the existing dashboard password or owner key.')
    else:
        verifier=create_password()
    print('A healthy trial saves automatically after 300 seconds. Reboot during the countdown to undo networking.')
    if saved:
        print('Resuming interrupted setup. Previously selected features will be reconciled.')
        for name,value in saved.items():
            print('  '+name+': '+str(value))
        if input('Resume installation? [y/N] ').strip().lower() not in ('y','yes'):
            sys.exit('Cancelled before installation.')
        options=saved
    elif fresh:
        options=choose_features()
    else:
        print('Existing installation detected. Preserve saved feature settings.')
        if input('Install now? [y/N] ').strip().lower() not in ('y','yes'):
            sys.exit('Cancelled before installation.')
        options=None
    if verifier:
        store_password(out/'owner.hash',verifier)
    (out/'features.json').write_text(json.dumps(options))
    (out/'network.json').write_text(json.dumps(config,indent=2)+'\n')
    (out/'admin.json').write_text(json.dumps({'client':client,'port':str(port)}))
    (out/'lan').write_text(lan)


if __name__=='__main__':
    try:
        if sys.argv[1]=='--reset-owner':
            store_password(Path(sys.argv[2]),create_password())
            sys.exit(0)
        pending=Path('/etc/firewalla/setup-pending.json')
        main(Path(sys.argv[1]),sys.argv[2],sys.argv[3]=='clean',
             json.loads(pending.read_text()) if pending.exists() else None)
    except getpass.GetPassWarning:
        sys.exit('Hidden input unavailable. Use an interactive SSH session or local console.')
    except (EOFError,KeyboardInterrupt):
        sys.exit('Cancelled.')
