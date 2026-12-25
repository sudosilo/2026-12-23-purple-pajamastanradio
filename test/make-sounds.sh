#!/usr/bin/env bash
# Makes the fake songs, voice and ad that the tests use.
set -e; mkdir -p "$(dirname "$0")/fx"; cd "$(dirname "$0")/fx"
for i in 1 2 3 4 5; do ffmpeg -v error -y -f lavfi -i "sine=f=$((180+i*40)):d=30:r=44100" -f lavfi -i "anullsrc=d=2" -filter_complex "[0]volume=$((i*3-3))dB[a];[a][1:a]concat=n=2:v=0:a=1" -ac 2 -b:a 192k -metadata title="Test Song $i" "song $i.mp3"; done
ffmpeg -v error -y -f lavfi -i "sine=f=2500:d=6" -b:a 128k voice.mp3; ffmpeg -v error -y -f lavfi -i "sine=f=5000:d=4" -b:a 128k ad.mp3
