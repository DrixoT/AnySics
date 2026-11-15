# Design System: AnySics

## 1. Visual Theme & Atmosphere

A vision-first physics instrument for late high school and first-year
university students. The canvas is the interface. It reads like a clean
sheet of graph paper on a lab bench: calm, precise, a little warm, and
inviting enough that a 17-year-old wants to drag a block onto it.

There is almost no text. Controls are glyphs that look like the thing they
create. The only words painted on screen are the wordmark "AnySics", a
single feedback line when the student did something, a one-word tooltip on
hover or focus, and physics notation exactly as it appears in a textbook
(m, θ, μs, μk, g, F, N, f, T, a, mg, numbers with units).

- Density: 3, Art Gallery Airy. One canvas, very few controls.
- Variance: 5, Offset Asymmetric. Rail flush left, primary action
  bottom-centre, contextual controls float next to what they edit.
- Motion: 6, Fluid. Motion carries physics meaning: arrows grow, a bar
  fills, blocks accelerate. Nothing moves for decoration.

Laws applied everywhere:

- Fitts: one 56px primary action per mode in a fixed bottom-centre slot.
  The tool rail is flush with the left edge and the mode switch flush with
  the top edge, so both are edge targets. Contextual controls open where
  the pointer already is. Minimum hit area 44px.
- Hick: top bar has exactly five controls. Six tool glyphs. Eight force
  glyphs in a radial ring. Eight preset thumbnails. No inspector panel, no
  settings page, no nested menus.

## 2. Color Palette & Roles

All colours are CSS variables defined on `:root` (light) and `.dark`
(dark). The Konva canvas reads the same variables at runtime.

### Light

- **Graph Paper** (#F3F4F1) Canvas background
- **Grid Dot** (#DCE0DA) 1px dots every 24px on the canvas only
- **Panel** (#FBFBF9) Top bar, rail, popovers, scrubbers
- **Ink** (#1C1F1D) Primary strokes, bodies, wordmark, values
- **Muted Ink** (#5F6661) Secondary strokes, inactive glyphs
- **Hairline** (#D6DAD3) 1px structural borders

### Dark

- **Night Paper** (#161918) Canvas background
- **Grid Dot** (#262B29)
- **Panel** (#1E2220)
- **Ink** (#ECEEEA)
- **Muted Ink** (#A3A8A4)
- **Hairline** (#2E3331)

### Accent (one only)

- **Cobalt** (#3451C6 light, #8FA3F2 dark) Primary action fill, focus
  rings, selection outline, tool preview, AI-answer marker.

### Force colours (semantic data encoding, used on arrows and their glyphs)

| Force | Symbol | Light | Dark |
|---|---|---|---|
| Gravity | mg | #2B2F2D | #E4E7E2 |
| Normal | N | #1C8C7A | #4FC7B2 |
| Friction | f | #C2552B | #F08A62 |
| Tension | T | #6B7A14 | #B9CB4A |
| Spring | Fs | #8F5E07 | #E3B04B |
| Applied | F | #7E3F8C | #C98AD6 |
| Signal (flags, invalid, errors) | | #C8322B | #F07068 |

Misconception glyphs (motion streaks, wind) use Muted Ink: they are not
real forces and must not borrow a force colour.

Rules: no pure black, no neon glows, no gradients on text, no purple-blue
AI glow. Shadows are tinted from Ink at low alpha.

## 3. Typography Rules

- **Display:** Bricolage Grotesque Variable, weight 700, tracking -0.03em.
  Used only for the wordmark "AnySics" (22px).
- **UI:** Geist Variable, 14px, for the feedback line and tooltips.
- **Notation and values:** Geist Mono Variable with tabular numerals for
  every physics symbol and value: `m 2.0 kg`, `θ 30°`, `μs 0.40`,
  `a 1.42 m/s²`. Symbols in Ink, units in Muted Ink.
- **Banned:** Inter, serif fonts, uppercase eyebrows, any heading or label
  text. All fonts self-hosted via Fontsource.

## 4. Component Stylings

- **Top bar:** 56px tall, Panel fill, hairline bottom border, flush to
  the top edge. Left: wordmark. Centre: mode switch. Right: presets,
  theme, key glyphs. Nothing else.
- **Mode switch:** segmented group of three 44px icon buttons (Build:
  cube with a plus; Exercise: an arrow being drawn; Analyze: a play
  triangle). Active segment in Cobalt fill with Panel-coloured glyph.
- **Tool rail:** 72px wide, Panel fill, flush to the left edge, six 56px
  glyph buttons stacked: block (filled square), surface (horizontal bar
  with hatching; dragging its end handle tilts it into an incline), pulley
  (wheel with axle), rope (curve with two end dots), spring (a wall post
  and the textbook zigzag; a pick tool like the rope), applied force (arrow
  with a small hand at its tail). The glyphs are the same vector shapes the
  canvas draws. The rail exists only in Build: in Exercise and Analyze it
  slides out (width 72 to 0, 280ms expo-out, inert) and the camera eases
  the diagram into the space; it slides back in Build. Dragging a glyph onto
  the canvas shows the real element as a dashed ghost with its snap target.
- **Primary action:** 56px square, 8px radius, Cobalt fill, Panel glyph,
  fixed bottom-centre of the canvas with 24px clearance. Check glyph in
  Exercise, play glyph in Analyze, becomes play (on from a held `t`), replay or retry by state.
  While a run plays it is a real Pause (Phosphor pause glyph, tooltip
  "Pause"), which holds the instant exactly as a scrub does.
- **Scrubber:** 44px tall inline chip next to the selected element: mono
  symbol + mono value + muted unit. Drag horizontally to change, click to
  type. Panel fill, hairline border, Cobalt border when active.
- **Force ring:** eight 44px circular glyph buttons arranged evenly on a
  96px-radius ring around the clicked body. Each glyph is a short arrow in
  its force colour with its symbol in mono beside the head. Motion streaks
  and wind glyphs have no symbol.
- **Flag:** small pennant in Signal colour with a chevron feed-forward.
  A filled pennant at an arrow head marks a drawn arrow that is wrong
  (extra, misdirected, wrong agent, wrong size). An outlined pennant at the
  body marks missing forces, one per body with a `+n` count; its flow is the
  question once, one explanation per missing force, then the overlay.
  Arrow flags go question, explanation, overlay. A step-dot row sits under
  the line. Visited flags turn Muted Ink. On re-check, resolved flags scale
  and fade out. Correct arrows get an 18px Cobalt check badge at the tail.
  Flags never overlap each other, a body or an arrowhead, and the line never
  covers the arrow or body it talks about.
- **Feedback popover:** one line of Geist 14px, max 52ch, Panel fill,
  hairline border, 8px radius, anchored by a small pointer to the canvas
  point it refers to.
- **Tooltip:** one word, Geist 12px, Ink fill with Panel text, appears on
  hover and keyboard focus after 300ms.
- **Preset grid:** popover from the presets glyph, 4 by 2 grid of 120x80
  thumbnails, each a miniature render of its scene. No names.
- **Key gate:** centred card on a blurred canvas: key glyph, masked input
  (`sk-ant-…` placeholder), arrow-right submit button, external-link glyph.
  The one feedback line slot holds a Muted lock-glyph trust line ("The AI
  uses your key, and it stays in this browser.") until a failure replaces
  it in Signal.
- **Selection cluster:** the selected element's scrubbers plus a 44px
  delete button, placed beside it on the side away from its surface and
  clear of ropes and the pulley.
- **Failure lines:** a failed request shows one plain line centred just
  above the primary action, pointing down at it; the action becomes retry.
- **Loaders:** skeleton blocks matching the control's footprint. No
  spinners.

## 5. Canvas Language

- Bodies: Ink-stroked rounded squares (2px stroke, 4px radius) with a
  light Panel fill. The mass value sits inside in mono: `2.0 kg`.
- Surfaces: 3px Ink line with short 45° hatching underneath, the
  textbook ground symbol. Inclines are a filled right triangle with the
  same hatching on the base and a θ arc at the base corner.
- Pulley: circle with axle dot and a short bracket to its mount.
- Rope: 2px Muted Ink line, straight segments over the pulley.
- Spring: a wall post at one end of the block's surface (a 3px Ink line,
  56px tall along the surface normal, with short 45° Hairline hatching on
  the side away from the block), then a 2px Muted Ink zigzag of eight
  half-coils, 9px either side of its axis, from the post to the block's
  near face at the block's centre height. The coils never multiply: they
  spread or bunch as the spring stretches or squeezes (24px at the
  shortest). Its natural length is a 1.5px Muted ruler tick across the
  surface line. `x` is drawn the textbook way, as a dimension: a 1px
  Muted line 84 units above the surface (clear of the block and the post)
  from the natural length to the block's attachment face, with 5-unit end
  ticks, a dashed extension down to the tick and a short one up from the
  block's top corner; on the compressed side when x < 0, and at x = 0 only
  the tick and the value. The signed value `x = 1.00 m` (mono Ink at the
  block's value size and never under 12 screen px at any zoom, on a Paper
  knockout sized from the face's advance) is centred on the span just
  above the line; an open force ring hides the value. In Analyze the line
  follows the swing and the value is a label like the others, at the same
  spot unless an arrow claims it, placed before every other label. `x` is the stretch
  everywhere in a spring scene: the readout, the `x`(t) plot and the time
  slider's value give the same digits. Selected or previewed it turns
  Cobalt (dashed while previewed); `k 10 N/m` is its one scrubber (a new
  spring starts at 10 N/m), and hovering or selecting it shows `m 0 kg`
  just clear of the coil on the side away from the surface. The force it
  exerts, `Fs`, is drawn in the Spring colour; the spring itself never is.
- Force arrows: 3px stroke in force colour, filled triangular head, symbol
  in mono next to the head. Length proportional to magnitude in Analyze.
- AI answer arrows carry a small Cobalt diamond at their tail.
- Reference overlay: same arrows, dashed 6 4, 60% opacity.
- Net-pull gauge: a 240px horizontal track that starts below the lowest
  surface at the driven body's start position and moves to the nearest spot
  the run never sweeps (bodies, arrows, ropes and labels from the first
  frame to the last); it never chases the body. The maximum static friction
  `μsN` is a hatched Friction-colour capacity with a threshold tick; the
  drive `F∥` (the size of the pull along the motion, before friction) fills
  in Ink, at 45% inside the capacity and solid beyond the tick. Static: a lock glyph sits at the tick. Moving:
  the excess pulses once and the motion beat starts from it. Values show on
  hover, focus or tap. The AI's hint is the one feedback line beside or
  under the gauge, never over the primary action.
- Motion diagram: during and after motion, 3px Muted Ink dots with a Panel
  ring mark each body's position at equal time steps (8 over the run), so
  growing gaps show acceleration. A dashed hairline ghost marks the start
  pose. Dots never paint over a body.
- Acceleration: a 44px dashed Cobalt arrow with an open head beside each
  moving body, parallel to its travel, carries the `a` label (the AI's
  claim). Every analyze label keeps clear of arrows, ropes, bodies and the start ghost.
- Velocity: beside each `a` marker, a solid Cobalt arrow with a filled head
  grows with `v = a·t` and reaches the marker's 44px at the end of the run
  (for a spring its length is `v` over the run's top speed, and it grows
  back from the lane's far end while the block swings back);
  `v` and `a` read as one two-line badge, `v` always on top (the pair moves
  as a whole when space is short), both lines one width, each starting with
  a 12px line sample of its arrow. Solid and filled against dashed and
  open, so `v` and `a` differ by shape, not only by colour.
- Action band: in Analyze the bottom 96px of the canvas belong to the
  primary action, the time track and, in its corner, the `g` chip (fixed
  chrome, not a canvas label). The camera frames the scene above the band,
  a falling body stops above it, and no other label, gauge or hint enters,
  even when the layout is crowded.
- Time track: for an answer that moves, a 6px rail on the primary action's
  baseline, always to its right, starting by the button. The thumb is a
  100px Panel chip, 44px tall, reading `t = 0.64 s` in mono, with a grip of
  two hairlines at each edge; under reduced motion a soft accent tint and
  border mark it at `t = 0` until time first moves. Its 2px accent outline
  is reserved for keyboard focus. The rail fills in Cobalt up to the
  thumb's centre and carries a tick, seated on its top edge, for each of
  the eight equal time steps. It travels with the playback; dragging it,
  pressing the rail or using the arrow keys pauses and sets `t`. Held part
  way through, the primary action is Play and runs the motion on from `t`
  (under reduced motion it steps `t` to the next equal-time instant); at
  the end it is Replay. A static answer has no track.
- Motion graphs: a 216 by 188 Panel card in the first free canvas corner
  (top right first) with `x`(t) in Ink over `v`(t) in Cobalt on one time
  axis. Each plot's header reads its value at the cursor (`x = 0.49 m`,
  `v = 1.68 m/s`), the same numbers as the body label and the slider, and
  the `x` header starts with the trail's equal-time dot; the
  end values are small Muted scale marks at the top of each axis and under
  the t-axis's end. Curves are solid up to `t` and dashed after it (the
  dashed future at 3:1 or more against Panel), one full-strength Cobalt
  cursor runs through both with an 8px grab handle 4px below the t-axis, and the equal-time dots repeat on the `x` curve. Dragging
  anywhere on the card scrubs `t`. With no corner clear of the scene the
  card is not shown. Bodies, thumb, readouts and both cursors read one
  rounded clock. For a spring `x`(t) is the stretch, starting at its
  release value and swinging about the equilibrium, with `x = 0` (the
  natural length) as its time axis when in range; `v = dx/dt` in the same
  sign swings through its own zero axis; the scale marks read each plot's
  top value at the right, where a settling curve leaves room.
- Values on demand: hovering, focusing or tapping an AI arrow shows one
  chip (`N 17.0 N`: symbol in its force colour, value in Ink, unit Muted).
- `g 9.8 m/s²` sits in the bottom-left corner of the canvas in Muted Ink.

## 6. Layout Principles

- Shell: top bar 56px, rail 72px, canvas fills the rest. 1280 and 768 are
  real layouts; at 768 the rail glyphs shrink to 48px visual (still 44px
  hit). Below 640px a single centred laptop glyph and one feedback line
  replace the app.
- Shape lock: 8px radius on controls and popovers, 12px on the key card,
  circles only for the force ring. No pills.
- Spacing scale: 4, 8, 12, 16, 24, 32.

## 7. Motion & Interaction

- Easing: exponential ease-out `cubic-bezier(0.16, 1, 0.3, 1)`, 180ms for
  UI, 400ms for arrow growth. Tokens: `--ease-out-expo`, `--dur-ui`,
  `--dur-arrow`, `--dur-rail` (280ms).
- Camera: the diagram eases to a new framing over 320ms (preset load,
  added element, rail slide, entering or leaving Analyze, resize) and holds
  still while a drag or scrub is in progress.
- Mode switch: the Cobalt indicator slides between segments; mode overlays
  fade in over 150ms; the diagram only moves with the camera ease above
  (the rail slide, and the action band in Analyze). Theme changes crossfade
  the whole page (View Transitions) in 200ms.
- Direct manipulation: a block on a surface slides along it while dragged;
  ropes, blocks and the incline stay attached during every drag; a free
  block shows its snap target in Cobalt before release. One drag or scrub
  is one undo step. Invalid placements show a Signal ghost and the reason.
- Tool placement: scale-in from 0.92 with 140ms.
- Analyze beats: arrows grow from body centres with 80ms stagger, then the
  net-pull bar fills over 500ms, then bodies move with x = ½at² in real
  time until their scene-defined travel ends (2s at most). A released
  spring instead swings about the centre the AI's own `a` implies
  (`x_eq = x0 + a·m/k`, `ω = √(k/m)`), each half-swing narrowed by the AI's
  kinetic friction, until the spring can no longer beat its `μsN`
  (6s at most). A swing that would carry the block past its surface's end
  or squeeze the spring below its shortest length ends the run where the
  block meets that limit: from there it is still, and the plots end there.
  Every arrow and number shows the instant on screen: `Fs` follows the
  stretch and flips across the tick, `f` opposes the motion under way (or
  about to start at a turning point, so the arrows always add up to m·a)
  and holds the block statically at rest, and the `a` marker and badge
  follow the swing, gone and `a = 0.00 m/s²` at rest. `N` and `mg` do not
  change. A spring run's arrows share one scale for the whole run (its
  largest force is 96 units long, a nonzero force at least 14), so `Fs`
  visibly grows and shrinks; a shorter arrow on the same line draws on top.
  Two arrows on one body that share a line of action and a direction
  (friction along a squeezed spring's push near a turning point) are
  spread 14 units apart across that line (a head plus its stroke), so neither head touches the other shaft.
  An arrow shorter than its label keeps the label just beyond its head,
  lifted off the line on the side away from the surface (past the coil).
  The net-pull gauge is live for a spring run too: `F∥` is the pull along
  the surface at the shown instant (spring, gravity's component and any
  push, before friction) against the same `μsN`, on a scale held for the
  whole run so the capacity never jumps; the excess pulses only at
  release, and at the final rest the pull sits inside the capacity with
  the lock glyph. The feedback line is the AI's sentence at release and
  during the swing; at the final rest it becomes one sentence on why the
  block stopped, from the run's own numbers (`At x = -0.02 m the spring's
  0.2 N push is under friction's 1.5 N limit, so the block stops.`, pull
  when stretched, push when squeezed), or names the post or surface end
  that stopped it. Scrubbing time shows the same frame the playback would.
- Buttons: `translateY(-1px)` press, 120ms.
- `prefers-reduced-motion`: no growth, no fill animation, no autoplay; the
  answer rests at `t = 0` with a ghost outline at the end position, and the
  student moves time by hand on the track or the graphs. The primary action
  is Play while `t` is before the end: each press steps `t` to the next of
  the eight equal-time instants, with no animation. At the end it is Replay,
  back to `t = 0`. The preference is read when the answer arrives; turning
  it on mid-run stops the motion and holds it at the current `t`.

## 8. Anti-Patterns (Banned)

No labels, headings, section titles, helper text or empty-state copy. No
emojis. No Inter. No pure black. No neon or outer glows. No gradient text.
No em-dashes or en-dashes in any string. No three equal cards. No
decorative dots. No spinners. No eyebrows. No pills. No hand-drawn
illustration; geometry only. No icon other than Phosphor for chrome and the
two authored glyph sets (tools and forces).
