#!/usr/bin/env bash
# The firewall's rules on a real kernel (PLAN_FIREWALL.md F5.3), inside throw-away network namespaces only:
#   nwt-srv  the server: Nebula's web port 8443 (the proxy) and MQTT 1883, another program's port 2222
#   nwt-lan  your network   192.168.50.10 · 2001:db8:50::10
#   nwt-inet the internet   203.0.113.7-13 · 2001:db8:99::7, and a web server on :80 for what the server opens
# The scripts are the ones `netwatch` builds (dist/apply/build.js). Nothing outside the namespaces is touched;
# they are deleted on exit. Needs root, nftables, iproute2, curl, python3 and node; run after `pnpm build`.
set -u
cd "$(dirname "$0")/../.."
NS="nwt-srv nwt-lan nwt-inet"
WORK="$(mktemp -d)"
FAILED=0
x() { ip netns exec "$@"; }
cleanup() {
  for p in $(cat "$WORK/pids" 2>/dev/null); do kill "$p" 2>/dev/null; done
  for n in $NS; do ip netns del "$n" 2>/dev/null; done
  rm -rf "$WORK"
}
trap cleanup EXIT
for n in $NS; do ip netns del "$n" 2>/dev/null; done
: > "$WORK/pids"
bg() { "$@" >/dev/null 2>&1 & echo $! >> "$WORK/pids"; }
code() { x "$1" curl -s -o /dev/null -m "${3:-3}" -w '%{http_code}' ${4:-} "$2"; }
from() { code nwt-inet "$1" 2 "--interface 203.0.113.$2"; }
expect() {
  if [ "$2" = "$3" ]; then echo "ok   $1"; else echo "FAIL $1: got $2, expected $3"; FAILED=1; fi
}
apply() { x nwt-srv nft -f "$WORK/$1.nft" || { echo "FAIL could not apply $1"; FAILED=1; }; }

# ---- the scripts, built by netwatch ----------------------------------------------------------------------
node --input-type=module - "$WORK" <<'JS'
import { writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { buildScript, watchScript } from './dist/apply/build.js';
import { FIXED_HOME } from '@nebulahome/geoip';

const out = process.argv[2];
const base = {
  home: [...FIXED_HOME, '192.168.50.0/24', '2001:db8:50::/64'],
  ports: { tcp: [8443, 1883], udp: [] },
  webPorts: [8443],
  nebulaAddresses: [],
  allow: ['203.0.113.13/32'],
  block: [
    { cidr: '203.0.113.8/32', timeoutSeconds: null },
    { cidr: '203.0.113.12/32', timeoutSeconds: 3 },
  ],
  webBlock: [],
  policy: 'everyone',
  countries: [],
};
const full = {
  ...base,
  block: ['203.0.113.8', '203.0.113.9', '203.0.113.10', '203.0.113.11'].map((a) => ({ cidr: `${a}/32`, timeoutSeconds: null })),
};
writeFileSync(join(out, 'everyone.nft'), buildScript(base));
writeFileSync(join(out, 'countries.nft'), buildScript({ ...base, policy: 'countries', countries: ['203.0.113.9/32'] }));
writeFileSync(join(out, 'nobody.nft'), buildScript({ ...base, policy: 'nobody' }));
writeFileSync(join(out, 'full.nft'), buildScript(full).replace('size 65536', 'size 2'));
writeFileSync(join(out, 'off.nft'), watchScript());
JS

# ---- network -----------------------------------------------------------------------------------------------
for n in $NS; do ip netns add "$n"; ip -n "$n" link set lo up; done
ip link add srv-l netns nwt-srv type veth peer name lan-s netns nwt-lan
ip link add srv-w netns nwt-srv type veth peer name inet-s netns nwt-inet
x nwt-srv ip addr add 192.168.50.1/24 dev srv-l
x nwt-srv ip -6 addr add 2001:db8:50::1/64 dev srv-l nodad
x nwt-lan ip addr add 192.168.50.10/24 dev lan-s
x nwt-lan ip -6 addr add 2001:db8:50::10/64 dev lan-s nodad
x nwt-srv ip addr add 203.0.113.1/24 dev srv-w
x nwt-srv ip -6 addr add 2001:db8:99::1/64 dev srv-w
x nwt-inet ip addr add 203.0.113.7/24 dev inet-s
for i in 8 9 10 11 12 13; do x nwt-inet ip addr add "203.0.113.$i/24" dev inet-s; done
x nwt-inet ip -6 addr add 2001:db8:99::7/64 dev inet-s
for p in "nwt-srv srv-l" "nwt-srv srv-w" "nwt-lan lan-s" "nwt-inet inet-s"; do set -- $p; x "$1" ip link set "$2" up; done
x nwt-lan ip route add default via 192.168.50.1
bg x nwt-srv python3 -m http.server 8443 --bind ::
bg x nwt-srv python3 -m http.server 1883 --bind ::
bg x nwt-srv python3 -m http.server 2222 --bind ::
bg x nwt-inet python3 -m http.server 80 --bind ::
sleep 3 # IPv6 duplicate address detection on the internet side, and the servers starting

# ---- everyone, with blocks ---------------------------------------------------------------------------------
apply everyone
expect "your network gets in" "$(code nwt-lan http://192.168.50.1:1883/)" 200
expect "an address of the internet gets in" "$(from http://203.0.113.1:8443/ 7)" 200
expect "a blocked address is dropped" "$(from http://203.0.113.1:8443/ 8)" 000
expect "a blocked address is dropped on MQTT too" "$(from http://203.0.113.1:1883/ 8)" 000
expect "another program's port is not touched" "$(from http://203.0.113.1:2222/ 8)" 200
expect "an answer to what the server opened gets in" "$(code nwt-srv http://203.0.113.8/)" 200
stopped="$(x nwt-srv nft -j list set inet nebulahome stopped4)"
case "$stopped" in *203.0.113.8*) expect "the dropped address is counted" yes yes ;; *) expect "the dropped address is counted" no yes ;; esac
expect "a block with an end holds before it" "$(from http://203.0.113.1:8443/ 12)" 000
sleep 4
expect "a block with an end ends in the kernel" "$(from http://203.0.113.1:8443/ 12)" 200

# ---- a full stopped set still drops (F0) -------------------------------------------------------------------
apply full
for i in 8 9 10 11; do expect "full stopped set: .$i still dropped" "$(from http://203.0.113.1:1883/ "$i")" 000; done

# ---- some countries ----------------------------------------------------------------------------------------
apply countries
expect "countries: an admitted address reaches MQTT" "$(from http://203.0.113.1:1883/ 9)" 200
expect "countries: another one does not" "$(from http://203.0.113.1:1883/ 10)" 000
expect "countries: the web port is left to the api" "$(from http://203.0.113.1:8443/ 10)" 200
expect "countries: an allowed address gets in" "$(from http://203.0.113.1:1883/ 13)" 200

# ---- nobody ------------------------------------------------------------------------------------------------
apply nobody
expect "nobody: the internet does not reach MQTT" "$(from http://203.0.113.1:1883/ 7)" 000
expect "nobody: your network does" "$(code nwt-lan http://192.168.50.1:1883/)" 200
expect "nobody: the server still goes out on IPv4" "$(code nwt-srv http://203.0.113.7/)" 200
expect "nobody: the server still goes out on IPv6" "$(code nwt-srv 'http://[2001:db8:99::7]/' 4)" 200

# ---- FIREWALL_OFF ------------------------------------------------------------------------------------------
apply off
expect "off: a blocked address gets back in" "$(from http://203.0.113.1:8443/ 8)" 200
case "$(x nwt-srv nft list table inet nebulahome)" in *"ct state new counter"*) expect "off: the observation chain stays" yes yes ;; *) expect "off: the observation chain stays" no yes ;; esac

exit "$FAILED"
