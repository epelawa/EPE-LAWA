# EPE LAWA — Launch video (Android)

`epelawa-launch-android.mp4` — the app-launch promo: **1080×1920 (9:16), 30 seconds, 30 fps, H.264 + AAC stereo sound design**.

## What's in it

| Time | Scene | Motion / VFX | Sound |
|---|---|---|---|
| 0.0–3.2 | Title: app icon lands + "EPE LAWA" | ease-out-back zoom, icon tilt-in, breathing glow, gold shadow | whoosh → boom → chime |
| 3.2–8.2 | News: phone mock with breaking banner + 3 story cards | Ken-Burns drift, staggered card pops, "Saved for offline" chips | riser + pops per card |
| 8.2–13.4 | Map AI: route draws across Epe Division to Odogbo Market | route draw-on, pulsing origin dot, pin drop, ETA card with START | radio sweep + double tick |
| 13.4–18.4 | Chats: group conversation with photo message | bubbles pop in, single→double blue read-tick, typing dots | pops + tick |
| 18.4–22.6 | Radio: ON AIR pill, live waveform, Up next card | blinking live dot, animated bars, boom | radio sweep → boom |
| 22.6–27.4 | CTA: Google Play badge + epelawa.com | 150-piece confetti burst, badge pop | whoosh → major chord + shimmer |
| 27.4–30.0 | Outro: icon + brand + URL | glow fade | closing chime |

Global grade: vignette + animated film grain; every element animated per-frame (no static assets except the app icon and the brand font).

## Regenerating

The whole video is code — no editor project, no stock assets:

```bash
# 1. Render frames (900 files, ~2 min)
python3 scripts/launch-video/generate_launch_video.py --frames 0 900 --outdir /tmp/launch_frames

# 2. Soundtrack (numpy-synthesised whooshes, booms, chimes, riser, chord)
python3 scripts/launch-video/generate_launch_video.py --audio /tmp/launch_frames/soundtrack.wav

# 3. Encode + mux (needs an ffmpeg binary; falls back to the imageio-ffmpeg one)
python3 scripts/launch-video/generate_launch_video.py --encode /tmp/launch_frames \
  marketing/launch-video/epelawa-launch-android.mp4 /tmp/launch_frames/soundtrack.wav
```

Requires: `pip install pillow numpy imageio-ffmpeg`. Edit `SCENES`, the per-scene renderers, or the `EVENTS` cue list in `scripts/launch-video/generate_launch_video.py` to change copy, timing, or sound.

`epelawa-launch-poster.jpg` is the CTA frame — usable as the social thumbnail.
