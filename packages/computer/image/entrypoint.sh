#!/bin/bash
# Closes private networks before anything else runs. A rule that fails ends the computer, so it never runs open.
set -euo pipefail

closed="0.0.0.0/8 10.0.0.0/8 100.64.0.0/10 169.254.0.0/16 172.16.0.0/12 192.168.0.0/16 198.18.0.0/15 224.0.0.0/4 240.0.0.0/4"

iptables -A OUTPUT -o lo -j ACCEPT
iptables -A OUTPUT -m conntrack --ctdir REPLY -j ACCEPT
for range in $closed ${CLOSED_ADDRESSES:-}; do
  iptables -A OUTPUT -d "$range" -j REJECT
done
if [ -e /proc/net/if_inet6 ]; then
  ip6tables -A OUTPUT -o lo -j ACCEPT
  ip6tables -A OUTPUT -m conntrack --ctdir REPLY -j ACCEPT
  ip6tables -A OUTPUT -j REJECT
fi

# Without these two rights, not even sudo can open the network again.
exec setpriv --inh-caps=-all --bounding-set=-net_admin,-net_raw node /opt/runhall/src/server.ts
