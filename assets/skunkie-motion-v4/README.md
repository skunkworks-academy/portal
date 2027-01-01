# Skunkie motion v4

More frames in the original rendered style, made from `reference-sheet.png` (the approved front render plus side and three-quarter views from the original atlas) with image models, transparent background, one row of poses per strip.

| Strip | Poses | Made with |
| --- | --- | --- |
| `turn-front.png` | front, 45°, 90°, 135° | GPT Image 2.5 (ElevenLabs) |
| `turn-between.png` | 22.5°, 67.5°, 112.5°, 157.5° (in-betweens, made with `turn-front.png` as a reference) | GPT Image 2.5 (ElevenLabs) |
| `turn-a.png` | earlier 30° turntable; only its back view (180°) is used | GPT Image 2.5 (ElevenLabs) |
| `dance.png` | six-step dance | GPT Image 2.5 (ElevenLabs) |
| `slide.png` | sliding down the ladder (four) | GPT Image 2.6 (vidIQ) |
| `climb.png` | climbing cycle (four) | GPT Image 2.6 (vidIQ) |
| `rocket.png` | rocket boots (four) | GPT Image 2.6 (vidIQ) |

`python scripts/build-skunkie-atlas-v4.py` cuts the figures apart, makes the far side of the sixteen-view turnaround by mirroring the near side, and packs everything into `public/assets/skunkie/skunkie-atlas-v4.webp` (400×640 cells, 8 columns) with `skunkie-atlas-v4.json` listing the frame sets, plus `skunkie-atlas-v4-site.webp` holding only the turnaround and rocket frames. skunkworksau.com plays it with a small WebGL renderer.
