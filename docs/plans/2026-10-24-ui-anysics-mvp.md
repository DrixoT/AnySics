# AnySics MVP plan

## Context

AnySics (IFT 6077, UdeM) is a 2D web app where a student builds a mechanics
situation by direct manipulation instead of describing it in text, then either
draws the forces themselves (Exercise mode, checked against a SymPy reference)
or presses Analyze and watches the LLM's structured answer unfold on the same
diagram (arrows, net-pull bar, motion driven by the AI's own stated
acceleration). The thesis: a manipulable diagram is less ambiguous than a
prompt, and an AI misreading becomes visible on the canvas instead of hidden in
fluent prose.

The repo is empty (one commit, a graft index). This plan delivers a working MVP
of everything in Part II of the proposal, scoped by the answers below, with
design done first in Google Stitch and execution through subagent-driven
development. Other contributors will join, so commits stay small and plainly
worded, with no tool or AI attribution.

### Decisions from the questioning round

| Topic | Decision |
|---|---|
| Problem families | A: one block on a flat surface or incline (static + kinetic friction, optional applied force at an angle). B: two bodies joined by a massless rope over a frictionless pulley (Atwood; block on flat/incline + hanging mass). Spring and stacked blocks are out. |
| LLM access | The app asks for the student's Anthropic API key on first launch and is unusable until a key passes a check. Key lives in browser localStorage and travels per request in a header. The backend never stores it. |
| Extras | SQLite event logging (SQLModel) and a preset problem bank are in. The chat panel (text baseline for Study 2) is out. |
| Look | "Precision instrument" base, made attractive for high-school students: expressive display type, warm-leaning neutrals, semantic force colours, one UI accent. Not clinical, not a toy. |
| Design language | Vision-first, near-zero text. Fitts' law and Hick's law applied to every control. Visible text is limited to the product name, feedback (one line), feed-forward (one word, on demand), and physics notation. Everything else is shape, colour, icon and motion. A student should look at the canvas and recognise the diagram from class. |

### Calls I am making (override any of them)

- English UI only.
- Light and dark themes. Default follows `prefers-color-scheme`; a toggle in
  the top bar overrides it and persists in localStorage. The whole page
  switches at once (no section inversion), including the Konva canvas.
- Laptop first. Real layouts at 1280 and 768. At 375 the app shows a plain
  "open this on a larger screen" panel instead of a cramped canvas.
- No accounts. The current scene autosaves to localStorage.
- The solver's reference answer is never shown during Analyze (the proposal
  keeps it out of the live answer path so misreadings surface on the diagram).
  It is logged next to the AI answer for the evaluation.
- Backend has an `ANYSICS_LLM=stub` mode that answers Analyze and Check from
  the solver. It exists for tests and local dev without a key. The product
  path always calls Claude.
- Model pinned to `claude-sonnet-5-5` as the proposal says, in one constant.
- The branch is this T3 worktree's `t3/project-proposal-mvp-design`. No push
  or PR until you ask.

## Design read and dials

Reading this as: a vision-first diagram tool for late high school and
first-year students on laptops, where the canvas is the interface, controls
are glyphs that look like the thing they make, and the only words on screen
are the name, a feedback line and physics notation. Precision-instrument
language warmed by expressive display type and semantic force colour,
leaning toward Tailwind v4 + customised shadcn/ui + a Konva vector canvas.

- DESIGN_VARIANCE 5, MOTION_INTENSITY 6 (the three Analyze beats are content,
  not decoration), VISUAL_DENSITY 3 (one canvas, few controls).
- The brief beats taste where they conflict: the stack is pinned by the
  proposal (React + Vite, react-konva, Tailwind + shadcn/ui, FastAPI, SymPy).

### Zero-text rules (binding)

What may appear as visible text, and nothing else:

1. The wordmark "AnySics".
2. Feedback: one line at a time, in response to something the student did
   (validation reason, finding question, finding explanation, the AI's hint,
   a key check failure).
3. Feed-forward: a one-word tooltip on hover or keyboard focus of any
   control, never shown by default.
4. Physics notation: `m`, `θ`, `μs`, `μk`, `g`, `F`, `N`, `f`, `T`, `a`,
   `mg`, numbers and units, as a student sees them in class.

Everything else is non-text: no panel headings, no button labels, no
section titles, no menu item names, no empty-state copy, no helper text.
Every control still carries an `aria-label` for assistive technology; that
text is never painted.

Fitts' law, applied:

- Primary action per mode is one large target (56px minimum) in a fixed
  spot: the Check and Analyze buttons sit bottom-centre of the canvas; the
  palette rail is flush with the left edge so it is an infinite-width
  target; the mode switch is flush with the top edge.
- Contextual controls appear where the pointer already is: parameter
  scrubbers open next to the selected element, the force menu is radial
  around the clicked body, the feedback popover anchors to the flag.
- Minimum hit area 44px everywhere; drag handles 24px visual, 44px hit.
- No nested menus. Nothing is more than one click from the canvas.

Hick's law, applied:

- Top bar: five controls total (wordmark, mode switch, presets, theme,
  key). Nothing else.
- Palette: five tools, drawn as the glyphs they create (block, flat
  surface, incline wedge, pulley wheel, rope, hand-with-arrow for applied
  force). The tool looks like the result.
- Force menu: seven glyphs in a ring, the five real forces plus the two
  misconceptions the proposal asks for, each labelled only by its physics
  symbol (`mg`, `N`, `f`, `T`, `F`, and two unlabelled misconception glyphs:
  motion streaks and wind).
- Presets: six thumbnails in a 3 by 2 grid, each a miniature render of the
  scene, no names.
- No inspector panel. Parameters are edited in place on the canvas.
- No settings page. Theme and key are single icons in the top bar.

Starting direction for `DESIGN.md` (Stitch variants decide the final values):

- Light: canvas graph-paper neutral `#F3F4F1` with a fine dot grid
  `#DCE0DA`; ink `#1C1F1D` (off-black), muted `#5F6661`, hairline
  `#D6DAD3`, panels `#FBFBF9`. The grid is justified because the canvas is a
  measuring surface.
- Dark: canvas `#161918`, dot grid `#262B29`, ink `#ECEEEA`, muted
  `#A3A8A4`, hairline `#2E3331`, panels `#1E2220`. Same hue family as light,
  no blue-black.
- One UI accent, cobalt `#3451C6` on light and `#8FA3F2` on dark: primary
  buttons, focus rings, selection, the "AI" marker.
- Semantic force colours (data encoding, not decoration), one pair each so
  both themes pass 3:1 on the canvas: gravity ink `#2B2F2D` / `#E4E7E2`,
  normal teal `#1C8C7A` / `#4FC7B2`, friction rust `#C2552B` / `#F08A62`,
  tension olive `#6B7A14` / `#B9CB4A`, applied plum `#7E3F8C` / `#C98AD6`.
  Flags and errors signal red `#C8322B` / `#F07068`.
- Every token is a CSS variable on `:root` and `.dark`; the canvas reads the
  same variables at runtime so Konva and DOM never drift.
- Type: Bricolage Grotesque for display and mode titles, Geist for UI and
  body, Geist Mono for every physics value (tabular numerals). All
  self-hosted via Fontsource.
- Shape lock: 8px controls, 12px panels, no pills.
- Icons: Phosphor for chrome (mode switch, theme, key, play, replay,
  close). The five palette tools and the seven force glyphs are the same
  vector shapes the canvas draws, rendered small, so icon and result match.
  This is geometry, not illustration, and is the one place authored SVG is
  allowed.
- Banned (taste §4, §9, craft floor): Inter, pure black, neon glows,
  gradients on text, eyebrows, em-dashes anywhere, emoji, three equal cards,
  decorative dots, spinners (skeletons instead), hand-rolled icon SVGs
  outside the two glyph sets above.

Screen inventory (all desktop 1280, one 768 variant and one dark variant of
the first). Every Stitch prompt states: icon-only chrome, no labels, no
headings, physics notation only, feedback as one line.

1. Build: incline + block + pulley + hanging mass on canvas, glyph rail
   flush left, a selected block with its in-place `m` scrubber open, the
   incline's `θ` arc handle visible, mode switch as three glyphs flush top,
   preset thumbnail grid open from the top bar.
2. Exercise: student-drawn arrows on both bodies, radial force ring open
   around one body, one flagged arrow with its one-line question popover,
   large Check button bottom-centre.
3. Analyze: AI arrows on both bodies, net-pull versus max-static-friction
   bar drawn under the surface with `f` and `F` glyphs at its ends, blocks
   mid-motion with `a` and `T` values on the diagram, replay glyph.
4. First-run key dialog: key glyph, masked field, arrow button, link glyph
   to the console, one feedback line slot.

## Architecture

```
AnySics/
  DESIGN.md                 visual contract (written after the Stitch pick)
  README.md                 run instructions
  docs/plans/2026-10-24-ui-anysics-mvp.md   this plan, for SDD scripts
  scenes/*.json             preset problem bank, read by both sides
  frontend/                 pnpm, Vite + React 19 + TS, Tailwind v4, shadcn/ui,
                            react-konva, zustand, @phosphor-icons/react,
                            @fontsource-variable/*, vitest, playwright
  backend/                  uv, Python 3.12, FastAPI, pydantic v2, sympy,
                            sqlmodel, anthropic, pytest
```

### Scene graph (the one shared contract)

TypeScript types in `frontend/src/scene/types.ts`, pydantic models in
`backend/app/schemas.py`. Same field names, same units (kg, m, degrees, N).

```
Scene        { version: 1, g: 9.8, surfaces[], bodies[], pulleys[], ropes[], appliedForces[] }
Surface      { id, x, y, length, angleDeg (0 = flat, 0..75), muS, muK }
Body         { id, label, mass, surfaceId | null, s (0..1 along surface), x, y (used when hanging) }
Pulley       { id, x, y }                               massless, frictionless
Rope         { id, fromBodyId, toBodyId, pulleyId }     massless, always over a pulley
AppliedForce { id, bodyId, magnitude, angleDeg }        measured from +x, counter-clockwise
```

Validation (same rules both sides, one-line messages shown in red on the
canvas): a hanging body needs a rope; a body has at most one rope; a rope
joins two different bodies through a pulley; at most 2 bodies, 1 rope, 1
pulley, 1 applied force; angle 0..75; mass > 0; 0 ≤ μk ≤ μs ≤ 1.5. Anything
the solver cannot class returns `supported: false` with a reason.

### Solver output (reference FBD and motion)

```
Force    { bodyId, type: gravity|normal|friction|tension|applied, magnitude, angleDeg, exertedBy, regime?: static|kinetic }
Analysis { supported, reason?, forces[], drive, maxStaticFriction, regime: static|moving,
           acceleration, tension?, motion: [{ bodyId, directionDeg }] , hint }
```

`drive` is the net force along the motion axis with friction removed; the bar
in Analyze compares `|drive|` to `maxStaticFriction`. Static when
`|drive| ≤ maxStaticFriction` (boundary counts as static). Otherwise kinetic
friction opposes the sign of `drive`, and SymPy solves the 1 or 2 body system
for `acceleration` (and `tension`). Normal ≤ 0 → unsupported ("block lifts
off").

### API

| Route | Does |
|---|---|
| `POST /api/key/check` | Header `X-Anthropic-Key`; calls `models.list`; 200 or 401. |
| `POST /api/analyze` | Body `{scene}`. Solver → reference. Claude tool-use with the Analysis JSON schema → validated answer. Returns `{answer}`. Logs scene, answer, reference, agreement. |
| `POST /api/check` | Body `{scene, studentForces[]}`. Solver decides findings; Claude phrases `{question, explanation}` per finding (template fallback on LLM error). Returns `{findings[], reference}`. |
| `POST /api/events` | Batched client events `[{ts, sessionId, kind, payload}]` → SQLite. |

Student force: `{ id, bodyId, type: gravity|normal|friction|tension|applied|motion|air, exertedBy, angleDeg, magnitude? }`.
Finding kinds: `missing`, `extra` (includes `motion` and `air`), `misdirected`
(> 10° off), `wrong_agent`, `wrong_magnitude` (only when the student typed a
magnitude and it is off by > 5 %, which is how N = mg on an incline gets
caught). Matching is by `(bodyId, type)`.

### Frontend shape

```
src/app/App.tsx                shell: top bar, glyph rail, canvas, primary action
src/app/{TopBar,GlyphRail,PresetGrid,KeyGate,SmallScreenNotice}.tsx
src/glyphs/{tools,forces}.tsx  the shared vector glyph sets (rail, ring, canvas)
src/scene/{types,store,validate,geometry}.ts     zustand store, rules, surface maths
src/canvas/Stage.tsx + elements/{Surface,Block,Pulley,Rope,AppliedForce}.tsx
src/canvas/Scrubber.tsx        in-place numeric control: notation + mono value, drag or type
src/canvas/ForceArrow.tsx      shared by student, AI and reference arrows
src/canvas/Feedback.tsx        one-line feedback popover anchored to a canvas point
src/exercise/{ForceRing,StudentArrow}.tsx
src/analyze/{Playback,NetPullBar}.tsx + animate.ts + api.ts
src/events.ts                  batched logger
src/components/ui/*            shadcn, themed from DESIGN.md
```

In-place editing replaces the inspector. Selecting an element shows its
scrubbers beside it: block `m`, surface `θ` (also an arc drag handle at the
incline's base) `μs` `μk`, applied force `F` (also the arrow tip drag), and
`g` on the canvas corner. Idealizations (massless rope, frictionless pulley)
show as a small lock glyph on the element; a one-word tooltip is the only
explanation. A scrubber is a mono value you drag horizontally or click to
type; its notation symbol is the label.

Three Analyze beats: arrows grow from each body's centre with an 80 ms
stagger; the bar fills; bodies move along `motion[].directionDeg` with
s = ½at² for 2 s of simulated time (scaled to the canvas, clamped at the
edge). Replay button. With `prefers-reduced-motion` the arrows and bar appear
at once and motion is shown as a ghost outline at the end position plus a
displacement arrow.

Feedback order in Exercise, exactly as the proposal: flag glyph on the
arrow → click: one-line question → click: one-line explanation → click: the
reference FBD overlaid in dashed strokes. Each click on the flag advances;
Escape or clicking away closes. No "Show why" buttons: the flag is the
control and a chevron glyph is its feed-forward.

## Execution

Phases follow `~/.claude/skills/drixot-ui/SKILL.md`. Stitch, DESIGN.md and the
in-repo plan copy are the first things that happen after approval, because
plan mode forbids writes.

### Phase 1: Stitch (me, immediately after approval)

1. Write `DESIGN.md` per `references/stitch-design-taste/GUIDE.md` from the
   direction above.
2. Stitch: `create_project "AnySics"` → `upload_design_md` →
   `create_design_system_from_design_md` → `generate_screen_from_text` for the
   four screens (desktop) → `generate_variants` on the Build screen (3,
   EXPLORE, LAYOUT + COLOR_SCHEME) → `edit_screens` on the chosen Build
   screen for its dark counterpart.
3. **Gate:** show you the variants, you pick one. I then `edit_screens` the
   other three to match, fold the final values back into `DESIGN.md`, and
   commit `Add design contract`. This is the only check-in before the final
   report.

### Phase 2: plan copy

Copy this file to `docs/plans/2026-10-24-ui-anysics-mvp.md` (SDD scripts read
tasks from it), commit `Add MVP plan`.

### Phase 3: subagent-driven development

Per `references/subagent-driven-development/GUIDE.md`: ledger under
`.superpowers/sdd/`, `scripts/task-brief` per task, fresh implementer per
task, task review, fix loop, final whole-branch review.

Implementers are the external CLIs through
`~/.claude/skills/drixot-ui/scripts/agent.sh` (per your CLAUDE.md; never
Opus as a subagent): `luna` for solver, API and the interactive canvas and
exercise work; `grok` for scaffold, theming and wiring; `gemini` for the
second-opinion visual review against Stitch screenshots. Task reviewers run
on the `Agent` tool with `model: sonnet`. Final review: `luna`.

Tracks run in parallel where files are disjoint: backend tasks 3 and 4 in a
second worktree while frontend tasks 5 to 8 run here; merge the backend
branch before task 8. Never two implementers in one worktree.

Every implementer prompt carries: `DESIGN.md` path ("visual contract, do not
invent tokens"), `references/taste/GUIDE.md` §4 and §9 as banned output,
`references/impeccable/reference/craft-floor.md`, the task's Stitch screen
id, and "reuse existing components and tokens; no new dependency".

### Global Constraints (binding for every task and reviewer)

- Commit messages: short imperative subject describing the change, no body
  unless necessary, no Claude / AI / tool attribution, no co-author trailers.
  One commit per task is the norm; two if a task has a natural seam.
- Comments: as few as possible. A `ponytail:` comment only where a real
  ceiling is cut on purpose.
- No new dependency beyond the stack list above without a ruling in the
  ledger.
- Visible text follows the zero-text rules above: wordmark, one feedback
  line, one-word tooltips on demand, physics notation. No labels,
  headings, helper text or empty-state copy. Every control has an
  `aria-label`. Feedback lines: no em-dashes or en-dashes, no emoji, name
  the problem and the recovery in one sentence.
- Every interactive element: hover, focus-visible (accent ring), active
  (`-translate-y-px`), disabled, loading (skeleton, no spinner), empty and
  error states. 44px minimum hit area, 56px for the mode's primary action.
  Contrast ≥ 4.5:1 body, ≥ 3:1 large and for glyph strokes.
- Nothing is more than one click from the canvas; no nested menus.
- Keyboard: palette tools, inspector fields, mode switch, force menu and
  feedback steps all reachable and operable without a mouse.
- `prefers-reduced-motion` respected wherever motion exists.
- Every screen and state works in light and dark; no hard-coded colours in
  components or canvas code, tokens only.
- Physics values display in Geist Mono with units (`m = 2.0 kg`, `θ = 30°`,
  `μs = 0.40`).
- Scene JSON field names identical in TS and pydantic.
- Tests are the smallest runnable check that fails if the logic breaks:
  pytest for solver and API, vitest for validation, geometry and compare,
  one Playwright smoke run against `ANYSICS_LLM=stub`.

## Task 1: Scaffold both apps

Files: `frontend/*` (Vite React TS template, Tailwind v4 via
`@tailwindcss/vite`, shadcn init, react-konva + konva, zustand,
`@phosphor-icons/react`, `@fontsource-variable/bricolage-grotesque`,
`@fontsource-variable/geist`, `@fontsource-variable/geist-mono`, vitest,
`@playwright/test`), `backend/*` (uv project, Python 3.12, fastapi, uvicorn,
pydantic, sympy, sqlmodel, anthropic, pytest, httpx), root `.gitignore`,
`README.md` with the two run commands, Vite proxy `/api` → `localhost:8000`,
backend `GET /api/health`.

Acceptance: `pnpm dev` serves a blank page with the three fonts loaded;
`uv run uvicorn app.main:app` answers `/api/health`; `pnpm test` and
`uv run pytest` run green on one placeholder test each; `pnpm build` passes.
Commit: `Scaffold frontend and backend`.

## Task 2: Scene schema, presets and validation

Files: `scenes/*.json` (6 presets: flat block with push; incline block;
incline block + hanging mass, the running example; Atwood; incline + hanging
mass at the static boundary; flat block with friction that stays put),
`frontend/src/scene/types.ts`, `frontend/src/scene/validate.ts`,
`frontend/src/scene/presets.ts` (Vite `import.meta.glob`),
`backend/app/schemas.py`, `backend/tests/test_schemas.py`.

Acceptance: every preset parses on both sides; vitest covers each validation
rule with one failing and one passing case; pydantic rejects the same cases.
DESIGN.md section: none. Commit: `Add scene schema and presets`.

## Task 3: SymPy solver

Files: `backend/app/solver/{families.py,fbd.py,compare.py}`,
`backend/tests/test_solver.py`, `backend/tests/test_compare.py`.

Implements the solver output above for families A and B, the reference FBD
per body, `motion[]`, `unsupported` with reasons, and `compare(reference,
studentForces) → findings[]` with the matching rules above.

Acceptance: 12 hand-solved cases in the test file, including: flat block at
rest under a small push; incline that stays (|drive| = μs N exactly);
incline that slides down; incline + hanging mass that moves up the slope;
Atwood with m1 = m2 (static) and m1 ≠ m2; applied force that lifts the block
(unsupported); normal on a 30° incline equals mg cos 30°. Compare tests cover
each finding kind, including "Force of motion" → `extra` and a normal arrow
with magnitude mg on an incline → `wrong_magnitude`.
Commit: `Add mechanics solver and FBD comparison`.

## Task 4: API, LLM client and logging

Files: `backend/app/main.py`, `backend/app/llm.py` (Anthropic client,
tool-use with the Analysis schema, `ANYSICS_LLM=stub` path, hint phrasing),
`backend/app/hints.py` (template fallback per finding kind),
`backend/app/log.py` (SQLModel `Event` table, `anysics.db`),
`backend/tests/test_api.py`.

Routes exactly as in the API table. The key header is required on
`/api/analyze` and `/api/check` unless stub mode. Claude prompt for hints
must say the solver has already decided the student is wrong on this
specific force, so the hint never contradicts the finding, and must return
one question sentence and one explanation sentence per finding.

Acceptance: pytest with stub mode covers all four routes, a missing key →
401, an invalid scene → 422, an unsupported scene → 200 with
`supported: false`; one test patches the Anthropic client to return a
malformed answer and asserts a 502 with a one-line reason. Events table gets
one row per analyze/check call and one per posted client event.
Commit: `Add analyze, check and event API`.

## Task 5: Theme and app shell

Files: `frontend/src/index.css` (Tailwind v4 `@theme` tokens from
DESIGN.md as CSS variables on `:root` and `.dark`: colours, radii, fonts;
themed selection, caret, focus ring, scrollbar in both themes),
`frontend/src/theme.ts` (system preference + localStorage override, sets
`.dark` on `<html>` before first paint, exposes `useThemeTokens()` that
reads the variables for canvas code),
`frontend/src/components/ui/{button,dialog,popover,tooltip,skeleton,
toggle-group}.tsx` (shadcn, customised), `frontend/src/glyphs/tools.tsx`
(the five tool glyphs as React SVG, shared with the canvas elements in Task
6), `frontend/src/app/{App,TopBar,GlyphRail,PresetGrid,KeyGate,
SmallScreenNotice}.tsx`, `frontend/src/analyze/api.ts` (fetch helpers with
the key header), `frontend/src/events.ts`.

Shell layout: top bar flush with the top edge holding exactly five
controls: wordmark, mode switch (three glyphs: Build, Exercise, Analyze in a
toggle group), presets glyph that opens the 3 by 2 thumbnail grid, theme
glyph, key glyph (accent when a key is set, red when it failed). Glyph rail
flush with the left edge with the five tool glyphs at 56px. Canvas fills the
rest. A fixed primary-action slot bottom-centre of the canvas (empty in
Build; Check and Analyze live there in Tasks 7 and 8). No inspector.

KeyGate blocks the app until `/api/key/check` passes: key glyph, masked
field with `aria-label`, arrow-right submit glyph, external-link glyph to
the Anthropic console with a one-word tooltip, one feedback line that
appears only on failure. PresetGrid thumbnails are rendered from the preset
scenes with the same canvas elements (Task 6 provides them; Task 5 ships
the grid with placeholder tiles and the wiring).

Every control: `aria-label`, one-word tooltip on hover and focus, 44px hit
area. Painted strings on the whole shell: "AnySics" and nothing else.

Visual reference: Stitch Build screen (light and dark) and key dialog.
Acceptance: all states on every control in both themes; theme toggle
persists and follows the system when unset, with no flash on reload; 1280
and 768 layouts; 375 shows SmallScreenNotice (laptop glyph plus one
feedback line); keyboard path through top bar and rail with visible focus;
skeleton while the key check runs; a text census of the rendered shell
(innerText of `body`) equals "AnySics"; no Inter, no em-dashes.
Commit: `Add theme, app shell and key gate`.

## Task 6: Build mode canvas

Files: `frontend/src/canvas/Stage.tsx`,
`frontend/src/canvas/elements/{Surface,Block,Pulley,Rope,AppliedForce}.tsx`,
`frontend/src/canvas/Scrubber.tsx`, `frontend/src/canvas/Feedback.tsx`,
`frontend/src/scene/geometry.ts`, `frontend/src/scene/store.ts` (full
editing actions, localStorage autosave), PresetGrid thumbnails rendered
from the real elements, `frontend/src/scene/geometry.test.ts`.

Behaviour: drag a glyph from the rail onto the canvas (or click the glyph
then click the canvas); blocks snap onto the nearest surface and keep `s`;
inclines rotate about their base with an arc drag handle and a `θ`
scrubber; pulley sits at the top end of a surface or free; rope tool clicks
body → pulley → body with the rope drawn live from the pointer; applied
force tool clicks a body then drags out the arrow. Each tool previews in
accent before placement and confirms with a short scale-in. Invalid
connections turn red and show the one-line validation reason beside the
cursor through the Feedback popover.

Selecting an element shows its scrubbers beside it (block `m`; surface
`θ` `μs` `μk`; applied `F`; `g` fixed at the canvas corner). A scrubber is
notation plus a mono value, 44px tall; drag horizontally to change, click
to type, Enter or click away to commit, Escape to cancel. Massless rope and
frictionless pulley show a lock glyph with a one-word tooltip. Empty canvas
feed-forward: a dashed drop silhouette appears under the pointer while
dragging from the rail; nothing is painted when idle.

Canvas colours come from `useThemeTokens()` and the stage re-renders on
theme change.

Visual reference: Stitch Build screen (light and dark).
Acceptance: all six presets render correctly in both themes and as grid
thumbnails; scrubber edits re-render instantly; geometry tests for
point-on-surface, surface normal and rope path; keyboard: Tab reaches
elements, arrow keys nudge the selection, Enter opens its first scrubber,
Delete removes it; reduced motion drops the scale-in; painted strings on
the canvas are notation and values only.
Commit: `Add build mode canvas`.

## Task 7: Exercise mode

Files: `frontend/src/exercise/{ForceRing,StudentArrow}.tsx`,
`frontend/src/glyphs/forces.tsx`, `frontend/src/canvas/ForceArrow.tsx`,
store slice for student forces.

Behaviour: in Exercise mode clicking a body opens a radial ring of seven
force glyphs around it at equal distance (`mg`, `N`, `f`, `T`, `F`, motion
streaks, wind). Picking one places an arrow at a neutral angle; the student
drags its tip to set direction (no snapping). Then the canvas highlights
the candidate agents in accent (the surface, the rope, a hand glyph, an
Earth glyph at the bottom edge) and the student clicks the one that exerts
the force; the choice shows as a small agent glyph at the arrow's tail. An
optional magnitude scrubber sits at the arrow tip. The primary slot holds a
56px Check glyph; it posts to `/api/check`. Each finding pins a flag glyph
to its arrow (or to the body for `missing`); clicking the flag walks
question → explanation → dashed reference overlay. A clean check draws a
brief accent pulse around each correct arrow, nothing else.

Visual reference: Stitch Exercise screen.
Acceptance: all finding kinds render in both themes; the ring and the flag
flow are keyboard operable (arrow keys around the ring, Enter to pick,
Escape to close); skeleton over the primary slot during the check; a
network error shows one feedback line and turns the Check glyph into a
retry glyph; reduced motion drops the flag pulse; painted strings are
notation, values and feedback lines only.
Commit: `Add exercise mode and feedback`.

## Task 8: Analyze mode

Files: `frontend/src/analyze/{Playback,NetPullBar}.tsx`,
`frontend/src/analyze/animate.ts` (rAF loop with cleanup).

Behaviour: the primary slot holds a 56px play glyph; it posts to
`/api/analyze` and becomes a skeleton while waiting. Then the three beats
play as specified above. Results live on the diagram, not in a panel: `a`
with its value beside each moving body, `T` on the rope, the net-pull bar
under the surface with `F` and `f` glyphs at its ends and a lock glyph when
static. The AI's one-line hint appears as a feedback line anchored to the
bar. After playback the play glyph becomes replay; editing the scene clears
the result. Unsupported → one feedback line on the canvas. LLM failure →
one feedback line and the play glyph becomes retry.

Visual reference: Stitch Analyze screen.
Acceptance: beats play on all six presets in both themes; motion direction
matches `motion[]`; reduced-motion variant shows the ghost and displacement
arrow; rAF loop cancels on unmount and on mode change; painted strings are
notation, values and the hint only.
Commit: `Add analyze playback`.

## Task 9: Event logging and smoke test

Files: wire `frontend/src/events.ts` into store actions (edits, mode
changes, checks, analyzes) with a 2 s batch flush and flush on
`visibilitychange`; `frontend/e2e/smoke.spec.ts`; `playwright.config.ts`
that starts both servers with `ANYSICS_LLM=stub`.

Acceptance: the smoke test loads the running-example preset from the grid,
enters a dummy key (stub mode accepts any), runs Analyze and asserts an
`a` value is painted; switches to Exercise, picks the motion-streaks glyph
from the ring, checks, and asserts one flag. A text-census assertion reads
`document.body.innerText` in each mode and allows only the wordmark,
notation, numbers with units and at most one feedback line. Events table
has rows afterwards.
Commit: `Log client events and add smoke test`.

### Phase 4: craft gates (me, on the whole branch)

Impeccable `audit` then `polish`; WCAG 2.2 AA pass on the four screens,
with special attention to icon-only controls (every one has an
`aria-label`, a tooltip on focus, and a 3:1 stroke contrast); ux-copy pass
on every feedback line and tooltip word; make-interfaces-feel-better pass;
a text census of every mode in both themes against the zero-text rules;
taste §14 pre-flight with each box ticked or its non-applicability written
down (marketing-only boxes do not apply to a tool). Fixes land as
`Polish ...` commits.

### Phase 5: prove

Run both servers. Screenshot Build, Exercise (with a flag open), Analyze
(mid-motion) and the key dialog at 1280 and 768 in light and dark, plus the
375 notice, with the T3 preview tools or chrome-devtools. Place each next to its Stitch
`get_screen` reference. One batched inspection pass, fix everything it
shows, one confirm pass, stop.

## Verification

1. `cd backend && uv run pytest` green (solver, compare, API).
2. `cd frontend && pnpm test && pnpm build` green.
3. `pnpm e2e` green with stub mode.
4. Manual with a real key: enter key → load running example → Analyze plays
   three beats → Exercise: draw gravity, normal, friction, "force of
   motion" on the incline block → Check flags the motion arrow and any
   missing tension → walk the four feedback steps → overlay matches the
   solver. Repeat the Analyze step after toggling to dark.
5. Screenshot set from Phase 5 attached to the final report.
6. Demo readiness: a fresh clone follows README from zero to a running app
   in two commands per side; all six presets load; the key dialog accepts
   a real key; `anysics.db` fills with events.
7. Zero-text check: with no element selected and no feedback showing, the
   painted text in every mode is exactly "AnySics" plus `g = 9.8 m/s²`.

## Not in this MVP

Chat panel, spring, stacked or side-by-side blocks, accounts, scene
sharing, the 30-problem evaluation harness (pandas/SciPy), French UI.
