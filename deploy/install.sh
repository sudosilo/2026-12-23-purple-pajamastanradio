#!/usr/bin/env bash
# Installs or updates the station on an Ubuntu server that runs Caddy. Safe to run again. Songs and settings stay put.
set -euo pipefail
APP="$(cd "$(dirname "$0")/.." && pwd)"; DATA=/var/lib/station; UNIT=/etc/systemd/system/station.service; CADDY=/etc/caddy/Caddyfile
[ "$(id -u)" = 0 ] || { echo "STOP: this needs root"; exit 1; }
[ -f "$CADDY" ] || { echo "STOP: Caddy is not set up here, nothing was changed"; exit 1; }
need=(); command -v node >/dev/null || need+=(nodejs); command -v ffmpeg >/dev/null || need+=(ffmpeg); [ -f /usr/share/fonts/truetype/dejavu/DejaVuSans-Bold.ttf ] || need+=(fonts-dejavu-core)
if [ ${#need[@]} -gt 0 ]; then apt-get update -qq; DEBIAN_FRONTEND=noninteractive apt-get install -y -qq "${need[@]}" >/dev/null; fi
node -e 'process.exit(+process.versions.node.split(".")[0]>=20?0:1)' || { echo "STOP: Node is older than 20, nothing else was changed"; exit 1; }
id station >/dev/null 2>&1 || useradd --system --home "$DATA" --shell /usr/sbin/nologin station
mkdir -p "$DATA"/{song,promo,dj}
PORT="$(sed -n 's/^Environment=PORT=//p' "$UNIT" 2>/dev/null || true)"
if [ -z "$PORT" ]; then PORT=8470; while ss -ltnH | awk '{print $4}' | grep -q ":$PORT\$"; do PORT=$((PORT+1)); done; fi
PW=""
if [ ! -f "$DATA/auth.json" ]; then
  PW="$(node -p 'require("crypto").randomBytes(9).toString("base64url")')"
  PW="$PW" OUT="$DATA/auth.json" node -e 'const c=require("crypto"),s=c.randomBytes(16).toString("hex");require("fs").writeFileSync(process.env.OUT,JSON.stringify({salt:s,hash:c.scryptSync(process.env.PW,s,32).toString("hex")}),{mode:0o600})'
fi
# BLUE PHONE EDIT: radio spots that ship with the station go on the air on a first install only, so a deleted ad never comes back
[ -n "$PW" ] && [ -d "$APP/promo" ] && cp -n "$APP"/promo/*.mp3 "$DATA/promo/" || true
chown -R station:station "$DATA"; chmod 750 "$DATA"; chmod -R a+rX "$APP"
cat > "$UNIT" <<U
[Unit]
Description=Music station
After=network-online.target
Wants=network-online.target
[Service]
User=station
WorkingDirectory=$APP
Environment=PORT=$PORT
Environment=STATION_DATA=$DATA
ExecStart=$(command -v node) $APP/src/server.js
Restart=always
RestartSec=3
MemoryMax=1200M
NoNewPrivileges=true
ProtectSystem=strict
ProtectHome=true
PrivateTmp=true
ReadWritePaths=$DATA
[Install]
WantedBy=multi-user.target
U
# PURPLE EDIT: use the ElevenLabs key this server already has, if the station has none
if ! grep -qE '"voiceKey": "[^"]' "$DATA/settings.json" 2>/dev/null; then
  K="$( { grep -rhsoE --include='*.env' --include='.env*' '(ELEVENLABS_API_KEY|ELEVEN_LABS_API_KEY|ELEVEN_API_KEY|XI_API_KEY)=.+' /opt /etc/default /root --exclude-dir=node_modules --exclude-dir=venv --exclude-dir=.git; grep -hsoE '(ELEVENLABS_API_KEY|ELEVEN_LABS_API_KEY|ELEVEN_API_KEY|XI_API_KEY)=.+' /etc/systemd/system/*.service /etc/systemd/system/*.service.d/*.conf; } | head -1 | cut -d= -f2- | tr -d "\"' \r" || true)"
  if [ -n "$K" ]; then (umask 077; printf %s "$K" > "$DATA/voicekey.txt"); chown station:station "$DATA/voicekey.txt"; echo "ElevenLabs key: found on this server and given to the station"; else echo "ElevenLabs key: none found on this server"; fi
else echo "ElevenLabs key: the station already has one"; fi
systemctl daemon-reload; systemctl enable -q station; systemctl restart station
# PURPLE EDIT: the vocal stripper for the garbage disposal, if Demucs is on this server. It gets the leftover power only, and gives up its memory before the station would.
VENV=/opt/smash-bender/venv; SP=/opt/stripper/python/bin/python3; WHY=""
# Smash Bender's Python lives inside root's private folder, so the station gets its own readable copy of the program. The big parts stay shared.
if [ -x "$VENV/bin/python" ]; then
  REAL="$(dirname "$(dirname "$(readlink -f "$VENV/bin/python")")")"; LIB="$(ls -d "$VENV"/lib/python3*/site-packages 2>/dev/null | head -1)"
  if [ "$REAL" = /usr ]; then SP="$VENV/bin/python"; elif [ "$(cat /opt/stripper/from 2>/dev/null)" != "$REAL" ]; then rm -rf /opt/stripper; mkdir -p /opt/stripper; cp -a "$REAL" /opt/stripper/python; chown -R root:root /opt/stripper; chmod -R a+rX /opt/stripper; echo "$REAL" > /opt/stripper/from; fi
  mkdir -p "$DATA/torch/hub/checkpoints"; M="$(find /root/.cache /opt /home /var/lib -name '955717e8*.th' -not -path "$DATA/*" 2>/dev/null | head -1 || true)"; [ -z "$M" ] || cp -n "$M" "$DATA/torch/hub/checkpoints/" || true; chown -R station:station "$DATA/torch"
  # One real three second song goes through it before the button is offered
  if [ ! -f "$DATA/.stripper-tested" ]; then T="$(mktemp -d)"; ffmpeg -nostdin -v error -y -f lavfi -i "sine=f=330:d=3" -ac 2 -ar 44100 "$T/in.wav"; chown -R station:station "$T"
    if timeout 600 nice -n 19 runuser -u station -- env HOME="$DATA" PYTHONPATH="$LIB" TORCH_HOME="$DATA/torch" "$SP" -m demucs --two-stems vocals -n htdemucs --segment 7 -j 1 -o "$T" "$T/in.wav" > "$T/log" 2>&1 && [ -s "$T/htdemucs/in/no_vocals.wav" ]; then touch "$DATA/.stripper-tested"; else WHY="$(grep -v '^ *$' "$T/log" | tail -2 | cut -c1-300 || true)"; fi; fi
fi
if [ -f "$DATA/.stripper-tested" ]; then
  cat > /etc/systemd/system/stripper.service <<U
[Unit]
Description=Station vocal stripper
[Service]
User=station
Environment=STATION_DATA=$DATA
Environment=TORCH_HOME=$DATA/torch
Environment=DEMUCS_PY=$SP
Environment=PYTHONPATH=$LIB
ExecStart=$(command -v node) $APP/src/stripper.js
Restart=always
RestartSec=20
Nice=19
CPUWeight=10
IOSchedulingClass=idle
MemoryMax=2600M
OOMScoreAdjust=900
NoNewPrivileges=true
ProtectSystem=strict
ProtectHome=true
PrivateTmp=true
ReadWritePaths=$DATA
[Install]
WantedBy=multi-user.target
U
  systemctl daemon-reload; systemctl enable -q stripper; NEW="$(sha256sum "$APP/src/stripper.js" /etc/systemd/system/stripper.service | sha256sum)"; if [ "$NEW" != "$(cat "$DATA/.stripper" 2>/dev/null)" ] || ! systemctl is-active -q stripper; then systemctl restart stripper; echo "$NEW" > "$DATA/.stripper"; fi; echo "Vocal stripper: tested and running"
else echo "Vocal stripper: OFF. ${WHY:-Demucs is not on this server}"; fi
IP="$(ip -4 route get 1.1.1.1 | sed -n 's/.* src \([0-9.]*\).*/\1/p')"; SITE="station.${IP//./-}.sslip.io"
if ! grep -qF "$SITE" "$CADDY"; then
  cp "$CADDY" "$CADDY.before-station"
  printf '\n%s {\n\treverse_proxy 127.0.0.1:%s {\n\t\tflush_interval -1\n\t}\n}\n' "$SITE" "$PORT" >> "$CADDY"
  if ! caddy validate --config "$CADDY" --adapter caddyfile >/dev/null 2>&1; then cp "$CADDY.before-station" "$CADDY"; echo "STOP: Caddy refused the new address, so its old settings were put back"; exit 1; fi
  systemctl reload caddy
fi
# PURPLE EDIT: ad company code gets its own address, away from the admin pages
SPOT="spot.${IP//./-}.sslip.io"
if ! grep -qF "$SPOT" "$CADDY"; then
  cp "$CADDY" "$CADDY.before-spot"; printf '\n%s {\n\treverse_proxy 127.0.0.1:%s\n}\n' "$SPOT" "$PORT" >> "$CADDY"
  if caddy validate --config "$CADDY" --adapter caddyfile >/dev/null 2>&1; then systemctl reload caddy; else cp "$CADDY.before-spot" "$CADDY"; echo "Caddy refused the ad address, so its old settings were put back"; fi
fi
for i in $(seq 20); do curl -fs "http://127.0.0.1:$PORT/api/now" >/dev/null && break; [ "$i" = 20 ] && { echo "STOP: the station did not start"; journalctl -u station -n 15 --no-pager; exit 1; }; sleep 1; done
for i in $(seq 30); do [ -n "$(find "$DATA/djcheck.json" -newer /etc/systemd/system/station.service 2>/dev/null)" ] && break; sleep 1; done
DJ="$(python3 -c 'import json,sys; d=json.load(open(sys.argv[1])); print("ON, the test line worked" if d.get("ok") else "OFF. "+(d.get("why") or "no answer yet"))' "$DATA/djcheck.json" 2>/dev/null || echo "OFF. No answer yet")"
echo; echo "STATION IS RUNNING"; echo "Listen: $SITE"; echo "Admin: $SITE/admin"; echo "Desk: $SITE/desk"; echo "Ad calendar: $SITE/ads"; echo "Talking DJ: $DJ"
[ -z "$PW" ] || echo "SAVE THIS, station desk password: $PW"
df -h "$DATA" | tail -1; free -h | sed -n 2p; echo DONE
