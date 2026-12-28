#!/usr/bin/env bash
# ORANGE PHONE EDIT: settings file in, finished and checked mix out. Run it in the folder that holds the part wavs.
# bash build-mix.sh settings.json "Song Title" version "Melody name" "Soloist name" "Break name" [ending bpm]
set -euo pipefail
T="$(cd "$(dirname "$0")" && pwd)"; J="$1"; TITLE="$2"; V="$3"; N=mix; OUT="$PWD/finished"; mkdir -p "$OUT"
for m in $(python3 -c "import json,sys;print(*json.load(open('$J')))"); do echo "movement $m"; python3 -c "import json;json.dump(json.load(open('$J'))['$m'],open('$m.json','w'))"; python3 "$T/stemmix.py" $m.json $m.wav > $m.log 2>&1 || { tail -5 $m.log; exit 1; }; grep -E "solo fit|minutes" $m.log || true; rm -f /tmp/lay_*.dat; done
python3 "$T/climb.py" $N "$J" ${7:-} | tail -2; rm -f $(python3 -c "import json;print(*[f'{m}.wav '+' '.join(f'{m}_L_{k}.wav' for k in ('drums','bass','mel','wind','brk','air')) for m in json.load(open('$J'))])")
python3 "$T/climbbal.py" $N 3; rm -f ${N}_R_*.npy; python3 "$T/lockmix.py" $N ${N}2 $N.beats.npy; rm -f ${N}_L_*.wav $N.wav
echo "CHECKS"; python3 "$T/hatwalk.py" ${N}2_L_drums.wav ${N}2_L_brk.wav $N.beats.npy > hats.txt; sed -n 1p hats.txt; python3 "$T/chk2.py" ${N}2.wav; B=$(python3 -c "import json;v=list(json.load(open('$J')).values());print(sum(m['bpm'] for m in v)/len(v))"); python3 "$T/beathole.py" ${N}2 $B
I=$(ffmpeg -hide_banner -i ${N}2.wav -af ebur128 -f null - 2>&1 | grep "I:" | tail -1 | awk '{print $2}'); G=$(python3 -c "print(-16-($I))")
ffmpeg -v error -y -i ${N}2.wav -af volume=${G}dB -c:a libmp3lame -b:a 192k -metadata title="$TITLE full mix $V" "$OUT/$TITLE full mix $V.mp3"
Z=$(mktemp -d); i=1; for p in "drums:Drums" "bass:Bass" "mel:$4" "wind:$5" "brk:$6" "air:Atmosphere"; do ffmpeg -v error -y -i ${N}2_L_${p%%:*}.wav -af volume=${G}dB -c:a libmp3lame -b:a 128k "$Z/$i ${p##*:}.mp3"; i=$((i+1)); done
rm -f "$OUT/$TITLE layers $V.zip"; (cd "$Z"; zip -0q "$OUT/$TITLE layers $V.zip" *.mp3); rm -rf "$Z"; python3 "$T/copychk.py" "$OUT/$TITLE full mix $V.mp3" $B; ls -la "$OUT"
