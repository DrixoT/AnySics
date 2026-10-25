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
- Hick: top bar has exactly five controls. Five tool glyphs. Seven force
  glyphs in a radial ring. Six preset thumbnails. No inspector panel, no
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
- **Tool rail:** 72px wide, Panel fill, flush to the left edge, five 56px
  glyph buttons stacked: block (filled square), surface (horizontal bar
  with hatching; dragging its end handle tilts it into an incline), pulley
  (wheel with axle), rope (curve with two end dots), applied force (arrow
  with a small hand at its tail). The glyphs are the same vector shapes the
  canvas draws.
- **Primary action:** 56px square, 8px radius, Cobalt fill, Panel glyph,
  fixed bottom-centre of the canvas with 24px clearance. Check glyph in
  Exercise, play glyph in Analyze, becomes replay or retry by state.
- **Scrubber:** 44px tall inline chip next to the selected element: mono
  symbol + mono value + muted unit. Drag horizontally to change, click to
  type. Panel fill, hairline border, Cobalt border when active.
- **Force ring:** seven 44px circular glyph buttons arranged evenly on a
  96px-radius ring around the clicked body. Each glyph is a short arrow in
  its force colour with its symbol in mono beside the head. Motion streaks
  and wind glyphs have no symbol.
- **Flag:** small pennant in Signal colour pinned at an arrow head. A
  chevron feed-forward hints it can be clicked. Clicking advances through
  question, explanation, then dashed reference overlay.
- **Feedback popover:** one line of Geist 14px, max 52ch, Panel fill,
  hairline border, 8px radius, anchored by a small pointer to the canvas
  point it refers to.
- **Tooltip:** one word, Geist 12px, Ink fill with Panel text, appears on
  hover and keyboard focus after 300ms.
- **Preset grid:** popover from the presets glyph, 3 by 2 grid of 120x80
  thumbnails, each a miniature render of its scene. No names.
- **Key gate:** centred card on a blurred canvas: key glyph, masked input,
  arrow-right submit button, external-link glyph. One feedback line slot
  under the input appears only on failure.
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
- Force arrows: 3px stroke in force colour, filled triangular head, symbol
  in mono next to the head. Length proportional to magnitude in Analyze.
- AI answer arrows carry a small Cobalt diamond at their tail.
- Reference overlay: same arrows, dashed 6 4, 60% opacity.
- Net-pull bar: a horizontal track under the surface. Friction capacity
  `f` grows from the left in Friction colour; drive `F` grows in Applied
  colour. When `F` stays inside `f` a lock glyph appears; when it exceeds,
  the excess pulses once.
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
  UI, 400ms for arrow growth.
- Tool placement: scale-in from 0.92 with 140ms.
- Analyze beats: arrows grow from body centres with 80ms stagger, then the
  net-pull bar fills over 500ms, then bodies move with s = ½at² over 2s.
- Buttons: `translateY(-1px)` press, 120ms.
- `prefers-reduced-motion`: no growth, no fill animation; motion shown as
  a ghost outline at the end position plus a displacement arrow.

## 8. Anti-Patterns (Banned)

No labels, headings, section titles, helper text or empty-state copy. No
emojis. No Inter. No pure black. No neon or outer glows. No gradient text.
No em-dashes or en-dashes in any string. No three equal cards. No
decorative dots. No spinners. No eyebrows. No pills. No hand-drawn
illustration; geometry only. No icon other than Phosphor for chrome and the
two authored glyph sets (tools and forces).
