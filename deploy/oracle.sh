#!/usr/bin/env bash
# PURPLE EDIT: run this in Oracle Cloud Shell. It makes one free server and sets it up as the station's reservoir. It never asks for anything paid. Safe to run again.
set -uo pipefail
NAME=pajama-reservoir; RAW=https://raw.githubusercontent.com/sudosilo/2026-12-23-purple-pajamastanradio/main/deploy/reservoir.sh
stop() { echo; echo "STOP: $*"; exit 1; }
command -v oci >/dev/null || stop "this has to run in Oracle Cloud Shell"; T="${OCI_TENANCY:-}"; [ -n "$T" ] || stop "this has to run in Oracle Cloud Shell"
ok() { [ -n "${1:-}" ] && [ "$1" != null ] && [ "$1" != None ]; }
HOME_R="$(oci iam region-subscription list --query 'data[?"is-home-region"]|[0]."region-name"' --raw-output 2>/dev/null)"; ok "$HOME_R" || stop "Oracle would not say which region is home"
o() { oci --region "$HOME_R" "$@"; }; echo "Region: $HOME_R"
find_it() { o compute instance list -c "$T" --display-name $NAME --all --query 'data[?"lifecycle-state"!=`TERMINATED` && "lifecycle-state"!=`TERMINATING`]|[0].id' --raw-output 2>/dev/null; }
ID="$(find_it)"
if ok "$ID"; then echo "The server is already there"; else
  USED="$(o compute instance list -c "$T" --all --query 'data[?"lifecycle-state"!=`TERMINATED` && "lifecycle-state"!=`TERMINATING`].{s:shape,o:"shape-config".ocpus}' 2>/dev/null | python3 -c 'import json,sys
t=sys.stdin.read().strip(); d=json.loads(t) if t else []
print(int(sum(x["o"] or 0 for x in d if "A1" in x["s"])), sum("E2.1.Micro" in x["s"] for x in d))')"; read -r A1 MICRO <<< "${USED:-0 0}"
  echo "Making the network"
  V="$(o network vcn list -c "$T" --display-name $NAME --query 'data[0].id' --raw-output 2>/dev/null)"; ok "$V" || V="$(o network vcn create -c "$T" --display-name $NAME --cidr-block 10.77.0.0/16 --dns-label reservoir --wait-for-state AVAILABLE --query data.id --raw-output 2>/dev/null)"; ok "$V" || stop "the network was refused. If the account is brand new, wait ten minutes and run this again"
  G="$(o network internet-gateway list -c "$T" --vcn-id "$V" --query 'data[0].id' --raw-output 2>/dev/null)"; ok "$G" || G="$(o network internet-gateway create -c "$T" --vcn-id "$V" --is-enabled true --display-name $NAME --wait-for-state AVAILABLE --query data.id --raw-output 2>/dev/null)"; ok "$G" || stop "the internet gateway was refused"
  RT="$(o network vcn get --vcn-id "$V" --query 'data."default-route-table-id"' --raw-output)"; SL="$(o network vcn get --vcn-id "$V" --query 'data."default-security-list-id"' --raw-output)"
  o network route-table update --rt-id "$RT" --force --route-rules "[{\"destination\":\"0.0.0.0/0\",\"destinationType\":\"CIDR_BLOCK\",\"networkEntityId\":\"$G\"}]" >/dev/null || stop "the route was refused"
  R=""; for p in 22 80 443; do R="$R${R:+,}{\"protocol\":\"6\",\"source\":\"0.0.0.0/0\",\"tcpOptions\":{\"destinationPortRange\":{\"min\":$p,\"max\":$p}}}"; done
  o network security-list update --security-list-id "$SL" --force --ingress-security-rules "[$R]" --egress-security-rules '[{"protocol":"all","destination":"0.0.0.0/0"}]' >/dev/null || stop "the open ports were refused"
  S="$(o network subnet list -c "$T" --vcn-id "$V" --query 'data[0].id' --raw-output 2>/dev/null)"; ok "$S" || S="$(o network subnet create -c "$T" --vcn-id "$V" --display-name $NAME --cidr-block 10.77.0.0/24 --dns-label main --wait-for-state AVAILABLE --query data.id --raw-output 2>/dev/null)"; ok "$S" || stop "the subnet was refused"
  [ -f ~/.ssh/reservoir ] || { mkdir -p ~/.ssh; ssh-keygen -q -t ed25519 -N '' -f ~/.ssh/reservoir; }
  printf '#!/bin/bash\nfor i in $(seq 30); do curl -fsSL %s -o /root/reservoir.sh && break; sleep 10; done\nbash /root/reservoir.sh > /var/log/reservoir-setup.log 2>&1\n' "$RAW" > /tmp/reservoir-start.sh
  mapfile -t ADS < <(o iam availability-domain list -c "$T" --query 'data[].name' --output json | python3 -c 'import json,sys
for x in json.load(sys.stdin): print(x)'); [ ${#ADS[@]} -gt 0 ] || stop "Oracle listed no places to put a server"
  image() { o compute image list -c "$T" --operating-system "Canonical Ubuntu" --operating-system-version 24.04 --shape "$1" --sort-by TIMECREATED --sort-order DESC --query 'data[0].id' --raw-output 2>/dev/null; }
  try() { # shape, place
    local img x=(); img="$(image "$1")"; ok "$img" || return 1; [ "$1" = VM.Standard.A1.Flex ] && x=(--shape-config '{"ocpus":1,"memoryInGBs":2}')
    o --no-retry compute instance launch -c "$T" --availability-domain "$2" --display-name $NAME --shape "$1" "${x[@]}" --image-id "$img" --subnet-id "$S" --assign-public-ip true --ssh-authorized-keys-file ~/.ssh/reservoir.pub --user-data-file /tmp/reservoir-start.sh --query data.id --raw-output 2>/tmp/reservoir-err; }
  if [ "${A1:-0}" -lt 2 ]; then for n in 1 2 3; do for ad in "${ADS[@]}"; do echo "Asking for the big free server in $ad"; ID="$(try VM.Standard.A1.Flex "$ad")" && ok "$ID" && break 2; ID=""; grep -qiE 'capacity|TooManyRequests|429' /tmp/reservoir-err || break 2; done; [ $n = 3 ] || sleep 20; done; fi
  if ! ok "$ID" && [ "${MICRO:-0}" -lt 2 ]; then echo "The big one is taken right now, so asking for the small free one"; for ad in "${ADS[@]}"; do ID="$(try VM.Standard.E2.1.Micro "$ad")" && ok "$ID" && break; ID=""; done; fi
  ok "$ID" || { grep -oE '"message": "[^"]*"' /tmp/reservoir-err 2>/dev/null | head -1; [ -s /tmp/reservoir-err ] && ! grep -qiE 'capacity|TooManyRequests|429' /tmp/reservoir-err && stop "Oracle turned it down for the reason above. Nothing was charged"; stop "Oracle has no free server open right now. Nothing was charged. Run this same command again later"; }
fi
echo "Server found. Waiting for it to wake up"; for i in $(seq 60); do ST="$(o compute instance get --instance-id "$ID" --query 'data."lifecycle-state"' --raw-output 2>/dev/null)"; [ "$ST" = RUNNING ] && break; sleep 5; done; [ "$ST" = RUNNING ] || stop "the server is $ST. Run this again in a few minutes"
IP=""; for i in $(seq 24); do IP="$(o compute instance list-vnics --instance-id "$ID" --query 'data[0]."public-ip"' --raw-output 2>/dev/null)"; ok "$IP" && break; sleep 5; done; ok "$IP" || stop "the server has no public address yet. Run this again"
H="radio.${IP//./-}.sslip.io"; NEXT="Now open the station admin page, tap Servers, and tap Allow next to that address"
# Oracle keeps new Cloud Shells off the public internet, so it may not be able to look. The server itself can.
curl -fsS -m 6 -o /dev/null https://github.com 2>/dev/null || { echo; echo "RESERVOIR IS BEING BUILT: $H"; echo "It installs itself in about ten minutes. $NEXT"; exit 0; }
echo "Address: $H"; echo "It is installing itself. This takes up to ten minutes"
for ((i=0;i<80;i++)); do A="$(curl -fsS -m 8 "https://$H/health" 2>/dev/null)"; [[ "$A" == *'"ok":true'* ]] && { echo; echo "RESERVOIR IS UP: $H"; echo "$NEXT"; exit 0; }; printf .; sleep 10; done
stop "the server is on but not answering yet. Run this same command again in ten minutes, it picks up where it left off"
