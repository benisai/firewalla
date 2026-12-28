# Passive single-worker subset of platform/gold/hooks/before_bro/local.bro.
# No appliance paths, external lookups, packet sampling or duplicate early writes.
@load tuning/json-logs
@load base/protocols/dns
@load base/protocols/http
@load base/protocols/ssl
@load policy/protocols/conn/mac-logging
@load ./hooks/bro-long-connection
@load ./hooks/bro-heartbeat
@load ./hooks/well-known-server-ports
@load ./hooks/dns-mac-logging.zeek
@load ./hooks/vlan-logging.zeek

redef ignore_checksums = T;
redef udp_inactivity_timeout = 3 min;
redef Log::default_rotation_interval = 15 min;

event zeek_init() &priority=-10
    {
    Log::set_buf(Heartbeat::LOG, F);
    Log::set_buf(Conn::LOG, F);
    Log::set_buf(LongConnection::LOG, F);
    Log::set_buf(DNS::LOG, F);
    Log::set_buf(HTTP::LOG, F);
    Log::set_buf(SSL::LOG, F);
    }
