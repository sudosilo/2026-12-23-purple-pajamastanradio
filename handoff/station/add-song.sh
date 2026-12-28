# ORANGE PHONE EDIT: runs on the server. Puts one uploaded mix on the station, then its layers, and takes an old one off.
# add-song.sh song "Title" file.mp3 md5 "Old File.mp3"    add-song.sh layers "Title" file.zip md5
S=/srv/music/layers; D=/var/lib/station; W=$(systemctl show station -p WorkingDirectory --value); sum(){ md5sum < "$1" 2>/dev/null | cut -c1-32; }
has(){ T="$1" L=$D/library.json node -e 'const l=Object.values(JSON.parse(require("fs").readFileSync(process.env.L)));process.exit(l.some(x=>x.kind==="song"&&x.title===process.env.T)?0:1)'; }
if [ "$1" = song ]; then
  if ! has "$2"; then [ "$(sum "$S/$3")" = "$4" ] || { echo "DAMAGED $3"; exit 1; }; install -o station -g station -m 640 "$S/$3" "$D/song/$3"; for i in $(seq 48); do has "$2" && break; sleep 5; done; fi
  has "$2" || { echo "NOT TAKEN YET $2"; exit 1; }; echo "ON $2"; rm -f "$S/$3"
  [ -z "$5" ] || { echo "$5" >> $D/takeoff.txt; chown station:station $D/takeoff.txt; echo "OLD ONE COMES OFF WITHIN A MINUTE $5"; }
fi
if [ "$1" = layers ]; then
  exec > $S/add-song.log 2>&1; exec 9> $S/.updates.lock; flock -n 9 || { echo 'WAITING for other layers to finish'; flock 9; }
  echo "$2=$3=$4" > $S/one-$$.txt; node $W/handoff/station/cut-layers.mjs $W $D $S/one-$$.txt < /dev/null; rm -f $S/one-$$.txt; grep -qE '^LAYERS (ALREADY )?ON' $S/add-song.log && rm -f "$S/$3"; df -h $D | tail -1; echo END
fi
