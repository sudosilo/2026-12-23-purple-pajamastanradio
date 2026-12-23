#!/usr/bin/env bash
# Runs on a phone in Termux. Copies the Suno songs in the phone's Download folder to the station.
# Copies only. Skips songs the station already has, and leaves other recordings alone so they never go on air.
set -uo pipefail
FROM="${FROM:-/sdcard/Download}"; HOST="${HOST:-frankenfurter}"; DEST="${DEST:-/var/lib/station}"
ls "$FROM" >/dev/null 2>&1 || { echo "STOP: Termux is not allowed to read the Download folder yet"; exit 1; }
have="$(ssh -n "$HOST" "ls -1 $DEST/song")" || { echo "STOP: could not reach the server"; exit 1; }
T="$(mktemp -d)"; trap 'rm -rf "$T"' EXIT; new=0; old=0; other=0
while IFS= read -r -d '' f; do
  n="$(basename "$f")"
  if ! { head -c 1000000 "$f"; tail -c 200000 "$f"; } 2>/dev/null | tr -d '\000' | grep -aci suno >/dev/null; then other=$((other+1)); echo "not a Suno song, left alone: $n"; continue; fi
  if grep -Fxq -- "$n" <<<"$have"; then old=$((old+1)); continue; fi
  ln -s "$f" "$T/$n" 2>/dev/null && new=$((new+1))
done < <(find -L "$FROM" -maxdepth 3 -type f \( -iname '*.mp3' -o -iname '*.wav' -o -iname '*.m4a' \) -print0)
echo "$new new, $old already there, $other left alone"
[ "$new" -gt 0 ] || { echo "DONE, nothing to send"; exit 0; }
need="$(du -Lsk "$T" | cut -f1)"; free="$(ssh -n "$HOST" "df -Pk $DEST | awk 'NR==2{print \$4}'")"
[ $((free-need)) -gt 5000000 ] || { echo "STOP: that would eat the space saved for other projects"; exit 1; }
echo "sending $((need/1024)) MB"; sent=0; cd "$T"; all=(*)
for ((i=0;i<new;i+=10)); do
  part=("${all[@]:i:10}"); ok=0
  for try in 1 2 3; do
    if tar -chf - -- "${part[@]/#/./}" | ssh "$HOST" "set -e; d=\$(mktemp -d $DEST/.in.XXXXXX); trap 'rm -rf \$d' EXIT; tar -xf - --no-same-owner -C \$d; chown -R station:station \$d; chmod 644 \$d/*; mv -n \$d/* $DEST/song/"; then ok=1; break; fi
    echo "signal dropped, trying again"; sleep 5
  done
  [ $ok = 1 ] || { echo "STOP: sent $sent of $new. Running this again picks up where it left off"; exit 1; }
  sent=$((sent+${#part[@]})); echo "sent $sent of $new"
done
echo "DONE. They go on the air within a couple of minutes"
