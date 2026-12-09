import { useSceneStore } from "../scene/store";
import type { Mode } from "../scene/store";
import type { Scene } from "../scene/types";
import type { StudentForce } from "../analyze/api";
import { PX_PER_METRE, SPRING_WIDTH, bodyName, elementBounds, isHeavy, isPendulum, isSeesaw, postMark, signed, springDimension, pulleyRadius, ropeDrawingPath, ropePath, springGeometry, standOf, surfaceEnd, surfaceNormal, tetherGeometry } from "../scene/geometry";
import { isMoving, swingOf } from "../scene/validate";
import { placeLabel, type LabelRect, type Segment } from "../analyze/labels";
import { Trash } from "@phosphor-icons/react";
import { useEffect, useRef, useState } from "react";
import { useHistory } from "../scene/history";
import { Button } from "../components/ui/button";
import { Tooltip, TooltipContent, TooltipTrigger } from "../components/ui/tooltip";
import "./build.css";
import { forceNames } from "../glyphs/forces";
import { applicationPoints, pointName } from "../exercise/points";
import { frameOf, originName } from "../exercise/frame";
import { useFrameFocus } from "../exercise/FrameAxes";
import { MOMENT_NAMES } from "../exercise/moments";
import { Feedback } from "./Feedback";
import { CHIP_HEIGHT, LINE_ROOM, Scrubber, type Kind } from "./Scrubber";
import { RegimeStrip } from "./RegimeStrip";
import { ShapePicker } from "./ShapePicker";
import { TetherEndPicker } from "./TetherEndPicker";
import { shapeable } from "./placement";
import { stripRange } from "./regimeSweep";
import type { StageTransform } from "./camera";
import type { BuildState } from "./useBuildState";

const idealizationChip = "pointer-events-auto absolute z-20 rounded-[6px] border border-hairline bg-panel px-1.5 font-mono text-[12px] tabular-nums text-muted";

type Point = { x: number; y: number };
/** What the cluster must clear; `normal` (a block on a surface) sends it out from the surface, else it goes beside. */
export type ClusterAvoid = { normal?: Point; segments: Segment[]; rects: LabelRect[] };

/** A rope's points as the canvas draws it (world): to the wheel, around it in short steps, and on to the other block. */
function ropePoints(scene: Scene, rope: Scene["ropes"][number]): Point[] {
  const drawn = ropeDrawingPath(scene, rope);
  if (!drawn) { const path = ropePath(scene, rope); return Array.from({ length: Math.floor(path.length / 2) }, (_, i) => ({ x: path[i * 2], y: path[i * 2 + 1] })); }
  // The canvas arc's sweep: clockwise (growing angles, y down) unless anticlockwise, the short way round either way.
  const turn = 2 * Math.PI, ahead = ((drawn.endAngle - drawn.startAngle) % turn + turn) % turn, sweep = drawn.anticlockwise ? ahead - turn : ahead;
  const arc = Array.from({ length: 9 }, (_, i) => { const angle = drawn.startAngle + sweep * i / 8; return { x: drawn.center.x + Math.cos(angle) * drawn.radius, y: drawn.center.y + Math.sin(angle) * drawn.radius }; });
  return [drawn.start, ...arc, drawn.end];
}

/** The ropes (and ropes to a post), surfaces, spring dimensions, pulleys and blocks (screen px) that what Build places beside an element must clear. */
function sceneObstacles(scene: Scene, toScreen: (x: number, y: number) => Point, except?: string): { segments: Segment[]; rects: LabelRect[] } {
  const segment = (a: Point, b: Point) => { const p = toScreen(a.x, a.y), q = toScreen(b.x, b.y); return { x1: p.x, y1: p.y, x2: q.x, y2: q.y }; };
  const box = (id: string) => { const b = elementBounds(scene, id)!, min = toScreen(b.minX, b.minY), max = toScreen(b.maxX, b.maxY); return { x: min.x, y: min.y, width: max.x - min.x, height: max.y - min.y }; };
  const dimensions = scene.springs.flatMap((spring) => { const layout = springGeometry(scene, spring); return layout ? [springDimension(layout)] : []; });
  return {
    segments: [
      ...scene.ropes.flatMap((rope) => { const points = ropePoints(scene, rope); return points.slice(1).map((point, i) => segment(points[i], point)); }),
      ...scene.surfaces.map((item) => segment(item, surfaceEnd(item))),
      ...scene.tethers.flatMap((tether) => {
        const layout = tetherGeometry(scene, tether); if (!layout) return [];
        // A pendulum's stand: its foot, its post and its arm out to the hook.
        const stand = standOf(scene, tether), mark = postMark(layout);
        if (stand) return [segment(layout.post, layout.face), segment({ x: stand.foot.from, y: stand.footY }, { x: stand.foot.to, y: stand.footY }), segment({ x: stand.postX, y: stand.footY }, { x: stand.postX, y: stand.armY }), segment({ x: stand.postX, y: stand.armY }, { x: stand.hookX, y: stand.armY })];
        return [segment(layout.post, layout.face), segment(mark.start, mark.end)];
      }),
      // A spring's x dimension line.
      ...dimensions.map((dim) => segment(dim.from, dim.to)),
    ],
    rects: [...[...scene.pulleys, ...scene.bodies, ...scene.pieces ?? []].filter(({ id }) => id !== except).map(({ id }) => box(id)), ...dimensions.map((dim) => { const p = toScreen(dim.value.x - 48, dim.value.y - 8), q = toScreen(dim.value.x + 48, dim.value.y + 8); return { x: p.x, y: p.y, width: q.x - p.x, height: q.y - p.y }; })],
  };
}

/**
 * What a selected element's cluster must clear (screen px). For a block on a surface, also the surface's outward
 * normal; a pulley has none, since its cluster goes beside it on whichever side its ropes leave clear.
 */
export function clusterAvoid(scene: Scene, elementId: string, toScreen: (x: number, y: number) => Point): ClusterAvoid | undefined {
  // A pulley's, and a pendulum's (its stand, rope and ball), go beside them on a side clear of the rest.
  if (scene.pulleys.some(({ id }) => id === elementId) || scene.tethers.some((tether) => tether.id === elementId && isPendulum(tether))) return sceneObstacles(scene, toScreen);
  // A spring's cluster goes out from its block's surface too, so its k chip never covers the block it is stretched by; so
  // does a rope to a post's.
  const bodyId = [...scene.springs, ...scene.tethers].find(({ id }) => id === elementId)?.bodyId ?? elementId;
  // Dominoes and bricks stand on a surface as a block does, so their cluster goes out from it too.
  const pieces = scene.pieces?.find(({ id }) => id === elementId), body = scene.bodies.find(({ id }) => id === bodyId);
  const surface = scene.surfaces.find(({ id }) => id === (pieces?.surfaceId ?? body?.surfaceId));
  if (!(body || pieces) || !surface) return undefined;
  return { normal: surfaceNormal(surface), ...sceneObstacles(scene, toScreen) };
}

/**
 * Where a pulley's μ 0 chip sits (screen px): just off the top of the wheel, on its upper right unless a rope, another
 * element or the selection cluster is there, then its upper left, then above either, a little higher if a rope still
 * runs just under it.
 */
export function pulleyChipSpot(scene: Scene, pulley: Scene["pulleys"][number], toScreen: (x: number, y: number) => Point, cluster?: LabelRect) {
  const center = toScreen(pulley.x, pulley.y), radius = toScreen(pulley.x + pulleyRadius(scene, pulley), pulley.y).x - center.x, width = 36, height = 20;
  const right = center.x + radius + 5, left = center.x - radius - 5 - width, top = center.y - radius;
  const spots = [top, top - 4 - height, top - 16 - height].flatMap((y) => [{ x: right, y }, { x: left, y }]);
  const { segments, rects } = sceneObstacles(scene, toScreen, pulley.id);
  return placeLabel(spots.map((spot) => ({ ...spot, width, height })), { segments, rects: cluster ? [...rects, cluster] : rects }, 4);
}

/** How tall the selection cluster stands (px): `rows` 44px controls 4px apart, `tall` of them value chips with their line. */
export const clusterHeight = (rows: number, tall = 0) => rows * 48 - 4 + tall * LINE_ROOM;

/**
 * Where the selected element's scrubbers and delete sit. With an `avoid` normal (a block on a surface) they go out
 * along it, sliding along the surface to clear ropes and pulleys, inside the canvas; otherwise beside, above or below,
 * on the first side clear of what `avoid` lists (a pulley's ropes) when it is given. `tall` of the rows are value
 * chips, which stand taller for their line.
 */
export function selectionCluster(bounds: { minX: number; minY: number; maxX: number; maxY: number }, size: { width: number; height: number }, rows: number, avoid?: ClusterAvoid, tall = 0) {
  if (avoid?.normal) {
    const width = rows === 1 ? 44 : 144, height = clusterHeight(rows, tall), normal = avoid.normal, along = { x: -normal.y, y: normal.x };
    const center = { x: (bounds.minX + bounds.maxX) / 2, y: (bounds.minY + bounds.maxY) / 2 };
    const out = Math.abs(normal.x) * ((bounds.maxX - bounds.minX + width) / 2) + Math.abs(normal.y) * ((bounds.maxY - bounds.minY + height) / 2);
    const candidates = [16, 40].flatMap((gap) => [0, 1, -1, 2, -2].map((slide) => ({
      x: center.x + normal.x * (out + gap) + along.x * slide * 56 - width / 2, y: center.y + normal.y * (out + gap) + along.y * slide * 56 - height / 2, width, height,
    }))).filter((rect) => rect.x >= 8 && rect.y >= 8 && rect.x + rect.width <= size.width - 8 && rect.y + rect.height <= size.height - 8);
    if (candidates.length) { const rect = placeLabel(candidates, avoid, 8); return { left: rect.x, top: rect.y, width, flexDirection: "column" as const }; }
  }
  let width = rows === 1 ? 44 : 144, height = clusterHeight(rows, tall);
  const right = bounds.maxX + 16, left = bounds.minX - 16 - width;
  if (avoid) {
    const middle = Math.max(8, Math.min(size.height - height - 8, (bounds.minY + bounds.maxY - height) / 2)), centre = Math.max(8, Math.min(size.width - width - 8, (bounds.minX + bounds.maxX - width) / 2));
    const candidates = [{ x: right, y: middle }, { x: left, y: middle }, { x: centre, y: bounds.minY - height - 16 }, { x: centre, y: bounds.maxY + 16 }]
      .map((spot) => ({ ...spot, width, height })).filter((rect) => rect.x >= 8 && rect.y >= 8 && rect.x + rect.width <= size.width - 8 && rect.y + rect.height <= size.height - 8);
    if (candidates.length) { const rect = placeLabel(candidates, avoid, 8); return { left: rect.x, top: rect.y, width, flexDirection: "column" as const }; }
  }
  const beside = right + width <= size.width - 8 ? right : left >= 8 ? left : null;
  const horizontal = beside === null && bounds.minY - height - 16 < 8 && bounds.maxY + height + 16 > size.height - 8;
  if (horizontal) { width = (rows - 1) * 148 + 44; height = tall ? CHIP_HEIGHT : 44; }
  const top = beside === null ? bounds.minY - height - 16 >= 8 ? bounds.minY - height - 16 : bounds.maxY + 16 : (bounds.minY + bounds.maxY - height) / 2;
  return { left: beside ?? Math.max(8, Math.min(size.width - width - 8, bounds.minX)), top: Math.max(8, Math.min(size.height - height - 8, top)), width, flexDirection: horizontal ? "row" as const : "column" as const };
}

/** The g scrubber, the selected element's scrubber chips and the pulley/rope idealization chips. */
export function BuildScrubbers({ build, scene, mode, transform, size }: { build: BuildState; scene: Scene; mode: Mode; transform: StageTransform; size: { width: number; height: number } }) {
  const { selectionId, hoverId, editorFor, setEditorFor, chips } = build;
  // The regime strip follows the value last hovered or focused, else the element's first value that can tip the scene.
  const [stripFor, setStripFor] = useState<{ id: string; kind: Kind } | null>(null);
  // The solver's regimes are for a scene let go from rest, so a scene with a body already moving shows none.
  const still = !scene.bodies.some(isMoving);
  const stripKind = !still ? undefined : chips.find((chip) => stripFor?.id === selectionId && chip.kind === stripFor.kind && stripRange(chip.kind, chip.value))?.kind ?? chips.find((chip) => stripRange(chip.kind, chip.value))?.kind;
  const bounds = selectionId && elementBounds(scene, selectionId);
  const min = bounds && transform.worldToScreen(bounds.minX, bounds.minY), max = bounds && transform.worldToScreen(bounds.maxX, bounds.maxY);
  // A body that may roll gets its shape picker under its values.
  const selectedBody = scene.bodies.find(({ id }) => id === selectionId), shaped = selectedBody && shapeable(scene, selectedBody) ? selectedBody : undefined;
  // A rope to a post on a surface gets the end it is tied at.
  const tether = scene.tethers.find(({ id }) => id === selectionId), tiedEnd = tether && tether.end !== "hook" ? tether : undefined;
  const rows = chips.length + 1 + (stripKind ? 2 : 0) + (shaped ? 1 : 0) + (tiedEnd ? 1 : 0);
  const cluster = min && max && selectionCluster({ minX: min.x, minY: min.y, maxX: max.x, maxY: max.y }, size, rows, selectionId ? clusterAvoid(scene, selectionId, transform.worldToScreen) : undefined, chips.length);
  const clusterRect = mode === "build" && cluster ? { x: cluster.left, y: cluster.top, width: cluster.width, height: cluster.flexDirection === "row" ? chips.length ? CHIP_HEIGHT : 44 : clusterHeight(rows, chips.length) } : undefined;
  return <>
    {selectionId === "__gravity" && mode === "build" && <Scrubber kind="g" value={scene.g} editable={mode === "build"} open={editorFor === "__gravity"} onCommit={() => setEditorFor(null)} style={{ left: 18, bottom: 52 }} />}
    {mode === "build" && cluster && <div className="build-selection absolute z-20 flex w-36 flex-col gap-1" style={cluster}>
      {chips.map((chip, index) => <div key={chip.kind} className="contents" onPointerEnter={() => selectionId && setStripFor({ id: selectionId, kind: chip.kind })} onFocusCapture={() => selectionId && setStripFor({ id: selectionId, kind: chip.kind })}>
        <Scrubber kind={chip.kind} id={chip.id} value={chip.value} min={chip.min} max={chip.max} label={chip.label} tip={chip.tip} icon={chip.icon} open={editorFor === selectionId && index === 0} onCommit={() => setEditorFor(null)} style={{ position: "relative", width: 144, minWidth: 144 }} />
      </div>)}
      {/* One strip under the values, describing the one last hovered or focused, so no chip moves under the pointer. */}
      {(() => { const chip = chips.find((item) => item.kind === stripKind); return chip && selectionId && <RegimeStrip key={`${selectionId}-${chip.kind}`} scene={scene} elementId={selectionId} kind={chip.kind} value={chip.value} />; })()}
      {shaped && <ShapePicker body={shaped} />}
      {tiedEnd && <TetherEndPicker scene={scene} tether={tiedEnd} />}
      <Tooltip><TooltipTrigger asChild><Button variant="outline" size="icon" aria-label="Delete" className="build-delete shadow-sm focus-visible:outline focus-visible:outline-2 focus-visible:outline-accent" onClick={(event) => { const canvas = event.currentTarget.closest<HTMLElement>('[aria-label="Canvas"]'); if (selectionId) useSceneStore.getState().remove(selectionId); canvas?.focus({ preventScroll: true }); }}><Trash size={20} /></Button></TooltipTrigger><TooltipContent>Delete</TooltipContent></Tooltip>
    </div>}
    {scene.pulleys.filter((item) => item.id === selectionId || item.id === hoverId).map((pulley) => {
      const spot = pulleyChipSpot(scene, pulley, transform.worldToScreen, clusterRect);
      return <span key={`ideal-${pulley.id}`} title="Frictionless" aria-label="Frictionless" className={idealizationChip} style={{ left: spot.x, top: spot.y }}>μ 0</span>;
    })}
    {scene.ropes.filter((item) => item.id === selectionId || item.id === hoverId).map((rope) => {
      // The middle point of the path (an x, so an even index into the flat list).
      const path = ropePath(scene, rope), index = 2 * Math.floor(path.length / 4), point = transform.worldToScreen(path[index] ?? 0, path[index + 1] ?? 0);
      return <span key={`ideal-${rope.id}`} title="Massless" aria-label="Massless" className={idealizationChip} style={{ left: point.x, top: point.y }}>m 0 kg</span>;
    })}
    {scene.tethers.filter((item) => item.id === selectionId || item.id === hoverId).map((tether) => {
      // Massless, as a rope is: just clear of the rope on the side away from the surface (beside a hook's rope).
      const layout = tetherGeometry(scene, tether); if (!layout) return null;
      const lift = 8, point = transform.worldToScreen((layout.post.x + layout.face.x) / 2 + layout.normal.x * lift, (layout.post.y + layout.face.y) / 2 + layout.normal.y * lift);
      return <span key={`ideal-${tether.id}`} title="Massless" aria-label="Massless" className={idealizationChip} style={{ left: point.x, top: point.y, transform: layout.hook ? "translate(-100%, -50%)" : "translate(-50%, -100%)" }}>m 0 kg</span>;
    })}
    {scene.springs.filter((item) => item.id === selectionId || item.id === hoverId).map((spring) => {
      // Just clear of the coil on the side away from the surface, as the rope's chip clears the rope.
      const layout = springGeometry(scene, spring); if (!layout) return null;
      const lift = SPRING_WIDTH + 4, point = transform.worldToScreen((layout.post.x + layout.face.x) / 2 + layout.normal.x * lift, (layout.post.y + layout.face.y) / 2 + layout.normal.y * lift);
      return <span key={`ideal-${spring.id}`} title="Massless" aria-label="Massless" className={idealizationChip} style={{ left: point.x, top: point.y, transform: "translate(-50%, -100%)" }}>m 0 kg</span>;
    })}
  </>;
}

/** The build validation line, anchored to the offending element. */
export function BuildFeedback({ build, mode, size }: { build: BuildState; mode: Mode; size: { width: number; height: number } }) {
  return <Feedback issue={mode === "build" ? build.issue : null} anchor={{ x: build.screenAnchor.x + 18, y: build.screenAnchor.y - 34 }} canvas={size} />;
}

/** A pendulum's rope as the screen reader hears it: `Pendulum, θ 30°, L 3.0 m`. */
export function pendulumSpeech(scene: Scene, tether: Scene["tethers"][number]) {
  const bob = scene.bodies.find(({ id }) => id === tether.bodyId), length = bob ? Math.hypot(bob.x - tether.hookX!, bob.y - tether.hookY!) / PX_PER_METRE : 0;
  return `Pendulum, θ ${Math.round(swingOf(scene, tether) ?? 0)}°, L ${length.toFixed(1)} m`;
}

/** A spring's state as the screen reader hears it: `Spring, k 10 N/m, x = 1.00 m`. */
export function springSpeech(scene: Scene, spring: Scene["springs"][number]) {
  const layout = springGeometry(scene, spring);
  return `Spring, k ${spring.k.toFixed(0)} N/m${layout ? `, x = ${signed(layout.x)} m` : ""}`;
}

const PICK_TOOLS = ["spring", "rope", "applied"];

/**
 * Screen-reader buttons for every canvas element; in exercise a block opens its force ring and each drawn force is
 * listed too. With a pick tool armed in build (spring, rope, push) a block or pulley button picks it as a click would,
 * and focusing it shows the same preview as the pointer's hover. A spring's button carries its k and x, and its block's
 * button is described by the same words; a pulley's carries its mass M when it has one.
 */
export function CanvasElementButtons({ scene, mode, studentForces, openRing, build, onInspect }: { scene: Scene; mode: Mode; studentForces: StudentForce[]; openRing: (bodyId: string) => void; build?: BuildState; onInspect?: (bodyId: string) => void }) {
  const picking = mode === "build" && !!build?.tool && PICK_TOOLS.includes(build.tool);
  const axesStep = useSceneStore((state) => state.exerciseStep) === "axes", studentFrame = useSceneStore((state) => state.studentFrame), frame = axesStep ? frameOf(scene, studentFrame) : null;
  const springOf = (bodyId: string) => scene.springs.find((spring) => spring.bodyId === bodyId);
  const items = [
    ...scene.bodies.map((item) => { const base = scene.bodies.find(({ id }) => id === item.onBodyId); return { id: item.id, label: base ? `Block ${item.label}, on block ${base.label}` : `${bodyName(item)} ${item.label}`, describedBy: springOf(item.id) && `spring-state-${springOf(item.id)!.id}` }; }),
    ...scene.surfaces.map((item) => ({ id: item.id, label: isSeesaw(item) ? `Seesaw, pivot ${(item.pivot! * item.length / PX_PER_METRE).toFixed(1)} m from its left end${Math.round(item.angleDeg) ? `, tilted ${Math.abs(Math.round(item.angleDeg))}° with its ${item.angleDeg > 0 ? "right" : "left"} end up` : ""}` : "Surface" })),
    // A pulley with mass says it, as a spring says its k.
    ...scene.pulleys.map((item) => ({ id: item.id, label: isHeavy(item) ? `Pulley, M ${(item.mass ?? 0).toFixed((item.mass ?? 0) >= 1000 ? 0 : 1)} kg` : "Pulley" })),
    ...scene.ropes.map((item) => ({ id: item.id, label: item.pulleyId === null ? "Rope, tied straight" : "Rope" })),
    ...scene.springs.map((item) => ({ id: item.id, label: springSpeech(scene, item) })),
    ...scene.tethers.map((item) => ({ id: item.id, label: isPendulum(item) ? pendulumSpeech(scene, item) : item.end === "hook" ? "Rope, tied to a hook" : "Rope, tied to a post" })),
    ...(scene.pieces ?? []).map((item) => ({ id: item.id, label: item.kind === "dominoes" ? `Dominoes, ${item.count}` : `Bricks, ${item.count} long and ${item.rows ?? 1} high` })),
    ...scene.appliedForces.map((item) => ({ id: item.id, label: "Applied force" })),
    { id: "__gravity", label: "Gravity" },
  ] as { id: string; label: string; describedBy?: string }[];
  const pick = (id: string) => {
    const body = scene.bodies.find((item) => item.id === id), pulley = scene.pulleys.find((item) => item.id === id);
    if (body) build!.pickBody(body); else if (pulley) build!.clickPulley(pulley);
  };
  return <div className="sr-only">
    {scene.springs.map((spring) => <span key={spring.id} id={`spring-state-${spring.id}`} hidden>{springSpeech(scene, spring)}</span>)}
    {items.map((item) => <button key={item.id} data-body-id={scene.bodies.some(({ id }) => id === item.id) ? item.id : undefined} className="canvas-element-button" aria-label={item.label} aria-describedby={item.describedBy}
      onFocus={() => { if (picking) build!.setHoverId(item.id); else useSceneStore.getState().select(item.id); }} onBlur={() => { if (picking) build!.setHoverId(null); }}
      onClick={() => { if (picking) pick(item.id); else if (mode === "exercise" && scene.bodies.some((body) => body.id === item.id)) openRing(item.id); else if (mode === "analyze" && onInspect && scene.bodies.some((body) => body.id === item.id)) onInspect(item.id); else useSceneStore.getState().select(item.id); }} />)}
    {mode === "exercise" && studentForces.map((force) => {
      const body = scene.bodies.find(({ id }) => id === force.bodyId), at = body && force.at ? pointName(applicationPoints(scene, body), force.at) : "";
      // In the Axes step an arrow also says the moment it is marked with, and M marks it.
      const moment = axesStep && force.moment ? `, ${MOMENT_NAMES[force.moment].toLowerCase()}` : "";
      // The `a` arrow is aimed only: it acts at no point and has no moment.
      const acceleration = force.type === "acceleration";
      return <button key={force.id} data-student-force-id={force.id} className="canvas-element-button" aria-label={`${forceNames[force.type]}, ${((Math.round(force.angleDeg) % 360) + 360) % 360}°${at ? `, ${at}` : ""}${moment}`} aria-description={acceleration ? "Arrow keys aim it, Shift for 1°" : axesStep ? "Arrow keys aim it, Shift for 1°; P moves where it acts; M marks its moment" : "Arrow keys aim it, Shift for 1°; P moves where it acts"} aria-keyshortcuts={acceleration ? "ArrowLeft ArrowRight Delete" : axesStep ? "ArrowLeft ArrowRight P Shift+P M Shift+M Delete" : "ArrowLeft ArrowRight P Shift+P Delete"} onFocus={() => useSceneStore.getState().selectStudentForce(force.id)} onClick={() => useSceneStore.getState().selectStudentForce(force.id)} />;
    })}
    {/* The scene's axes, in the Axes step: the arrow keys turn them, P moves their origin, Home puts them back. */}
    {mode === "exercise" && axesStep && frame && <button data-frame className="canvas-element-button" aria-label={`Axes, x at ${Math.round(frame.deg) % 360}°, origin ${originName(scene, frame)}`} aria-description="Arrow keys turn them, Shift for 1°; P moves their origin; Home puts them back where the app placed them" aria-keyshortcuts="ArrowLeft ArrowRight P Shift+P Home"
      onFocus={() => { useSceneStore.getState().selectStudentForce(null); useFrameFocus.setState({ focused: true }); }} onBlur={() => useFrameFocus.setState({ focused: false })} />}
  </div>;
}

/**
 * One polite live region for a spring's state: after a nudge, or once a drag or scrub ends, it says the new `x` (or
 * `k` when that changed), the last value only. Not a status line, so the one feedback line stays the only one.
 */
export function SpringAnnouncer({ scene }: { scene: Scene }) {
  const gesture = useHistory((state) => state.gesture), last = useRef<Record<string, { k: number; x: string }>>({});
  const [text, setText] = useState("");
  useEffect(() => {
    if (gesture) return;
    const next: typeof last.current = {};
    let said = "";
    for (const spring of scene.springs) {
      const layout = springGeometry(scene, spring), x = layout ? signed(layout.x) : "", before = last.current[spring.id];
      next[spring.id] = { k: spring.k, x };
      if (before && before.k !== spring.k) said = `k ${spring.k.toFixed(0)} N/m`;
      else if (before && before.x !== x) said = `x = ${x} m`;
    }
    last.current = next;
    if (said) setText(said);
  }, [scene, gesture]);
  return <div aria-live="polite" data-spring-state className="sr-only">{text}</div>;
}
