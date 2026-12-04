#!/bin/sh
# Pull one station, re-encode to 32 kbit/s mono HE-AAC v1 (AAC+) with libfdk_aac
# (included in linuxserver/ffmpeg; FFmpeg's built-in aac encoder has no HE profile), push to Icecast.
# Restarts itself with back-off when the station drops (stations do drop).
set -u
delay=2
while true; do
  ffmpeg -hide_banner -loglevel warning \
    -reconnect 1 -reconnect_streamed 1 -reconnect_delay_max 30 -rw_timeout 15000000 \
    -i "$SOURCE_URL" \
    -vn -ac 1 -ar 44100 -af "highpass=f=60,lowpass=f=12000,dynaudnorm=f=250:g=15" \
    -c:a libfdk_aac -profile:a aac_he -b:a 32k \
    -content_type audio/aac -f adts \
    "icecast://source:${ICECAST_SOURCE_PASSWORD}@icecast:8000${MOUNT}"
  echo "relay for ${MOUNT} stopped; retrying in ${delay}s" >&2
  sleep "$delay"
  delay=$(( delay < 60 ? delay * 2 : 60 ))
done
