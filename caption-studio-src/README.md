# Caption Studio (source)

Live: https://codesxtalha.github.io/Projects/caption-studio.html
Voiceover + image + Urdu script (one caption per line) -> auto-timed captions -> MP4, all inside the browser.

Rebuild after editing: `python3 unpack.py` (once, recovers `assets/` from the built file), then `python3 build.py`.

## Licences of what is embedded
CavaAlign v1 speech model (cava-reader/cavaalign-v1): AGPL-3.0. onnxruntime-web 1.22.0: MIT.
Mediabunny 1.66.8 and @mediabunny/aac-encoder 1.66.8: MPL-2.0 (the encoder contains FFmpeg libavcodec, LGPL-2.1).
Font: Jameel Noori Nastaleeq (subset). The app's own source is in this folder.
