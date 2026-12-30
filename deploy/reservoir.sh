#!/usr/bin/env bash
# PURPLE EDIT: turns a fresh Ubuntu server into a reservoir for the station. Safe to run again.
set -euo pipefail
[ "$(id -u)" = 0 ] || { echo "STOP: this needs root"; exit 1; }
APP=/opt/reservoir; DATA=/var/lib/reservoir; REPO=https://github.com/sudosilo/2026-12-23-purple-pajamastanradio.git
export DEBIAN_FRONTEND=noninteractive; for i in $(seq 20); do apt-get update -qq && apt-get install -y -qq nodejs caddy git curl iptables-persistent >/dev/null && break; [ "$i" = 20 ] && { echo "STOP: the server could not fetch its software"; exit 1; }; sleep 15; done
[ -d "$APP/.git" ] && git -C "$APP" pull -q --ff-only || { rm -rf "$APP"; git clone -q --depth 1 "$REPO" "$APP"; }
id reservoir >/dev/null 2>&1 || useradd --system --home "$DATA" --shell /usr/sbin/nologin reservoir
mkdir -p "$DATA"; chown -R reservoir:reservoir "$DATA"; chmod 750 "$DATA"
# Oracle's Ubuntu ships with web traffic blocked on the server itself
iptables -C INPUT -p tcp -m multiport --dports 80,443 -j ACCEPT 2>/dev/null || { iptables -I INPUT 1 -p tcp -m multiport --dports 80,443 -j ACCEPT; netfilter-persistent save >/dev/null 2>&1 || true; }
IP=""; for i in $(seq 20); do IP="$(curl -4 -fsS -m 8 https://checkip.amazonaws.com 2>/dev/null || curl -4 -fsS -m 8 https://api.ipify.org 2>/dev/null || true)"; IP="${IP//[^0-9.]/}"; [ -n "$IP" ] && break; sleep 5; done; [ -n "$IP" ] || { echo "STOP: no public address"; exit 1; }
HOST="radio.${IP//./-}.sslip.io"
# The tiny free server is held to 50 megabits by Oracle, the Arm one is far wider
SHAPE="$(curl -fsS -m 5 -H 'Authorization: Bearer Oracle' http://169.254.169.254/opc/v2/instance/shape 2>/dev/null || true)"; case "$SHAPE" in *A1.Flex*) MOST=3000;; *) MOST=200;; esac
cat > /etc/systemd/system/reservoir.service <<U
[Unit]
Description=Station reservoir
After=network-online.target
Wants=network-online.target
[Service]
User=reservoir
Environment=PORT=8480
Environment=RESERVOIR_HOST=$HOST
Environment=RESERVOIR_DATA=$DATA
Environment=MOST_LISTENERS=$MOST
ExecStart=$(command -v node) $APP/reservoir/reservoir.js
Restart=always
RestartSec=3
LimitNOFILE=65536
MemoryMax=600M
NoNewPrivileges=true
ProtectSystem=strict
ProtectHome=true
PrivateTmp=true
ReadWritePaths=$DATA
[Install]
WantedBy=multi-user.target
U
printf '%s {\n\treverse_proxy 127.0.0.1:8480 {\n\t\tflush_interval -1\n\t}\n}\n' "$HOST" > /etc/caddy/Caddyfile; caddy validate --config /etc/caddy/Caddyfile --adapter caddyfile >/dev/null 2>&1 || { echo "STOP: Caddy refused the address"; exit 1; }
# Once a night it picks up changes from the repo by itself, and restarts only if its own part changed
cat > /etc/cron.d/reservoir <<C
17 10 * * * root cd $APP && a=\$(git rev-parse HEAD:reservoir) && git pull -q --ff-only && [ "\$a" != "\$(git rev-parse HEAD:reservoir)" ] && systemctl restart reservoir
C
systemctl daemon-reload; systemctl enable -q reservoir caddy; systemctl restart reservoir; systemctl restart caddy; echo "RESERVOIR IS RUNNING at $HOST"
