#!/bin/bash
# Build the pinned GPL source outside the live router tree.
set -euo pipefail
rev=5a49ad83f12e8d3610b5e2a5fb742d6f69a7fad0
sha=77c1bc74d59ca824fedca8881a04993a3a382996bcd943e354ae78aad5fcd9bf
apt-get update
apt-get install -y --no-install-recommends build-essential libssl-dev libhiredis-dev libtre-dev pkg-config
dir=$(mktemp -d /var/tmp/firewalla-build.XXXXXXXX)
trap 'rm -rf -- "$dir"' EXIT
cd "$dir"
curl -qfsSL --proto '=https' --retry 3 "https://codeload.github.com/firewalla/dnsmasq/tar.gz/$rev" -o source.tgz
echo "$sha  source.tgz" | sha256sum -c -
chmod 711 .
install -d -o nobody -m 700 build
runuser -u nobody -- tar xzf source.tgz -C build --strip-components=1
cd build
# Use distribution libraries and generic Linux build options.
sed -i 's| ../lib/$(LIBHIREDIS) ../lib/$(LIBTRE)||' Makefile
sed -i 's/inet_pton(AF_INET, \&ip_address,/inet_pton(AF_INET, ip_address,/;s/inet_pton(AF_INET, \&ip,/inet_pton(AF_INET, ip,/;6154,6156c\    die(_("min-cache-ttl exceeds max-cache-ttl"), NULL, EC_BADCONF);' src/option.c
# The fork uses pthread mutexes without including their declarations.
sed -i '2i\
#include <pthread.h>
s/static pthread_mutex_t lock;/static pthread_mutex_t lock = PTHREAD_MUTEX_INITIALIZER;/' src/redis-match.c
grep -qx '#include <pthread.h>' src/redis-match.c
# Keep ACL data separate from the appliance Redis and bind wire data as arguments.
sed -i 's@redisConnectWithTimeout("127.0.0.1", 6379,@redisConnectUnixWithTimeout("/run/firewalla-dns-native/redis.sock",@;s@redisReply \*r = __send_redis_command("SISMEMBER %s %s", setName, target);@redisContext *ctx = __get_redis_context(); redisReply *r = ctx ? redisCommand(ctx, "SISMEMBER %s %s", setName, target) : NULL;@' src/redis-match.c
grep -q redisConnectUnixWithTimeout src/redis-match.c
grep -q 'redisCommand(ctx, "SISMEMBER' src/redis-match.c
echo '(v2.83-firewalla-5a49ad8)' > VERSION
runuser -u nobody -- make -s -j2 COPTS=-DHAVE_IPV6 CFLAGS='-O2 -std=gnu11 -pthread -Werror=implicit-function-declaration -fstack-protector-strong' LIBS='-lcrypto -lm -ldl -lhiredis -ltre -pthread'
runuser -u nobody -- src/dnsmasq --test --conf-file=/dev/null
install -m 755 src/dnsmasq /opt/firewalla/bin/dnsmasq-firewalla.new
mv -f /opt/firewalla/bin/dnsmasq-firewalla{.new,}
