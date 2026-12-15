# Skunkie 3D model

A rigged, animated 3D model of Skunkie, the robot-skunk mascot, built with free tools from the approved front render (`skunkie-front.png`). The body parts are placed from that render's pixel positions, and the head is shaped from its silhouette and wears its face markings.

| File | What it is |
| --- | --- |
| `skunkie.glb` | Source export from Blender (glTF 2.0, about 1.4 MB, face texture embedded). Use this for editing or other tools. |
| `skunkie-web.glb` | Web build: quantized with glTF-Transform (about 0.8 MB). Loads in three.js with no extra decoder. Used on skunkworksau.com. |
| `skunkie-poster.webp` | Rendered still (576×768, transparent) for loading states and no-WebGL fallbacks. |
| `build_skunkie.py` | The Blender script that builds the model, rig and animations. |
| `make_face.py` | Turns `skunkie-front.png` into `skunkie-face.png` (clean, symmetric face markings) and `head-profile.json` (head outline). |
| `skunkie-face.png` | Face markings texture (embedded in `skunkie.glb`). |

**Animations:** `idle` (2 s loop), `wave` (1.4 s), `dance` (1.9 s), `slide` (ladder grip loop), `rocket` (rocket jets loop). The jet pack and flames are on the `jets` bone and are scaled to zero in every clip except `rocket`.

**Rig:** the robot parts are rigid, so each part follows one bone (no skin weights). Bones: `root`, `hips`, `spine`, `neck`, `head`, `jets`, and `upperarm`/`forearm`/`hand`/`thigh`/`shin`/`foot` with `.L`/`.R`, plus `tail1`–`tail3`. About 1 unit tall, facing +Z in glTF (Y up).

## Rebuild

```bash
python3 -m venv .venv && .venv/bin/pip install bpy==5.3.1   # Blender as a Python module (free)
.venv/bin/pip install pillow numpy && .venv/bin/python make_face.py skunkie-front.png
.venv/bin/python build_skunkie.py skunkie.glb
npx @gltf-transform/cli optimize skunkie.glb skunkie-web.glb --compress quantize --palette false --texture-compress false --simplify false
```

The script also opens in the Blender app (Scripting tab) if you want to adjust shapes or poses by hand.

The website uses `skunkie-web.glb` with its texture removed and loads `skunkie-face.png` as a separate image, because its CSP blocks the blob: URLs that embedded GLB images need. Set `EMBED_FACE=0` to build without the embedded image.
