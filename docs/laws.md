# Laws in AnySics

Each feature puts one physics law on the canvas and is shaped by named HCI laws. Everything a feature shows in
Analyze comes from the AI's answer, never from the solver's reference, so a wrong answer looks wrong.

| Feature | Physics law | HCI laws | How the design applies them | Files |
|---|---|---|---|---|
| Time scrubber with linked x(t) and v(t) graphs (Analyze) | Uniformly accelerated motion from rest: `v = a·t`, `x = ½·a·t²`, with the AI's `a` | Fitts, Doherty threshold, direct manipulation, Gestalt common fate, Hick | Fitts: the 44 px thumb sits on the primary action's baseline right beside it, in a bottom band the scene never enters, with a rail over four thumbs long at 1280, and the graph card is a second, larger target for the same `t`. Doherty: scrubbing is computed in the browser (no network) and holds 60 fps. Direct manipulation: time is dragged, not typed, and every frame is reversible. Common fate: the bodies, the `v` arrows, the thumb and both graph cursors move as one. Hick: one continuous control and no new buttons. | `frontend/src/analyze/timeline.ts`, `frontend/src/analyze/TimeControls.tsx`, `frontend/src/analyze/useAnalyzeScene.ts`, `frontend/src/analyze/Playback.tsx`, `frontend/src/analyze/AnalyzeLayer.tsx`, `frontend/src/analyze/labels.ts`, `frontend/src/canvas/camera.ts` |
