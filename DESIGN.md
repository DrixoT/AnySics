# Design System: AnySics

## 1. Visual Theme & Atmosphere

A vision-first physics instrument for late high school and first-year
university students. The canvas is the interface. It reads like a clean
sheet of graph paper on a lab bench: calm, precise, a little warm, and
inviting enough that a 17-year-old wants to drag a block onto it.

There is little text. Controls are glyphs that look like the thing they
create, each with its name in small type: under the tool glyphs (Block,
Surface, Pulley, Rope, Spring, Push) and beside the mode glyphs (Build,
Exercise, Analyze), so nothing has to be found by hovering. The other words
painted on screen are the wordmark "AnySics", a single feedback line when
the student did something, a short how-to tooltip on hover or focus, the
first-run guide and its help button, the Describe and Sketch buttons and,
once opened, the student's own words or drawing (and Sketch's Pen and Text
tool names) and the notes on what the AI assumed, and
physics notation exactly as it appears in a textbook (m, θ, μs, μk, g, F,
N, f, T, a, mg, numbers with units).

- Density: 3, Art Gallery Airy. One canvas, very few controls.
- Variance: 5, Offset Asymmetric. Rail flush left, primary action
  bottom-centre, contextual controls float next to what they edit.
- Motion: 6, Fluid. Motion carries physics meaning: arrows grow, a bar
  fills, blocks accelerate. Nothing moves for decoration.

Laws applied everywhere:

- Fitts: one action per mode in a fixed bottom-centre slot: Describe and
  Sketch side by side in Build, the 56px primary action in Exercise and Analyze.
  The tool rail is flush with the left edge and the mode switch flush with
  the top edge, so both are edge targets. Contextual controls open where
  the pointer already is. Minimum hit area 44px.
- Hick: the top bar holds the mode switch and four glyph buttons
  (presets, theme, key, help). Eleven tool glyphs in two groups a hairline
  apart (six that build a textbook setup, five that the physics engine
  plays out). Nine glyphs in a radial ring (the forces, two misconceptions and the acceleration). Eight preset thumbnails. No inspector panel, no settings
  page, no nested menus.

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
| Buoyancy | Fb | #2A7AB8 | #72B6EA |
| Drag | Fd | #A8336A | #E57AAA |
| Signal (flags, invalid, errors) | | #C8322B | #F07068 |
| Success (check marks on right arrows) | | #237A33 | #5BC27A |

Misconception glyphs (motion streaks, wind) use Muted Ink: they are not
real forces and must not borrow a force colour. The student's acceleration
arrow (`a`) is Cobalt, dashed, as Analyze's acceleration marker: it is no
force either, so it takes no force colour. Success marks only what a
check found right, with the glyph on it in the same colour as on Cobalt.

### Fluid hues (the canvas wash and the medium picker's swatches only)

| Fluid | Hue | Wash, light | Wash, dark |
|---|---|---|---|
| Air | #7FA7C9 | 8% | 6% |
| Water | #3F8FD0 | 12% | 10% |
| Oil | #C9A227 | 14% | 9% |
| Honey | #D0841A | 20% | 11% |

A vacuum has no hue and no wash. A hue never fills an arrow, a body or text.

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
  theme, key and help glyphs. Nothing else.
- **First-run guide:** on a first visit, and from the help glyph, seven
  cards walk the student through the work in order: welcome, build (the
  rail), presets, Describe (its card sits above the button), Exercise,
  Analyze, help. The screen dims except the
  step's target, which keeps a 2px Cobalt ring; the card (Panel fill, 12px
  radius, 340px, Geist 16px title and 14px body) sits beside it with step
  dots, Back and Next or Done. Escape or the close glyph ends it, and it is
  remembered as seen.
- **Mode switch:** segmented group of three 112px buttons, each a glyph
  and its name in Geist 14px (Build: cube; Exercise: a pencil drawing;
  Analyze: a play triangle). Active segment in Cobalt fill with
  Panel-coloured glyph and name. The tooltip says what the mode is for.
- **Tool rail:** 72px wide, Panel fill, flush to the left edge, eleven
  56px by 60px buttons stacked in two groups with a 40px Hairline between
  them, each a glyph over its name in Geist 11px; the tooltip says how to
  use the tool. The first six build a textbook setup: block (filled square;
  once placed, selecting it offers the shape picker), surface (horizontal
  bar with hatching; dragging its end handle tilts it into an incline, or
  near straight up or down stands it up as a wall; dragged within 16px of
  another surface's end, its start joins it, and its end joins another's
  start the same way), pulley (wheel with axle; once placed, selecting it
  offers its mass M), rope (curve with two end dots; a block clicked twice
  is tied to a post), spring (a zigzag from a post), applied force (arrow
  with a small hand at its tail). The other five are setups the physics
  engine plays out in Analyze: car (a cabin on two wheels; placed driving
  at 5 m/s along its surface, or to the right in the air), pendulum (a
  stand with a ball on a rope; placed 3 m long, pulled out 30° to the
  right, its ball where the pointer is), seesaw (a plank on a fulcrum; a
  10 m plank pivoted in its middle), dominoes (a row on end, the first
  tipping; six on the nearest surface that holds them, fewer on a short
  one) and bricks (a wall in courses; three long and four high). Dominoes
  and bricks stand only on a surface that is not a wall or a seesaw and no
  steeper than 30°, at the nearest place clear of what stands there. The
  glyphs are the same vector shapes the canvas draws. The rail exists only
  in Build: in Exercise and Analyze it slides out (width 72 to 0, 280ms
  expo-out, inert) and the camera eases the diagram into the space; it
  slides back in Build. Dragging a glyph onto the canvas shows the real
  element as a dashed ghost with its snap target; where it cannot go (a
  fifth body, dominoes in the air) the ghost is Signal, nothing is placed
  and the feedback line says why.
- **Medium picker:** the rail's third group, under another 40px Hairline:
  one button of the same size, a glyph of a tank with a wave line and a
  sunk box over the name of the fluid the scene is in (Vacuum, Air, Water,
  Oil, Honey). It opens a 224px Panel popover to its right, aligned to its
  bottom: a vertical segmented list of the five, each a 44px row with a
  16px swatch in the fluid's hue (4px radius, Hairline border), its name in
  Geist 14px and its density in mono at the right (`ρ 998 kg/m³`), the
  current one in Cobalt. Each row's tooltip says what the fluid does to
  the bodies; the tooltips wait until the pointer or a key moves in the
  list. A choice closes the list and is one undo step. The whole scene is
  in one fluid; a new scene is in a vacuum.
- **Primary action:** 56px square, 8px radius, Cobalt fill, Panel glyph,
  fixed bottom-centre of the canvas with 24px clearance. Check glyph in
  Exercise, play glyph in Analyze, becomes replay or retry by state.
- **Scrubber:** 60px tall chip, 144px wide, next to the selected element.
  Its first line is mono symbol + mono value + muted unit (a value from
  1000 up shows whole: `m 25000 kg`); under it is its own line: a 2px
  Hairline track with a 2px Cobalt run from zero (or from its least) to
  the value, an 8 by 12 Cobalt handle (2px radius, Panel edge) at the
  value, and the least and the most it may take at its two ends in mono
  10px Muted Ink (`0.1` and `100000`). Drag the chip horizontally to nudge
  it a step at a time, click it to type, or press or drag anywhere along
  the line to jump there (one undo step); PageUp and PageDown move a tenth
  of the line, Home and End go to its ends. A mass, a volume, a push and a
  stiffness span powers of ten, so their line gives each power of ten the
  same room, and a drag along it lands on two significant figures. Panel
  fill, hairline border, Cobalt border when active, Signal while a typed
  value is out of range.
- **Force ring:** nine 44px circular glyph buttons arranged evenly on a
  96px-radius ring around the clicked body. Each glyph is a short arrow in
  its force colour with its symbol in mono beside the head. Motion streaks
  and wind glyphs have no symbol. The last is the body's acceleration: a
  dashed Cobalt shaft (4 3) with an open head and `a`. In a fluid the ring
  holds ten: buoyancy and drag join it and wind leaves it, since the
  fluid's resistance is its drag; the fluid is then an agent the student
  can name, with a drop glyph and the fluid's name.
- **Flag:** after a Check, every drawn arrow carries one verdict mark at its
  arrowhead, laid out together in one slot family (flags taking first choice
  of position). A 22px Success disc with a Panel check sits 24px off the tip
  of a correct drawn arrow (non-interactive, no leader). A filled Signal
  pennant with a chevron feed-forward marks a drawn arrow that is wrong
  (extra, misdirected, an agent named that is not the force's, wrong size in
  the Sizes step; an arrow with no agent named is judged on its direction
  alone), stepping
  question, explanation, overlay; a moment marked wrong in the Axes step
  steps question, explanation, with no overlay. A Muted Ink dashed circle with a chevron
  feed-forward marks an optional force (question, explanation). Each wrong
  pennant and optional circle tied to a drawn arrow connects to its
  arrowhead tip with a 1px leader in the mark's colour at 60% opacity,
  stopping 14px short of the mark's centre; the leader sits under the marks,
  enters, leaves, mutes and hides during overlays with its mark. An outlined
  Signal pennant anchored like a badge at a corner of its body marks missing
  forces, one per body, always showing `+1`, `+2`, … (a missing acceleration
  takes a pennant of its own, `+a`, named "Acceleration missing on this
  block", laid out the same way, clear of the spot where its expected `a`
  will show); it starts at the four
  corners pushed 14px outward in the body's rotation, taking the clear
  corner farthest from that body's drawn arrows (hugging its own block
  without entering the mass label while keeping clear of other blocks) and
  falling back to the spiral search; its flow is the question once, one
  explanation per missing force, then the overlay. A flag on the
  acceleration (missing, turned or the wrong size) ends on the expected `a`
  alone, dashed at the arrow's place, with "The dashed a shows the expected
  acceleration."; one on an `a` drawn where the forces cancel ends on the
  expected forces, which show no `a`. The marks of an `a` sit past its end
  farther from its body, never between the arrow and the body. The hint bubble tries the
  four spots beside its mark first, then falls back to the nearest clear
  spot around it (including left and right of the mark's column), with its
  pointer on the mark's side. It covers no arrow, arrow symbol, body, mark,
  slope, wall or rope, and prefers spots whose pointer reaches the mark
  without crossing a drawn line; with none, it takes any clear spot. A row of step dots sits under the feedback line, each a 24px target that opens its step.
  When the bubble sits farther from its mark than a beside spot, it drops its caret and a 1px dashed Muted
  leader runs from its edge to the mark. The open mark carries a 2px Ink ring just around its glyph and drops its chevron.
  Visited flags turn Muted Ink. Marks scale in over 180ms expo-out,
  staggered 60ms each; on re-check, resolved marks scale and fade out.
  After a supported check every edit (an aim, an agent, a point, a size, a
  moment mark, a new or removed arrow, undo and redo) is judged at once
  against that check's correct forces, by the backend's own rules, and the
  check stands: an arrow made right trades its flag for a check mark (the
  flag scales out as the mark scales in), an arrow given to a missing
  force takes that force off its `+n` badge, and once everything is right
  the result chip, Play and Check turn as after a check with nothing
  blocking, each arrow ringed by one 600ms 2px Success pulse. An arrow
  changed into anything not right carries no mark until the next check
  (its flag's words would describe the arrow as checked), nor does a force
  taken out; brought back to as checked, an arrow gets its flag back.
  Changing step, moving the origin or editing the scene sets the check
  aside. Marks
  never overlap each other, another body, an arrowhead, a
  surface, a wedge side or a rope, no drawn line ever runs between a mark and
  the arrowhead it judges, and
  the line never covers the arrow or body it talks about.
- **Result row:** right of the Check button (12px apart), a 44px Panel chip
  (8px radius, hairline border) appears once a supported check completes. It
  shows non-zero counts in Geist Mono tabular figures beside 16px glyphs, in
  order: a Success check for correct drawn arrows, a filled Signal pennant
  for wrong drawn arrows, an outlined Signal pennant for missing forces and
  accelerations (the same total as the `+n` and `+a` badges), and a Muted Ink dashed circle for optional
  findings, each with a one-word tooltip (`Correct`, `Wrong`, `Missing`,
  `Optional`). When a supported check finishes with nothing blocking (or an
  edit after it leaves nothing blocking or unjudged), the chip's border
  turns Success and its correct glyph becomes the same 16px filled Success
  disc with a Panel check. The counts follow every edit after the check; an
  arrow changed since and not right yet is in none of them (the status line
  names how many changed since the check). It enters with the same 180ms
  expo-out scale-in; when both show, the coach line starts after the chip.
- **Advice line:** once a supported check completes, the coach line's
  place beside Check (after the result chip) carries the check's advice:
  one or two short sentences, a feedback popover with its pointer on the
  left, on what to look at next across the whole diagram, starting from
  the most basic force still wrong (the weight, then what the body
  touches, then ropes and springs, then the hand and the fluid, and the
  acceleration last) without giving a flag's answer away; once nothing
  blocks, the next step (in Forces, name the agent of any arrow that names
  none, then on to Sizes; in Sizes, give each force its size in newtons and
  `a` its size in m/s², then Axes or Play my forces; in
  Axes, mark the moments, fix a flagged one, then Play my forces). The AI
  writes it with the hints when there is a key, else a written one stands
  in. The one-time coach lines go first; the advice waits while a flag is
  open, a force's agent buttons show or a play runs. After a check, each
  edit rewrites it in the app: the check's own while the verdicts are as
  it left them, `Check again to judge what you changed.` while a changed
  arrow or a force taken out waits, `Tap a red flag to see what is left
  to fix.` once some flags are fixed and others are left, and the written
  next step once everything is right.
- **Describe:** in Build, a 44px Panel button with a Cobalt speech glyph
  and its name, bottom-centre with 24px clearance. It opens, in the same
  place, a Panel card (8px radius, at most 640px wide): a three-line text
  box in Geist 14px on Paper whose placeholder is a sample problem, a
  close glyph and a 44px Cobalt send button (arrow) to its right, and one
  Muted line under it ("Enter draws it on the board. Undo brings back
  what was there."). Enter sends, Shift+Enter breaks the line, Escape
  closes. While the AI works the text dims, the send button becomes a
  stop square and a skeleton bar replaces the line. The AI writes a
  sketch (what rests on what, what is tied to what, which way each slope
  rises); the backend lays it out by fixed rules and the scene replaces
  the board as one undo step, the camera easing to it. The board goes
  along, so "make the slope 45°" changes the scene already there. A text
  it cannot draw leaves the board alone and puts the reason on the line,
  in Signal.
- **Sketch:** in Build, a 44px Panel button with a Cobalt scribble glyph
  and its name, right of Describe (8px apart). It makes the board the
  page: the diagram steps back to 25% opacity, the rail to 40% (inert),
  the canvas's other controls go away, and the pen draws 3px round strokes
  in Ink right on the board. The ink is kept in board units, so it stays
  where it was drawn. A Panel bar sits at the canvas's top centre (at most
  760px wide, 16px from the top, 8px radius): a Pen / Text tool toggle
  (Cobalt when on), undo and clear glyphs, an optional one-line caption on
  Paper, a 44px Cobalt send button (arrow) and a close glyph; under them
  one Muted line saying how a drawing is read (a line is a surface, an
  upright one a wall, a box a block, a circle on a line a ball, with a dot
  in it a cylinder and a circle in it a ring, any other circle a pulley,
  an arrow from a block a push, a line from a block to its surface's end
  (or the ceiling) a rope tied there, a zigzag a spring, Text writes values, and
  a mass written in a pulley is its own). Text puts a small field where the board is
  clicked; Enter places the value in Geist 18px. Ctrl+Z takes back the
  last stroke or value (not the board's last edit), Escape closes; the
  drawing stays for the next opening. Sending crops the board to the
  drawing and sends it black on white as a PNG (at its size on screen, at
  most 1568px on its long side), with its strokes, its typed values and
  where it sits on the board. The AI reads it into the same sketch as
  Describe and says where each surface, block, pulley and spring was
  drawn; written values win over what the drawing shows. The backend
  builds the scene there: each surface run fits its drawn ends, the blocks
  sit along it where they were drawn, pulleys at their surface's end or
  where drawn, hanging blocks at their drawn height. So the board lands
  right under the ink, as one undo step with the notes card, and the ink
  fades out over it. A drawing never changes the board: it is always a
  new situation. While the AI works, the send button becomes a stop
  square and a skeleton bar replaces the line; a drawing it cannot read
  keeps Sketch open and puts the reason on the line, in Signal.
- **Describe notes:** after a described scene lands, a 320px Panel card
  at the canvas's top right lists, one line each, what the AI assumed
  (Cobalt question glyph), left out (Signal eye-slash glyph) or drew more
  simply (Muted glyph). A line about an element selects it, so its value
  chips open beside it. The card stays while the board comes from that
  description (edits included) and goes on undo, on a preset or another
  description, or from its close glyph.
- **Play my forces:** in Exercise, a 44px Panel button with a Cobalt play
  glyph and its name, left of Check. When a supported check passes with
  nothing blocking, it becomes the primary action (Cobalt fill, on-accent
  text and glyph) with a single 400ms Cobalt ring pulse spreading 8px out
  (colour change only under reduced motion), while Check turns quiet (Panel
  fill, hairline border, Cobalt glyph), both returning to their usual look
  as soon as an edit leaves something not right or a play is shown. After a check the AI
  judged (a scene the solver cannot settle) it stays off, aria-disabled,
  its tooltip saying Play needs the solver. It checks first if needed, then plays
  the student's own forces taken literally (their size where they typed
  one, else the real force's of that kind, else the block's weight) beside
  the real motion: each block's copy moves by s = ½at² under the student's
  ΣF (opaque Panel fill, solid Ink outline, Ink dots, a ΣF arrow; dots inside the
  block's own square are skipped), and a dashed Muted ghost drawn over it
  moves as the block really does. The run lasts until the furthest block
  has gone 3 m (0.6 to 1.6 s). Flags and coach lines wait meanwhile; one
  line, anchored over the Play group with its pointer on Play, then compares the two motions (the same; another way;
  into or off its surface; faster or slower), and a small key with a close
  glyph tells the two blocks apart. Below 960px the key stacks above the
  button, clear of the bottom-left gravity caption. Escape or an edit ends
  the play.
- **Free-body view:** in Analyze, once an answer is shown, clicking a
  block (or Enter on it) opens a 320px Panel card at the canvas's top left
  and highlights the block. It draws the block alone with its forces from
  the centre (length by size, force colours, symbols), the ∥ axis along
  its motion (else up its surface) and the ⊥ axis across it as dashed
  hairlines, the dashed parts of any force that lies along neither, and
  the dashed Cobalt `a`. Under it, in Geist Mono, ΣF∥ = … = m·a and ΣF⊥ =
  … = 0 (one vertical ΣF for a hanging block) with the answer's numbers
  and a Cobalt tick when they add up, a Signal warning when they do not
  (the AI's answer then breaks Newton's second law). Escape or its close
  glyph ends it; a new answer closes it. Before it is first opened, a
  one-time note in the same corner says it exists.
- **Aiming an arrow:** in Exercise, a selected arrow turns by its
  arrowhead (a 44px target) or by the arrow keys, 5° a press (1° with
  Shift). The scene's lines pull it in: straight up, down and sideways,
  along and straight out of the surface the body rests on (and the body's
  own sides when it turns), along a rope to a post or hook, the push the
  scene draws and the line of a starting speed, each both ways. A drag
  within 10° of one (Check's own tolerance) lands on it exactly; an arrow key press that would pass
  one stops on it. While a drag snaps, and for a moment after a key lands
  on a line, a 1.5px dashed Cobalt guide at 60% opacity runs through the
  body along that line, past the arrowhead. Each drag or key press is one
  undo step. No axes are drawn beside the bodies: the scene's one set of
  axes shows in the Axes step, at its origin (see Exercise axes).
- **Where a force acts:** a student arrow acts at its body's centre, and
  leaves the body's edge, until the student moves its point. It then
  starts from a 3.5px dot in its colour (Panel ring) at the point, with a
  1.5px dashed lead (4 3) in its colour through the body to where the
  arrow leaves it; an arrow pointing out of the body or along its face
  starts at the dot. Selected, a 5.5px Panel ring with a 2.5px stroke in
  its colour marks its tail, and a 32px target there drags the point.
  Within 8px of an application point it lands on it: the centre, the
  middle of each line along which the body touches a surface, a wall or
  another body (a car at its two wheels), and where a rope, a spring or
  the scene's push holds it. While dragged, a 3px Muted ring marks each
  and a 9px Cobalt ring the one it took. P steps the point through them
  from the centre (Shift+P back); the arrow's hidden button names where it
  acts, and its agent badge moves 16px up the shaft off the dot.
- **Acceleration arrow (a):** picked last in the force ring, it is drawn at
  once (no agent buttons: nothing exerts an acceleration), selected and
  focused at 45° for the arrow keys; picked again on the same body it
  selects the one there, since a body has one acceleration. It is drawn
  beside its body, not from it: a 44px dashed Cobalt arrow (2px, dash 5 4,
  open 8px head, as Analyze's marker) that turns about its middle by its
  arrowhead (44px target) or the arrow keys, snapping as a force does, with
  a mono `a` 12px beside its middle on the side away from the body. Its
  place never depends on the answer: off the body's upper right corner
  (away from the surface it rests on), else the upper left, then round to
  the sides and the top, never into the ground under it, a little further
  out where a body, a surface or wedge side, a rope or spring, a pulley,
  a push's hand, a drawn force with its symbol or another body's `a` is in
  the way, and nearer its own body than any other where it can be. No
  arrow means a = 0. P and M pass it by: it has no point of application,
  no moment, and no part in Play's sums or the working. Check judges which
  way it points in every step (missing on a body whose forces add up to a
  net force, extra on one whose forces cancel or as a second `a`, turned
  more than 10° off the net force) and its size only in Sizes, within 5%,
  typed in m/s² on its magnitude chip (two decimals, scrubbed 0.05 a px),
  which sits beyond the arrow on the side away from the body. Once an `a`
  is drawn or found missing, the status line counts arrows, not forces.
- **Exercise steps:** right of the undo and redo, a Panel segmented group
  (hairline border, 8px radius) of three 40px-high radio buttons, each a
  Cobalt glyph and its name in Geist 14px: **Forces** (an arrow), **Sizes**
  (a ruler) and **Axes** (x and y from a ⊙); the chosen one has a Cobalt
  fill with on-accent glyph and name, and each tooltip says what Check
  judges in it. Forces: which forces act, which way each points and what
  exerts it once one is named, and which way each moving body's `a` points,
  never sizes; no size chip shows. Sizes: the
  typed sizes too, from the magnitude chip (mono symbol, value and muted N,
  or m/s² for `a`;
  a muted "? N" until a size is typed, since a dash would read as minus, so
  it reads as a box that takes a number; a Cobalt border while typing; on a
  touch screen its field is 16px, so the tablet doesn't zoom when it
  opens). Axes: the forces as in Forces, and the moments marked about the
  scene's origin. In Sizes and Axes a selected arrow opens on its step's
  chip, never on the agent buttons: agents are named in Forces. Changing
  step sets the last check aside.
- **Exercise axes:** in the Axes step the scene's one set of axes is drawn
  at its origin: x and y reaching 140px past the edge of the origin's body
  (so an axis shows past an arrow lying along it), 1.5px Muted Ink with
  open 8px heads and mono `x` and `y` 10px past their tips, a light 1px
  dash (3 3, 55%) where they cross the body, and a 4.5px Panel ⊙ at the
  origin with a mono `z` off it, away from both axes; a body whose centre
  is the origin lifts its mass label 11px off the ⊙. The app places them
  where a textbook would, by a fixed rule (no AI call): x along the
  surface most bodies rest on, pointing right, else level (as many on
  level ground, hanging bodies, a seesaw); the origin at the centre of the
  first body resting along x. Dragging a tip (a 28px target) turns them,
  snapping within 10° to the scene's lines as an arrow does; dragging the
  origin moves it onto any body, snapping within 8px to its application
  points (marked meanwhile as for an arrow's tail); a tap on the origin
  opens its body's force ring. They draw Cobalt while held, hovered or
  focused. A hidden Axes button names x's angle and the origin: the arrow
  keys turn them 5° (1° with Shift), stopping on the scene's lines; P
  steps the origin through every body's application points (Shift+P
  back); Home puts them back. Each drag or key press is one undo step.
  Moving the origin sets the check aside; turning does not, and the
  working follows a turn live. While a play shows they stay drawn and
  still. Flags and check marks keep off them.
- **Moments:** in the Axes step the selected arrow's chip is its moment
  about the origin: a 44px Panel chip of three 40px buttons, each a glyph
  over its word in Geist 11px (a finger never sees a tooltip): ⊙ "out" of
  the page (it turns the body counter-clockwise), ⊗ "in" to the page
  (clockwise) and 0 "none" (an upright ellipse as tall as the circles), no moment (its line passes through the
  origin), the chosen one Cobalt; choosing it again takes the mark off. The
  chip sits on the arrow's clockwise side, beside the middle of its shaft,
  or further toward its head, or further out, whichever first keeps 8px off
  the other arrows and the axes and 20px off every agent badge, so it reads
  as its own arrow's and leaves each axis's tip free to drag.
  M steps the
  selected arrow's mark (Shift+M back). A marked arrow carries its mark in
  its colour 13 units off the middle of its shaft, on its
  counter-clockwise side, over a Panel knockout: a 6px ⊙ or ⊗, or a mono
  `M=0`. Check judges each mark on an arrow that is otherwise right,
  about the origin as set and from where the arrow acts (a line passing
  within 1.5 units of the origin counts as through it). Once no force is
  wrong, the advice asks for the marks still missing, points at a flagged
  one, or sends the student to Play my forces.
- **Working panel:** while a play of the student's forces is on screen,
  a 320px Panel card with the student's working for one body: its name
  and mass (a segmented switch of letters when there are two bodies),
  the free-body diagram on the scene's one set of x and y axes, where the
  app places them (see Exercise axes) or as the student turned them, the
  turn followed live (dashed hairlines,
  dashed parts of any force along neither, the student's `a` in Cobalt),
  then ΣFx = … = m·ax and ΣFy = … = m·ay with their numbers, a Cobalt
  tick when a row matches the real motion and a Signal warning with the
  real value when it does not, the resultant `a`, and one muted sentence
  on what the axes did (when `a` has both parts, that x along the motion
  would need one equation). It docks top right, else top left under the undo
  and redo, without the diagram if it must, so it covers no body, played
  copy or arrowhead; it leaves with the play. A row whose terms change
  settles in with a short fade. Its header holds a second segmented switch of two glyphs,
  **Yours** (a pencil, where it opens) and **Solution** (a numbered
  list), one-word tooltips, the same 40px-high targets. Solution draws the
  body selector in a quiet Ink tint, leaving Cobalt for the view switch. Its
  solver's real forces on the same x and y, both rows with the solver's
  numbers (= m·ax or = 0, the sum, m·a, a Muted check when they
  balance), and only the unknowns acting on the open body, with symbols in
  Ink, units in Muted Ink, and its real acceleration direction beside `a`.
  The Solution diagram is 164px high; Yours keeps the 208px diagram. Equation
  wraps hang below their terms. A Panel fade marks more below while scrolling,
  without a tinted shadow over the work. A sticky Panel button takes the
  student to the steps when they start below the visible body; it leaves once
  a step enters view. Changing view or body returns the scroll body to its top.
  The steps stay under a hairline: each step
  a short muted "from" phrase in Geist 12px (ΣFy of block A, sliding friction,
  ΣFx of block A − ΣFy of block B, T cancels, … solved together) over its
  line(s) in Geist Mono, Ink when the step uses the open body's equations and
  Muted when it uses only another body's. Steps appear only when every
  one reproduces the solver's number; otherwise the rows stand alone.
  Axes along the slope give a short chain, level axes a system solved
  together. The panel never grows past its dock: its body scrolls and
  takes keyboard focus.
- **Feedback popover:** one line of Geist 14px, max 52ch, Panel fill,
  hairline border, 8px radius, anchored by a small pointer to the canvas
  point it refers to.
- **Tooltip:** a few words (a name, or how to use a tool), Geist 12px, Ink
  fill with Panel text, appears on hover and keyboard focus after 300ms. A
  tool held down or dragged from the rail keeps its tooltip shut.
- **Preset grid:** popover from the presets glyph, 3 by 2 grid of 120x80
  thumbnails, each a miniature render of its scene. No names.
- **Key gate:** never blocks the app. Build and Exercise need no key (Check's
  findings come from the solver, its hints and advice fall back to the
  written ones). With a key, Check also asks the AI for the correct forces
  of a scene the solver cannot settle: the advice then opens with "The AI
  checked this setup, since the solver doesn't cover it yet.", sizes are
  not judged, and Play my forces stays off (its tooltip says why).
  The card opens when Analyze gets a 401 from the backend (no key anywhere,
  or one Anthropic refused) and runs that Analyze again once a key is
  accepted; the top bar's key glyph opens it too, and Escape, the close
  glyph or a click outside dismiss it. Centred card on a blurred canvas: key
  glyph, masked input (`sk-ant-…` placeholder), arrow-right submit button,
  one sentence on why Analyze needs a key, a "Get a key in Anthropic
  Console" link, and the feedback line slot with a Muted lock-glyph trust
  line ("The AI uses your key, and it stays in this browser.") until a
  failure replaces it in Signal.
- **Regime strip:** in Build, under the selected element's values, one
  144px Panel card describes the value last hovered or focused (else the
  first that can tip the scene: m, θ, μs, F or k; μk never changes the
  regime). Across the value's range (all of θ and μs; a mass, push or
  stiffness up to a range that doubles past the value, mass and k on a log
  scale), a bar shows where the solver says the scene stays at rest
  (hatched, Friction colour) and where it moves (Ink for the first way,
  Cobalt for the second), an Ink triangle marks the current value, each
  change carries its value in Mono 10px, and a small key names the states
  ("at rest", "moves down the slope"). It is computed by the backend's
  solver (`POST /api/regimes`), so it always agrees with Analyze, and it
  is not asked again while the value itself is dragged. A scene with a
  body already moving shows no strip: the solver's regimes are for a scene
  let go from rest.
- **Selection cluster:** the selected element's scrubbers plus a 44px
  delete button, placed beside it on the side away from its surface and
  clear of ropes and the pulley. A pulley's own cluster, and a pendulum's,
  takes the side the rest of the scene leaves clear, and the pulley's `μ 0`
  chip moves off the wheel's upper right when the cluster or a rope is
  there. A body's m runs from 0.1 kg to 100000 kg (100 t), a pulley's and
  a seesaw plank's M from 0 as far, and each domino's or brick's m from
  0.01 kg to 1000 kg. The scrubbers by element: a body's m (with the μs
  and μk under a stacked block) and, for a body free to move (no rope or rope to a post
  holds it, it hangs from no spring, it sits on nothing and carries
  nothing; a spring to a post along its surface may hold it), its
  starting speed: v
  along its surface (negative runs back toward the surface's start), or vx
  and vy in the air; in a fluid, right after m, every body's volume V in
  litres (0.5 L when not set, 0.01 L to 100000 L), which sets how hard the
  fluid buoys it up and drags on it; a surface's θ, μs and μk, a seesaw's
  starting tilt θ (whole degrees, positive with its right end up, at most
  until its low end rests on its ground and never past 45°), plank mass M
  and pivot d (metres from its left end); a push's F, a spring's
  k, a pulley's M; a pendulum's θ (from straight down, at most 80°) and L
  (from the hook to the ball's centre, 1.2 m to 6 m), on its rope; a row of
  dominoes' n, a wall's n with a Muted horizontal arrow (how long) and n
  with a vertical one (how high), and each piece's m. A count moves one
  step per 12px of drag, and as a row grows it moves along its surface to
  stay clear of what stands beside it.
- **Shape picker:** in the cluster of a body that stands alone (not on a
  block, carrying none, with no spring), above delete: a 144px segmented
  group of four glyphs drawn with the canvas's own marks (Block, Ball,
  Cylinder, Ring), the chosen one in Cobalt. The tooltip says what each
  does (Block: slides; Ball: rolls, I = 2/5 m r²). A change is one undo
  step, and the scene's values stay as they were.
- **Post end picker:** in the cluster of a rope tied to a post on a
  surface, above delete: a 144px segmented pair of glyphs, the block tied
  to a post at either end of its surface, tilted as the surface is; the
  post's end in Cobalt. The tooltip names the end (left or right on a
  level surface, bottom or top on a slope or a wall). An end with a block
  or a pulley in the way, or with no room before the block, is disabled
  and its tooltip says why. A change is one undo step.
- **Failure lines:** a failed request shows one plain line centred just
  above the primary action, pointing down at it; the action becomes retry.
- **Loaders:** skeleton blocks matching the control's footprint. No
  spinners.

## 5. Canvas Language

- Bodies: Ink-stroked rounded squares (2px stroke, 4px radius) with a
  light Panel fill. The mass value sits inside in mono: `2.0 kg`.
- Round bodies (a ball, a cylinder, a ring, which roll): an Ink circle as
  wide as a block, with the same stroke, fill and shadow. A ball has a
  short Muted shine at its upper left; a cylinder, a Muted rim just inside
  its edge (a disc seen end on); a ring, a thick rim tinted Muted around a
  hollow centre. A short Ink tick at the top of the rim turns with the
  body as it rolls (by its travel over its radius) or as it slips (by the
  turn kinetic friction gives it), and the mass value stays upright, a
  size smaller so it clears the marks. Their ghosts in Analyze are dashed
  circles, and the net-pull gauge stands down while one rests on a rough
  surface, since it rolls under any pull (and while a rope to a post can
  hold a block, since the rope takes what friction cannot).
- Surfaces: 3px Ink line with short 45° hatching underneath, the
  textbook ground symbol. Inclines are a filled right triangle with the
  same hatching on the base and a θ arc at the base corner. A wall (a
  surface stood upright at 90° or -90°) is the same line standing, hatched
  on the side away from its blocks, with no wedge, θ arc or θ chip; the
  blocks against it are drawn upright, a push into it is drawn as a push
  onto the block, and a pulley on top of it has the larger wheel so the
  block hanging from it clears the wall.
- Pulley: circle with axle dot and a short bracket to its mount. A pulley
  with mass (its M scrubber above 0 kg; 0 is massless) is a solid disc the
  rope turns: the wheel is tinted Muted, its mass sits inside in mono in
  place of the axle dot, and a short Ink tick on its bottom rim turns with
  the rope in Analyze (by the rope's run over its radius). While it turns,
  each block's tension arrow carries that side's own value, since the rope
  pulls the two sides differently.
- Rope: 2px Muted Ink line, straight segments over the pulley.
- Rope to a post: the same 2px Muted line from a fixed post to the
  block's near face, at the block's centre height. The post is a
  spring's: a 3px Ink line one block high standing on the surface's end,
  hatched in Hairline on its far side; a hook is a bar one block wide
  over a hanging block, hatched above, the rope running straight down to
  the block's top. The rope only pulls: friction holds what it can and
  the rope takes the rest, its value sitting on its block's tension arrow.
  When the block moves toward the post in Analyze the rope goes slack and
  sags (toward the surface, never through it), and the block stops just
  short of the post.
- Car: as wide as a block, a chassis with a cabin facing the way it
  starts, on two Ink wheels whose spokes turn as they roll; its mass sits
  on the chassis. It never stacks, hangs from a spring or changes shape.
  A spring from a post along its surface may hold it (new on a car, it is
  stiff for its mass: 2 N/m a kilogram, at most 2000 N/m), and it keeps its
  speed, so it drives off stretching or squeezing the spring.
- Pendulum: a ball on a 2px Muted rope from a small hook ring at the end
  of a stand's arm: a 3px Ink post on a hatched foot, standing clear of
  the widest swing. In Build a Cobalt handle on the hook (shown while the
  rope or the ball is hovered or selected) carries the whole pendulum, and
  dragging the ball swings it, at most 80° out, its rope 1.2 m to 6 m.
- Seesaw: a plank on a triangular fulcrum that stands on a hatched ground
  of its own, 64 below the plank. It starts level unless the student tilts
  it: its end handle makes it longer or shorter and turns it about its
  pivot to where the pointer is (level within 2°, whole degrees, at most
  until its low end rests on its ground), its fulcrum standing where it
  stands; the θ chip sets the same tilt. A Cobalt handle at its pivot
  slides along it, and the plank keeps its tilt about the new pivot as far
  as its ground there allows. Analyze lets it go from that tilt.
- Dominoes and bricks: small Panel boxes outlined in Ink at 1.5px;
  dominoes 10 by 52 with a Muted line across the middle, 34 apart; bricks
  36 by 18 in courses. A row slides along its surface when dragged (its
  whole span takes the pointer, gaps included) and settles a hand's
  breadth clear of the blocks and rows beside it.
- Starting velocity: in Build, a body that starts moving carries a 2px
  dashed Cobalt arrow from its edge the way it moves, longer the faster
  (8px per m/s, from 28 to 120), with a mono `v` at its head.
- Joined surfaces: a surface whose start meets another's end runs on from
  it, and in Analyze the physics engine rounds the valley between them.
- Force arrows: 3px stroke in force colour, filled triangular head, symbol
  in mono next to the head. Length proportional to magnitude in Analyze.
- AI answer arrows carry a small Cobalt diamond at their tail.
- Reference overlay: same arrows, dashed 6 4, 60% opacity.
- Net-pull gauge: a 240px horizontal track fixed below the lowest surface
  at the driven body's start position (it never chases the body). The
  maximum static friction `μsN` is a hatched Friction-colour capacity with a
  threshold tick; the drive `ΣF` fills in Ink, at 45% inside the capacity
  and solid beyond the tick. Static: a lock glyph sits at the tick. Moving:
  the excess pulses once and the motion beat starts from it. Values show on
  hover, focus or tap. The AI's hint is the one feedback line beside or
  under the gauge, never over the primary action.
- Motion diagram: during and after motion, 3px Muted Ink dots with a Panel
  ring mark each body's position at equal time steps (8 over the run), so
  growing gaps show acceleration. A dashed hairline ghost marks the start
  pose. Dots never paint over a body.
- Acceleration: a 44px dashed Cobalt arrow with an open head beside each
  moving body, parallel to its travel, carries the `a` label (the AI's
  claim). Every analyze label keeps clear of arrows, ropes and bodies.
- One badge per system: blocks tied by the rope share one speed and one
  acceleration, so the `v` over `a` badge appears once, beside the block
  with the most room; every moving block keeps its own v and a arrows.
- Labels ride with their body after being laid out on the final frame.
  Where two bodies' labels meet mid-run, the lower-ranked one (badge, then
  a spring's x, then a valued tension, then a symbol) hides for that frame
  and its arrow stays.
- Values on demand: hovering, focusing or tapping an AI arrow shows one
  chip (`N 17.0 N`: symbol in its force colour, value in Ink, unit Muted).
- Spring run: a block let go on a spring, or a car driving off on one,
  swings on it. Its arrows, `a` and labels are those of each instant, on
  one scale over the whole run; the spring's arrow reads its value then
  (`Fs = 5708.2 N`), and the `a` arrow hides while `a` is zero (a car
  passing the natural length). The free-body view sums the same instant.
- Fluid run: in a fluid every body feels buoyancy (`Fb`, straight up from
  its centre, the weight of the fluid its volume takes the room of) and,
  while it moves, drag (`Fd`, against its motion, growing with speed: a
  viscous part 3πμd v plus a form part ½ρC A v², d and A from its
  volume and C from its shape). Bodies speed up toward
  their terminal speed instead of at one `a`, so the run plays the real
  motion for up to 6 s, ending when the first body reaches a limit (a
  heavy box landing while a light one is still on its way). Its arrows,
  `a` and labels are those of each instant, on one scale over the whole
  run, and the drag's arrow reads its value then (`Fd = 4.9 N`). Setups
  the physics engine plays (cars, pendulums, seesaws, dominoes, bricks,
  bodies thrown or let go in the air) get the same buoyancy and drag each
  step.
- `g 9.8 m/s²` sits in the bottom-left corner of the canvas in Muted Ink.
  In a fluid the fluid's name and density follow it on the same line
  (`Water ρ 998 kg/m³`); in Build, clicking them opens the medium picker.
  The fluid washes the whole canvas in its hue, under the drawing.

## 6. Layout Principles

- Shell: top bar 56px, rail 72px, canvas fills the rest. 1280 and 768 are
  real layouts; at 768 the rail glyphs shrink to 48px visual (still 44px
  hit). On a window under 820px tall the rail's buttons tighten to 52px,
  under 680px to 44px with their names hidden (the tooltips still name
  them), and past that the rail scrolls. Below 640px a single centred laptop glyph and one feedback line
  replace the app.
- Shape lock: 8px radius on controls and popovers, 12px on the key card,
  circles only for the force ring. No pills.
- Spacing scale: 4, 8, 12, 16, 24, 32.

## 7. Motion & Interaction

- Easing: exponential ease-out `cubic-bezier(0.16, 1, 0.3, 1)`, 180ms for
  UI, 400ms for arrow growth. Tokens: `--ease-out-expo`, `--dur-ui`,
  `--dur-arrow`, `--dur-rail` (280ms).
- Camera: the diagram eases to a new framing over 320ms (preset load,
  added element, rail slide, resize) and holds still while a drag or scrub
  is in progress. A board built from a drawing keeps the view it was drawn
  in (moving only if the board would touch its edge) while the ink fades
  out over it in 900ms, then eases to its usual framing.
- Mode switch: the Cobalt indicator slides between segments; mode overlays
  fade in over 150ms; the diagram itself stays put. Theme changes crossfade
  the whole page (View Transitions) in 200ms.
- Direct manipulation: a block on a surface slides along it while dragged;
  ropes, blocks and the incline stay attached during every drag; a free
  block shows its snap target in Cobalt before release. One drag or scrub
  is one undo step. Invalid placements show a Signal ghost and the reason.
- Tool placement: scale-in from 0.92 with 140ms.
- Analyze beats: arrows grow from body centres with 80ms stagger, then the
  net-pull bar fills over 500ms, then bodies move with s = ½at² over 2s.
- Buttons: `translateY(-1px)` press, 120ms.
- `prefers-reduced-motion`: no growth, no fill animation; motion shown as
  a ghost outline at the end position plus a displacement arrow.

## 8. Anti-Patterns (Banned)

No headings, section titles or empty-state copy; the only labels are the
tool and mode names, the fluid names (Vacuum, Air, Water, Oil, Honey),
Describe, Sketch and its Pen and Text, Play my forces and the Exercise
steps (Forces, Sizes, Axes), and the
only helper text is the tooltips, the key dialog's sentence, the describe
box's line, Sketch's line and the
first-run guide. No
emojis. No Inter. No pure black. No neon or outer glows. No gradient text.
No em-dashes or en-dashes in any string. No three equal cards. No
decorative dots. No spinners. No eyebrows. No pills. No hand-drawn
illustration; geometry only. No icon other than Phosphor for chrome and the
two authored glyph sets (tools and forces).
