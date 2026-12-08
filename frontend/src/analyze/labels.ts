import { BODY_SIZE, SPRING_WIDTH, bodyPose, cliffDepth, forceAnchor, fulcrumOf, isWall, pieceCorners, piecePoses, postMark, pulleyRadius, ropePath, sceneBounds, signed, slopeUnit, springDimension, springGeometry, springPoints, standOf, supportSurface, surfaceEnd, surfaceNormal, tetherGeometry, tetherPoints } from "../scene/geometry";
import { pieceSize } from "../scene/validate";
import { physicsRun, physicsSceneAt } from "./physics";
import type { Body, Pieces, Rope, Scene, Spring, Surface, Tether } from "../scene/types";
import type { Analysis } from "./api";
import { accelerationOf, FORCE_ARROW_MAX_WORLD, movesOf, runEnd, runSceneAt } from "./displacement";
import { overlaps } from "./beats";
import { answerAt, springRun, springSceneAt, type ShownAnalysis } from "./oscillation";
import { FLUID_RUN_SECONDS, RUN_SECONDS } from "./displacement";
import { fluidRunOf } from "./drag";

export type LabelRect = { x: number; y: number; width: number; height: number };
export type Segment = { x1: number; y1: number; x2: number; y2: number };
export type AnalyzeLabel = LabelRect & { kind: "acceleration" | "velocity" | "force" | "tension" | "stretch"; text: string; bodyId?: string; color: "ink" | "force-friction" | "force-applied" | "force-tension" | "force-normal" | "force-gravity" | "force-spring" | "force-buoyancy" | "force-drag"; marker?: Segment; vector?: Segment;
  /** Draws its `a` marker or `v` lane but no text: the badge is shown once, on another body tied to this one. */
  hidden?: boolean };
type Point = { x: number; y: number };
type Obstacles = { segments: Segment[]; rects: LabelRect[] };

/** Screen px an `a` label keeps from arrows, ropes, bodies and surfaces. */
export const LABEL_CLEARANCE = 12;
/** Screen length of the dashed acceleration marker. */
export const MARKER_LENGTH = 44;
/** Screen px between the `a` marker and the `v` lane outside it; the `v` arrow reaches MARKER_LENGTH at the end of the run. */
export const VELOCITY_LANE = 14;
/** The `v` label reserves room for its widest reading; AnalyzeLayer writes the value at the current time. */
export const VELOCITY_TEMPLATE = "v = 00.00 m/s";
/** The stretch readout reserves room for its widest reading. */
export const STRETCH_TEMPLATE = "x = -0.00 m";
/** Screen px a `v` or `a` label starts with: a 12px line sample of its arrow and 6px of air. */
export const LINE_SAMPLE = 18;

const segment = (a: Point, b: Point): Segment => ({ x1: a.x, y1: a.y, x2: b.x, y2: b.y });
const unit = (x: number, y: number) => { const length = Math.hypot(x, y) || 1; return { x: x / length, y: y / length }; };

/** Each AI force arrow as AnalyzeLayer draws it: tail on the body edge, screen length from the magnitude. */
function forceSegments(scene: Scene, answer: ShownAnalysis, _scale = 1) {
  return answer.forces.flatMap((force, index) => {
    const body = scene.bodies.find(({ id }) => id === force.bodyId);
    // A force that is momentarily zero (a spring crossing its natural length) has no arrow.
    if (!body || !(force.magnitude > 1e-9)) return [];
    // A spring run shares one scale over the run (a short arrow still keeps 14 units, so its head reads); others 3 units per newton.
    const length = answer.newtonLength ? Math.max(14, force.magnitude * answer.newtonLength) : Math.min(Math.max(24, Math.min(160, force.magnitude * 3)), FORCE_ARROW_MAX_WORLD);
    // Tail on the face it points out of, or drawn as a push when a touching or stacked block covers that face.
    const { start, end, direction, pushed } = forceAnchor(scene, body, force.angleDeg, length);
    return [{ index, force, body, start, length, direction, end, pushed }];
  });
}

/** Spacing (world units) between collinear arrows on one body that point the same way: a full head (11) plus its stroke (3). */
export const COLLINEAR_GAP = 14;

/**
 * Each AI force arrow as AnalyzeLayer draws it: tail on the body edge, length from the magnitude. Arrows on one body
 * that share a line of action and a direction (friction along a spring's push) are spread COLLINEAR_GAP apart across
 * that line, so each keeps its own shaft and head; every other arrow keeps its anchor.
 */
export function aiForceSegments(scene: Scene, answer: ShownAnalysis, scale = 1) {
  const segments = forceSegments(scene, answer, scale);
  // Arrows on one body that lie along one line and overlap (either way along it) form a group, spread across its first arrow's line.
  const overlap = (a: (typeof segments)[number], b: (typeof segments)[number]) => {
    if (a.body.id !== b.body.id) return false;
    const cross = (point: Point) => (point.x - a.start.x) * a.direction.y - (point.y - a.start.y) * a.direction.x;
    if (Math.abs(cross(b.start)) > 1 || Math.abs(cross(b.end)) > 1) return false;
    const along = (point: Point) => (point.x - a.start.x) * a.direction.x + (point.y - a.start.y) * a.direction.y;
    const low = Math.min(along(b.start), along(b.end)), high = Math.max(along(b.start), along(b.end));
    return Math.min(high, a.length) - Math.max(low, 0) > 1 || (Math.abs(along(b.start)) < 1 && Math.abs(cross(b.start)) < 1);
  };
  const groupOf = segments.map((_, index) => index);
  const root = (index: number): number => groupOf[index] === index ? index : root(groupOf[index]);
  segments.forEach((a, i) => segments.forEach((b, j) => { if (j > i && overlap(a, b)) groupOf[root(j)] = root(i); }));
  return segments.map((item, index) => {
    const group = segments.filter((_, other) => root(other) === root(index));
    if (group.length < 2) return item;
    const lead = group[0].direction, shift = (group.indexOf(item) - (group.length - 1) / 2) * COLLINEAR_GAP, across = { x: -lead.y * shift, y: lead.x * shift };
    return { ...item, start: { x: item.start.x + across.x, y: item.start.y + across.y }, end: { x: item.end.x + across.x, y: item.end.y + across.y } };
  });
}

/** A spring as drawn in Analyze, its post and coil, as one box (Analyze shows no `x` readout). */
export function springBox(scene: Scene, spring: Spring): LabelRect | null {
  const layout = springGeometry(scene, spring);
  if (!layout) return null;
  const points = [...springPoints(layout), layout.base.x, layout.base.y, layout.base.x + layout.normal.x * BODY_SIZE, layout.base.y + layout.normal.y * BODY_SIZE];
  const xs = points.filter((_, index) => index % 2 === 0), ys = points.filter((_, index) => index % 2 === 1);
  return { x: Math.min(...xs), y: Math.min(...ys), width: Math.max(...xs) - Math.min(...xs), height: Math.max(...ys) - Math.min(...ys) };
}

/** A rope to a post as drawn in Analyze, its post (or hook bar) and the rope, sagging or not, as one box. */
export function tetherBox(scene: Scene, tether: Tether): LabelRect | null {
  const layout = tetherGeometry(scene, tether);
  if (!layout) return null;
  const mark = postMark(layout), points = [...tetherPoints(layout, tether.length), mark.start.x, mark.start.y, mark.end.x, mark.end.y];
  // A pendulum's stand: its foot on the ground, its post and the arm out to the hook.
  const stand = standOf(scene, tether);
  if (stand) points.push(stand.foot.from, stand.footY, stand.foot.to, stand.footY + 10, stand.postX, stand.armY, stand.hookX, stand.armY);
  const xs = points.filter((_, index) => index % 2 === 0), ys = points.filter((_, index) => index % 2 === 1);
  return { x: Math.min(...xs), y: Math.min(...ys), width: Math.max(...xs) - Math.min(...xs), height: Math.max(...ys) - Math.min(...ys) };
}

/** What a surface stands on besides its line: a seesaw's fulcrum and ground, the ground under a landing across a gap. */
export function groundBoxes(scene: Scene, surface: Surface): LabelRect[] {
  const fulcrum = fulcrumOf(surface), cliff = cliffDepth(scene, surface), end = surfaceEnd(surface);
  return [
    ...(fulcrum ? [{ x: fulcrum.ground.from, y: fulcrum.pivot.y, width: fulcrum.ground.to - fulcrum.ground.from, height: fulcrum.groundY + 10 - fulcrum.pivot.y }] : []),
    ...(cliff > 0 ? [{ x: Math.min(surface.x, end.x), y: Math.min(surface.y, end.y), width: Math.abs(end.x - surface.x), height: cliff }] : []),
  ];
}

/** Axis-aligned box around a row of dominoes or a stack of bricks as they stand (or lie) in `scene`. */
export function piecesBox(scene: Scene, pieces: Pieces): LabelRect | null {
  const size = pieceSize(pieces), corners = piecePoses(scene, pieces).flatMap((pose) => pieceCorners(pose, size));
  if (!corners.length) return null;
  const xs = corners.map(({ x }) => x), ys = corners.map(({ y }) => y);
  return { x: Math.min(...xs), y: Math.min(...ys), width: Math.max(...xs) - Math.min(...xs), height: Math.max(...ys) - Math.min(...ys) };
}

/** Axis-aligned box around a (possibly rotated) body. */
export function bodyBox(scene: Scene, body: Body): LabelRect {
  const pose = bodyPose(scene, body), angle = pose.rotationDeg * Math.PI / 180;
  const extent = BODY_SIZE / 2 * (Math.abs(Math.cos(angle)) + Math.abs(Math.sin(angle)));
  return { x: pose.x - extent, y: pose.y - extent, width: extent * 2, height: extent * 2 };
}

/** Axis-aligned box around a surface as drawn: the slope, its base and the hatching 10 units under the base. */
export function surfaceBox(surface: Surface): LabelRect {
  const end = surfaceEnd(surface), left = Math.min(surface.x, end.x) - 9, top = Math.min(surface.y, end.y);
  // A wall's hatching is beside it, on either side.
  if (isWall(surface)) return { x: surface.x - 10, y: top, width: 20, height: Math.abs(end.y - surface.y) };
  return { x: left, y: top, width: Math.max(surface.x, end.x) - left, height: Math.max(surface.y, end.y) + 10 - top };
}

function pointSegmentDistance(point: Point, line: Segment) {
  const dx = line.x2 - line.x1, dy = line.y2 - line.y1, lengthSq = dx * dx + dy * dy;
  const t = lengthSq ? Math.max(0, Math.min(1, ((point.x - line.x1) * dx + (point.y - line.y1) * dy) / lengthSq)) : 0;
  return Math.hypot(point.x - line.x1 - t * dx, point.y - line.y1 - t * dy);
}

function crosses(a: Segment, b: Segment) {
  const side = (line: Segment, x: number, y: number) => Math.sign((line.x2 - line.x1) * (y - line.y1) - (line.y2 - line.y1) * (x - line.x1));
  return side(a, b.x1, b.y1) * side(a, b.x2, b.y2) < 0 && side(b, a.x1, a.y1) * side(b, a.x2, a.y2) < 0;
}

export function segmentDistance(a: Segment, b: Segment) {
  if (crosses(a, b)) return 0;
  return Math.min(pointSegmentDistance({ x: a.x1, y: a.y1 }, b), pointSegmentDistance({ x: a.x2, y: a.y2 }, b), pointSegmentDistance({ x: b.x1, y: b.y1 }, a), pointSegmentDistance({ x: b.x2, y: b.y2 }, a));
}

export function rectSegmentDistance(rect: LabelRect, line: Segment) {
  const inside = (x: number, y: number) => x >= rect.x && x <= rect.x + rect.width && y >= rect.y && y <= rect.y + rect.height;
  if (inside(line.x1, line.y1) || inside(line.x2, line.y2)) return 0;
  const left = rect.x, top = rect.y, right = rect.x + rect.width, bottom = rect.y + rect.height;
  return Math.min(...[[left, top, right, top], [right, top, right, bottom], [right, bottom, left, bottom], [left, bottom, left, top]].map(([x1, y1, x2, y2]) => segmentDistance({ x1, y1, x2, y2 }, line)));
}

export function rectDistance(a: LabelRect, b: LabelRect) {
  return Math.hypot(Math.max(0, b.x - a.x - a.width, a.x - b.x - b.width), Math.max(0, b.y - a.y - a.height, a.y - b.y - b.height));
}

function clearance(rect: LabelRect, obstacles: Obstacles) {
  return Math.min(Infinity, ...obstacles.segments.map((line) => rectSegmentDistance(rect, line)), ...obstacles.rects.map((item) => rectDistance(rect, item)));
}

/** The first candidate with `need` room around it, else the roomiest one. */
export function placeLabel(candidates: LabelRect[], obstacles: Obstacles, need: number) {
  let best = candidates[0], bestRoom = -1;
  for (const candidate of candidates) {
    const room = clearance(candidate, obstacles);
    if (room >= need) return candidate;
    if (room > bestRoom) { best = candidate; bestRoom = room; }
  }
  return best;
}

/** Boxes `gap` away from `point`, ahead along `along` first, then on the `across` side, then behind. */
function candidatesAround(point: Point, width: number, height: number, along: Point, across: Point, gaps: number[]) {
  const directions = [along, across, unit(along.x + across.x, along.y + across.y), unit(along.x - across.x, along.y - across.y), { x: -across.x, y: -across.y }, unit(-along.x + across.x, -along.y + across.y), unit(-along.x - across.x, -along.y - across.y), { x: -along.x, y: -along.y }];
  return gaps.flatMap((gap) => directions.map((direction) => {
    const reach = gap + Math.abs(direction.x) * width / 2 + Math.abs(direction.y) * height / 2;
    return { x: point.x + direction.x * reach - width / 2, y: point.y + direction.y * reach - height / 2, width, height };
  }));
}

export function arrowBelowByBody(scene: Scene, answer: Analysis, scale = 1) {
  const below: Record<string, number> = {};
  for (const { body, end } of aiForceSegments(scene, answer, scale)) below[body.id] = Math.max(below[body.id] ?? 0, end.y - bodyPose(scene, body).y, 0);
  return below;
}

/** The scene after `progress` (0..1) of the answer's motion, with the same clamps the animation uses. */
export function sceneAt(scene: Scene, answer: Analysis, progress: number, scale = 1): Scene {
  // What the physics engine plays out (dominoes, a pendulum, a seesaw, a car, a body let go moving) is its run's frame,
  // RUN_SECONDS per unit of progress like a spring's.
  const physics = physicsRun(scene);
  if (physics) return physicsSceneAt(scene, physics, progress * RUN_SECONDS);
  // A block on a spring oscillates instead: progress reads as RUN_SECONDS per unit, so it may pass 1.
  const run = springRun(scene, answer);
  if (run) return springSceneAt(scene, run, progress * RUN_SECONDS);
  // Each body at its own acceleration, all stopping together when the first meets a limit. A run in a fluid may last
  // past RUN_SECONDS (its drag slows it), so its progress may pass 1 as a spring's does.
  const moves = movesOf(scene, answer);
  if (!moves.length) return scene;
  const time = (moves.some((move) => move.fluid) ? Math.max(0, progress) : Math.max(0, Math.min(1, progress))) * RUN_SECONDS;
  return runSceneAt(scene, moves, time, runEnd(scene, moves, arrowBelowByBody(scene, answer, scale)), answer);
}

export function endSceneForAnswer(scene: Scene, answer: Analysis, scale = 1): Scene {
  const physics = physicsRun(scene);
  if (physics) return physicsSceneAt(scene, physics, physics.duration);
  const run = springRun(scene, answer);
  return sceneAt(scene, answer, run ? run.duration / RUN_SECONDS : FLUID_RUN_SECONDS / RUN_SECONDS, scale);
}

/** Screen-space unit vector the body actually travels along: the slope for a body on a surface. */
export function motionUnit(scene: Scene, body: Body, directionDeg: number) {
  const angle = directionDeg * Math.PI / 180, direction = { x: Math.cos(angle), y: -Math.sin(angle) };
  const surface = supportSurface(scene, body);
  // A seesaw's plank carries its load round with it as it turns: across the plank, not along it.
  if (!surface || surface.pivot != null) return direction;
  const slope = slopeUnit(surface), sign = direction.x * slope.x + direction.y * slope.y < 0 ? -1 : 1;
  return { x: slope.x * sign, y: slope.y * sign };
}

/**
 * The dashed `a` marker: parallel to the travel, beside the body on the side away from its surface
 * (or from the scene's middle), slid along the body to keep clear of force arrow anchors. The `v` lane runs
 * parallel just outside it, from the same tail, and must keep clear too.
 */
function accelerationMarker(scene: Scene, body: Body, directionDeg: number, scale: number, obstacles: Obstacles) {
  const pose = bodyPose(scene, body), along = motionUnit(scene, body, directionDeg), normal = { x: -along.y, y: along.x };
  const angle = pose.rotationDeg * Math.PI / 180, cos = Math.cos(angle), sin = Math.sin(angle);
  const extent = BODY_SIZE / 2 * (Math.abs(normal.x * cos + normal.y * sin) + Math.abs(-normal.x * sin + normal.y * cos));
  const surface = supportSurface(scene, body), bounds = sceneBounds(scene);
  const outward = surface ? surfaceNormal(surface) : { x: pose.x - (bounds.minX + bounds.maxX) / 2, y: pose.y - (bounds.minY + bounds.maxY) / 2 };
  const away = normal.x * outward.x + normal.y * outward.y < 0 ? -1 : 1;
  const half = MARKER_LENGTH / 2 / scale, offset = extent + 14 / scale, slide = half + 16 / scale;
  const candidates = [away, -away].flatMap((side) => [slide, -slide, 0].map((shift) => {
    const centre = { x: pose.x + normal.x * side * offset + along.x * shift, y: pose.y + normal.y * side * offset + along.y * shift };
    const lane = { x: normal.x * side * VELOCITY_LANE / scale, y: normal.y * side * VELOCITY_LANE / scale };
    const tail = { x: centre.x - along.x * half, y: centre.y - along.y * half }, head = { x: centre.x + along.x * half, y: centre.y + along.y * half };
    return { side: { x: normal.x * side, y: normal.y * side }, marker: segment(tail, head), velocity: segment({ x: tail.x + lane.x, y: tail.y + lane.y }, { x: head.x + lane.x, y: head.y + lane.y }) };
  }));
  const distance = (line: Segment) => Math.min(Infinity, ...obstacles.segments.map((item) => segmentDistance(line, item)), ...obstacles.rects.map((rect) => rectSegmentDistance(rect, line)));
  const room = ({ marker, velocity }: (typeof candidates)[number]) => Math.min(distance(marker), distance(velocity));
  const need = LABEL_CLEARANCE / scale;
  const chosen = candidates.find((candidate) => room(candidate) >= need) ?? candidates.reduce((best, candidate) => room(candidate) > room(best) ? candidate : best);
  return { ...chosen, along };
}

/** Everything drawn on the canvas that a label or marker must keep clear of, in world units. */
function sceneObstacles(scene: Scene, answer: Analysis, scale: number, overlay: LabelRect[]): Obstacles {
  const segments: Segment[] = [], rects: LabelRect[] = [...overlay];
  for (const surface of scene.surfaces) {
    const end = surfaceEnd(surface), base = surface.angleDeg > 0 ? { x: end.x, y: surface.y } : end;
    if (isWall(surface)) {
      // A wall: its line, and its hatching 10 units out on the side away from its blocks; no wedge and no θ.
      const toward = surfaceNormal(surface);
      segments.push(segment(surface, end), segment({ x: surface.x - toward.x * 10, y: surface.y - toward.y * 10 }, { x: end.x - toward.x * 10, y: end.y - toward.y * 10 }));
      continue;
    }
    segments.push(segment(surface, end), segment(surface, base), segment({ x: surface.x - 9, y: surface.y + 10 }, { x: base.x - 9, y: base.y + 10 }));
    if (surface.angleDeg > 0) { segments.push(segment(end, base)); rects.push({ x: surface.x + 36, y: surface.y - 30, width: 80, height: 30 }); }
  }
  for (const pulley of scene.pulleys) { const radius = pulleyRadius(scene, pulley); rects.push({ x: pulley.x - radius, y: pulley.y - radius - 16, width: radius * 2, height: radius * 2 + 16 }); }
  for (const rope of scene.ropes) {
    const path = ropePath(scene, rope);
    for (let index = 0; index + 3 < path.length; index += 2) segments.push({ x1: path[index], y1: path[index + 1], x2: path[index + 2], y2: path[index + 3] });
  }
  // A rope to a post as drawn (sagging once its block comes closer), and its post or hook bar.
  for (const tether of scene.tethers) {
    const layout = tetherGeometry(scene, tether);
    if (!layout) continue;
    const rope = tetherPoints(layout, tether.length), mark = postMark(layout);
    for (let index = 0; index + 3 < rope.length; index += 2) segments.push({ x1: rope[index], y1: rope[index + 1], x2: rope[index + 2], y2: rope[index + 3] });
    segments.push(segment(mark.start, mark.end));
  }
  for (const { start, end } of aiForceSegments(scene, answer, scale)) segments.push(segment(start, end));
  // A spring's natural-length tick and its x dimension: the line, its end ticks and its extensions.
  for (const layout of scene.springs.flatMap((spring) => springGeometry(scene, spring) ?? [])) {
    const dim = springDimension(layout);
    segments.push(segment({ x: layout.tick.x - layout.normal.x * 6, y: layout.tick.y - layout.normal.y * 6 }, { x: layout.tick.x + layout.normal.x * 10, y: layout.tick.y + layout.normal.y * 10 }), segment(...dim.restExtension));
    if (dim.span) segments.push(segment(dim.from, dim.to), segment(...dim.faceExtension), ...dim.ends.map((end) => segment(...end)));
  }
  // A spring as drawn: its post and the zigzag itself, so a label may sit just above or below the coil.
  for (const layout of scene.springs.flatMap((spring) => springGeometry(scene, spring) ?? [])) {
    const coil = springPoints(layout);
    for (let index = 0; index + 3 < coil.length; index += 2) segments.push({ x1: coil[index], y1: coil[index + 1], x2: coil[index + 2], y2: coil[index + 3] });
    segments.push(segment(layout.base, { x: layout.base.x + layout.normal.x * BODY_SIZE, y: layout.base.y + layout.normal.y * BODY_SIZE }));
  }
  return { segments, rects };
}

export function layoutAnalyzeLabels(scene: Scene, answer: ShownAnalysis, scale: number, overlay: LabelRect[] = [], softOverlay: LabelRect[] = []): AnalyzeLabel[] {
  const obstacles = sceneObstacles(scene, answer, scale, overlay), hardObstacles = { segments: [...obstacles.segments], rects: [...obstacles.rects] };
  obstacles.rects.push(...softOverlay);
  const boxes = scene.bodies.map((body) => ({ id: body.id, rect: bodyBox(scene, body) }));
  const moving = answer.regime === "static" ? [] : answer.motion.flatMap((motion) => {
    const body = scene.bodies.find(({ id }) => id === motion.bodyId);
    return body ? [{ body, motion }] : [];
  });
  const labels: AnalyzeLabel[] = [];
  // A spring's `x = 1.00 m` first, centred on its dimension line (then nearby), so every other label keeps clear of it.
  for (const layout of scene.springs.flatMap((spring) => springGeometry(scene, spring) ?? [])) {
    const dim = springDimension(layout), text = `x = ${signed(layout.x)} m`, width = (STRETCH_TEMPLATE.length * 8 + 4) / scale, height = 18 / scale, need = 2 / scale;
    // Its own side of the line, clear of the 5-unit end ticks (labels are sized in screen px, the line in world units).
    const mid = { x: (dim.from.x + dim.to.x) / 2, y: (dim.from.y + dim.to.y) / 2 }, reach = Math.max(4 / scale, 7) + (Math.abs(layout.normal.x) * width + Math.abs(layout.normal.y) * height) / 2;
    const centre = { x: mid.x + layout.normal.x * reach, y: mid.y + layout.normal.y * reach };
    // Centred, else slid along its own line (toward the post first, where no arrow is), else lifted further.
    const at = (slide: number, lift = 0) => ({ x: centre.x + layout.along.x * slide + layout.normal.x * lift - width / 2, y: centre.y + layout.along.y * slide + layout.normal.y * lift - height / 2, width, height });
    const slides = [0.25, 0.5, 0.75, 1].flatMap((k) => [-k * width, k * width]);
    const rect = placeLabel([at(0), ...slides.map((slide) => at(slide)), ...[12, 28].flatMap((lift) => [0, ...slides].map((slide) => at(slide, lift / scale)))], obstacles, need);
    obstacles.rects.push(rect);
    labels.push({ ...rect, kind: "stretch", text, color: "ink" });
  }
  const markers = moving.map(({ body, motion }) => {
    const placed = accelerationMarker(scene, body, motion.directionDeg, scale, { segments: obstacles.segments, rects: [...obstacles.rects, ...boxes.filter(({ id }) => id !== body.id).map(({ rect }) => rect)] });
    obstacles.segments.push(placed.marker, placed.velocity);
    return { body, ...placed };
  });
  obstacles.rects.push(...boxes.map(({ rect }) => rect));
  const place = (anchor: Point, text: string, along: Point, across: Point, need: number) => {
    const width = (text.length * 8 + 4) / scale, height = 18 / scale;
    const rect = placeLabel(candidatesAround(anchor, width, height, along, across, [need, need + 10 / scale, need + 24 / scale, need + 40 / scale, need + 56 / scale]), obstacles, need);
    obstacles.rects.push(rect);
    return rect;
  };
  const placeForce = (anchor: Point, text: string, along: Point, across: Point, arrow: { length: number; body: Body }) => {
    const width = (text.length * 8 + 4) / scale, height = 18 / scale, need = 6 / scale;
    // Nearest first: both sides of the arrow at one gap before either side further out, so a label never jumps over a
    // neighbouring arrow (a push into a wall beside the wall's normal force) when the other side of its own arrow is free.
    const ring = (gaps: number[], maxDistance: number) => gaps.flatMap((gap) => [across, { x: -across.x, y: -across.y }, along, { x: -along.x, y: -along.y }].map((direction) => {
      const reach = gap + Math.abs(direction.x) * width / 2 + Math.abs(direction.y) * height / 2;
      return { x: anchor.x + direction.x * reach - width / 2, y: anchor.y + direction.y * reach - height / 2, width, height };
    })).filter((candidate) => rectDistance(candidate, { ...anchor, width: 0, height: 0 }) <= maxDistance);
    // In a spring scene a short arrow (shorter than its label, or than 32px) keeps the label just beyond its head, lifted off the line of
    // action on the side away from the surface (past the coil first), so it reads as that arrow's and not a neighbour's.
    const surface = scene.surfaces.find(({ id }) => id === arrow.body.surfaceId), up = surface ? surfaceNormal(surface) : { x: 0, y: -1 };
    const beyond = scene.springs.length && (arrow.length < width || arrow.length * scale < 32) ? [SPRING_WIDTH + need + height / 2, height / 2 + need, 0].map((lift) => {
      const reach = need + Math.abs(along.x) * width / 2 + Math.abs(along.y) * height / 2;
      return { x: anchor.x + along.x * reach + up.x * lift - width / 2, y: anchor.y + along.y * reach + up.y * lift - height / 2, width, height };
    }).filter((candidate) => rectDistance(candidate, { ...anchor, width: 0, height: 0 }) <= 32 / scale) : [];
    const candidates = [...beyond, ...ring([need, need + 10 / scale, need + 20 / scale, need + 26 / scale], 32 / scale)];
    const fits = (candidate: LabelRect, set: Obstacles) => clearance(candidate, set) >= need;
    // Let a force label touch the faint start ghost before sending it far from its arrow tip.
    const hardWithLabels = { segments: hardObstacles.segments, rects: [...hardObstacles.rects, ...labels, ...boxes.map(({ rect }) => rect)] };
    // Then everything but the ghost (markers included), then only the hard obstacles.
    const noGhost = { segments: obstacles.segments, rects: [...hardWithLabels.rects, ...obstacles.rects.filter((rect) => !softOverlay.includes(rect))] };
    // A short arrow's label beyond its head may touch the ghost rather than move round to a spot nearer another arrow.
    const clear = candidates.find((candidate) => fits(candidate, obstacles)) && !beyond.some((candidate) => fits(candidate, obstacles))
      ? beyond.find((candidate) => fits(candidate, noGhost)) ?? candidates.find((candidate) => fits(candidate, obstacles))
      : candidates.find((candidate) => fits(candidate, obstacles));
    if (clear) { obstacles.rects.push(clear); return clear; }
    const near = candidates.find((candidate) => fits(candidate, noGhost)) ?? candidates.find((candidate) => fits(candidate, hardWithLabels)) ?? placeLabel(candidates, hardWithLabels, need);
    obstacles.rects.push(near);
    return near;
  };
  // `v` over `a` as one two-line badge, always in that order: the pair moves as a whole when space is short. Both lines
  // share one width, which starts with a line sample (solid for v, dashed for a) matching its arrow. Each block's `a` is its own.
  const line = 18 / scale, gap = 2 / scale, need = LABEL_CLEARANCE / scale;
  const badges = markers.map((item) => {
    const text = `a = ${signed(accelerationOf(answer, item.body.id))} m/s²`, width = (Math.max(text.length, VELOCITY_TEMPLATE.length) * 8 + 4 + LINE_SAMPLE) / scale;
    const badge = placeLabel(candidatesAround({ x: item.marker.x2, y: item.marker.y2 }, width, line * 2 + gap, item.along, item.side, [need, need + 10 / scale, need + 24 / scale, need + 48 / scale, need + 72 / scale]), obstacles, need);
    return { ...item, text, width, badge, room: clearance(badge, obstacles) };
  });
  // Blocks tied, touching or stacked that move with one speed and one acceleration share a single badge: it goes where it
  // has the most room, and the other blocks keep only their v and a arrows. Blocks that move apart each keep their own.
  const linked = badges.length > 1 && joined(scene) && badges.every(({ text }) => text === badges[0].text);
  const shown = linked ? badges.reduce((best, item) => item.room > best.room + 1e-9 ? item : best) : null;
  for (const item of badges) {
    const { body, marker, velocity, badge, text, width } = item;
    if (shown && item !== shown) {
      const middle = { x: (marker.x1 + marker.x2) / 2, y: (marker.y1 + marker.y2) / 2, width: 0, height: 0 };
      labels.push({ ...middle, kind: "velocity", text: VELOCITY_TEMPLATE, bodyId: body.id, color: "ink", vector: velocity, hidden: true });
      labels.push({ ...middle, kind: "acceleration", text, bodyId: body.id, color: "ink", marker, hidden: true });
      continue;
    }
    obstacles.rects.push(badge);
    labels.push({ x: badge.x, y: badge.y, width, height: line, kind: "velocity", text: VELOCITY_TEMPLATE, bodyId: body.id, color: "ink", vector: velocity });
    labels.push({ x: badge.x, y: badge.y + line + gap, width, height: line, kind: "acceleration", text, bodyId: body.id, color: "ink", marker });
  }

  // Every tension arrow reads T; each rope's value T = … N shows once, on its first hanging block's arrow, else by the rope.
  // A rope over a turning pulley with mass pulls its two sides differently, so each side's value goes on its own block's
  // arrow, and a rope to a post's goes on its block's arrow (first, so a lone rope's value never takes that arrow).
  const segments = aiForceSegments(scene, answer, scale), valued = new Map<(typeof segments)[number], number>(), told = new Set<string>();
  const pulls = ropeTensions(scene, answer);
  for (const { rope, tension, bodyId } of [...tetherTensions(scene, answer), ...pulls]) {
    const segment = bodyId
      ? segments.find((item) => item.force.type === "tension" && item.body.id === bodyId && item.force.exertedBy === rope.id && !valued.has(item))
      : segments.find((item) => item.force.type === "tension" && item.body.surfaceId === null && !valued.has(item) && (item.force.exertedBy === rope.id || scene.ropes.length === 1));
    if (segment) valued.set(segment, tension);
    if (segment || bodyId) told.add(rope.id);
  }
  for (const segment of segments) {
    // A push's label sits by its free tail, beyond it; any other arrow's by its head.
    const { force } = segment, end = segment.pushed ? segment.start : segment.end, direction = segment.pushed ? { x: -segment.direction.x, y: -segment.direction.y } : segment.direction;
    const symbol = ({ friction: "f", applied: "F", tension: "T", normal: "N", gravity: "mg", spring: "Fs", buoyancy: "Fb", drag: "Fd" } as Record<string, string>)[force.type];
    if (!symbol) continue;
    // A spring run's answer at an instant (one scale over the run) gives its spring arrow the force of that instant, and a
    // fluid run's its drag.
    const live = (force.type === "spring" || force.type === "drag") && answer.newtonLength !== undefined ? force.magnitude : undefined;
    const value = valued.get(segment), text = value !== undefined ? `T = ${value.toFixed(1)} N` : live !== undefined ? `${symbol} = ${live.toFixed(1)} N` : symbol;
    labels.push({ ...placeForce(end, text, direction, { x: -direction.y, y: direction.x }, segment), kind: value === undefined ? "force" : "tension", text, bodyId: force.bodyId, color: `force-${force.type}` as AnalyzeLabel["color"] });
  }
  for (const { rope, tension } of pulls) {
    if (told.has(rope.id)) continue;
    const path = ropePath(scene, rope);
    let longest = { x: path[0] ?? 0, y: path[1] ?? 0, dx: 1, dy: 0, length: 0 };
    for (let index = 0; index + 3 < path.length; index += 2) {
      const dx = path[index + 2] - path[index], dy = path[index + 3] - path[index + 1], length = Math.hypot(dx, dy);
      if (length > longest.length) longest = { x: (path[index] + path[index + 2]) / 2, y: (path[index + 1] + path[index + 3]) / 2, dx, dy, length };
    }
    const text = `T = ${tension.toFixed(1)} N`, across = unit(longest.dx, longest.dy);
    labels.push({ ...place(longest, text, unit(-longest.dy, longest.dx), across, 8 / scale), kind: "tension", text, color: "force-tension" });
  }
  return labels;
}

/**
 * Each taut rope's pull: from its own tension arrows, or the answer's single `T` when the scene has one rope. A rope
 * whose two sides pull differently (over a pulley with mass that turns) gives each side's, with the block it pulls.
 */
export function ropeTensions(scene: Scene, answer: Analysis): { rope: Rope; tension: number; bodyId?: string }[] {
  return scene.ropes.flatMap((rope) => {
    const sides = answer.forces.filter((force) => force.type === "tension" && force.exertedBy === rope.id && force.magnitude > 0);
    if (sides.length === 2 && Math.abs(sides[0].magnitude - sides[1].magnitude) >= 0.05) return sides.map((force) => ({ rope, tension: force.magnitude, bodyId: force.bodyId }));
    const tension = sides[0] ? sides[0].magnitude : scene.ropes.length === 1 ? answer.tension ?? 0 : 0;
    return tension > 0 ? [{ rope, tension }] : [];
  });
}

/** Each rope to a post that pulls: its pull, from its tension arrow on its block. */
export function tetherTensions(scene: Scene, answer: Analysis): { rope: Tether; tension: number; bodyId: string }[] {
  return scene.tethers.flatMap((tether) => {
    const pull = answer.forces.find((force) => force.type === "tension" && force.exertedBy === tether.id && force.bodyId === tether.bodyId && force.magnitude > 0);
    return pull ? [{ rope: tether, tension: pull.magnitude, bodyId: tether.bodyId }] : [];
  });
}

/** Whether some blocks are tied, stacked or touching: blocks that then share one acceleration share one badge. */
function joined(scene: Scene) {
  if (scene.ropes.length || scene.bodies.some((body) => body.onBodyId)) return true;
  return scene.surfaces.some((surface) => {
    const on = scene.bodies.filter((body) => body.surfaceId === surface.id).sort((first, second) => first.s - second.s);
    return on.some((body, index) => index > 0 && (body.s - on[index - 1].s) * surface.length - BODY_SIZE <= 1);
  });
}

/** The labels and `a` markers as AnalyzeLayer draws them: laid out on the final frame, then riding along with their body in `scene`. */
export function labelsNow(scene: Scene, origin: Scene, answer: Analysis, scale: number, overlay: LabelRect[] = [], t?: number): AnalyzeLabel[] {
  // A run the physics engine plays keeps the AI's labels where the scene was let go, as its arrows are: the `a` it starts
  // with, but no `v`, which the graphs give over the whole run.
  if (physicsRun(origin)) return hideCrowded(layoutAnalyzeLabels(origin, answer, scale, overlay).filter((label) => label.kind !== "velocity"));
  // Labels also keep off each moving body's dashed start ghost.
  const ghosts = answer.regime === "static" ? [] : answer.motion.flatMap(({ bodyId }) => { const body = origin.bodies.find(({ id }) => id === bodyId); return body ? [bodyBox(origin, body)] : []; });
  // A spring run's arrows and `a` change length and direction as it swings, and a fluid run's drag grows as its `a`
  // falls, so their labels are laid out on the frame at `t`.
  if (t !== undefined && (springRun(origin, answer) || fluidRunOf(origin, answer))) return layoutAnalyzeLabels(scene, answerAt(origin, answer, t), scale, overlay, ghosts);
  const endScene = endSceneForAnswer(origin, answer, scale);
  return hideCrowded(layoutAnalyzeLabels(endScene, answer, scale, overlay, ghosts).map((label) => {
    const now = label.bodyId && scene.bodies.find(({ id }) => id === label.bodyId), end = label.bodyId && endScene.bodies.find(({ id }) => id === label.bodyId);
    if (!now || !end) return label;
    const current = bodyPose(scene, now), final = bodyPose(endScene, end), dx = current.x - final.x, dy = current.y - final.y;
    const shift = (line?: Segment) => line && { x1: line.x1 + dx, y1: line.y1 + dy, x2: line.x2 + dx, y2: line.y2 + dy };
    return { ...label, x: label.x + dx, y: label.y + dy, marker: shift(label.marker), vector: shift(label.vector) };
  }));
}

/** Which labels win a spot when two meet: the v and a badge, then a spring's x, a tension with its value, a symbol. */
const LABEL_RANK: Record<AnalyzeLabel["kind"], number> = { velocity: 0, acceleration: 0, stretch: 1, tension: 2, force: 3 };

/**
 * Labels are laid out clear of each other on the final frame and then ride along with their own body, so mid-run two
 * blocks passing each other can bring their labels together. Where two drawn labels meet at the frame shown, the
 * lower-ranked one is hidden for that frame (its arrow stays); the badge's two lines stand or go together.
 */
export function hideCrowded(labels: AnalyzeLabel[]): AnalyzeLabel[] {
  const kept: AnalyzeLabel[] = [], hidden = new Set<AnalyzeLabel>();
  const order = labels.map((label, index) => ({ label, index })).sort((a, b) => LABEL_RANK[a.label.kind] - LABEL_RANK[b.label.kind] || a.index - b.index);
  for (const { label } of order) {
    if (label.hidden || label.width <= 0 || label.height <= 0) continue;
    // Labels of one body move together and were laid out clear of each other, so only other bodies' labels can meet them.
    if (kept.some((other) => !(label.bodyId !== undefined && label.bodyId === other.bodyId) && overlaps(label, other))) { hidden.add(label); continue; }
    kept.push(label);
  }
  // A badge is one unit: if either of its lines lost its spot, both go.
  for (const label of [...hidden]) if (label.kind === "velocity" || label.kind === "acceleration") for (const other of labels) if (sameBadge(label, other)) hidden.add(other);
  return labels.map((label) => hidden.has(label) ? { ...label, hidden: true } : label);
}

const sameBadge = (a: AnalyzeLabel, b: AnalyzeLabel) => a.bodyId === b.bodyId && a.bodyId !== undefined && (a.kind === "velocity" || a.kind === "acceleration") && (b.kind === "velocity" || b.kind === "acceleration");

/**
 * Where AI force `index`'s value chip (`chip` in world units) sits: the label candidates around its head,
 * kept clear of every label, `a` marker, body and arrow, and inside `canvas` when one fits.
 */
export function forceChipRect(scene: Scene, origin: Scene, answer: Analysis, scale: number, overlay: LabelRect[], index: number, chip: { width: number; height: number }, canvas?: LabelRect, t?: number) {
  const shown = t === undefined ? answer : answerAt(origin, answer, t), active = aiForceSegments(scene, shown, scale).find((item) => item.index === index);
  if (!active) return null;
  const labels = labelsNow(scene, origin, answer, scale, overlay, t), obstacles = sceneObstacles(scene, shown, scale, overlay);
  obstacles.rects.push(...labels, ...scene.bodies.map((body) => bodyBox(scene, body)));
  obstacles.segments.push(...labels.flatMap(({ marker, vector }) => [marker, vector].filter((line): line is Segment => !!line)));
  // By a push's free tail, else by the head.
  const need = 6 / scale, across = { x: -active.direction.y, y: active.direction.x }, tip = active.pushed ? active.start : active.end, away = active.pushed ? { x: -active.direction.x, y: -active.direction.y } : active.direction;
  const candidates = candidatesAround(tip, chip.width, chip.height, away, across, [need, need + 10 / scale, need + 24 / scale]);
  const inside = canvas ? candidates.filter((rect) => rect.x >= canvas.x && rect.y >= canvas.y && rect.x + rect.width <= canvas.x + canvas.width && rect.y + rect.height <= canvas.y + canvas.height) : candidates;
  return placeLabel(inside.length ? inside : candidates, obstacles, need);
}

export const GAUGE_SIZE = { width: 248, height: 44 };

/**
 * Where the net-force gauge and its hint sit, in canvas px. The gauge starts at `anchor` (under the driven body,
 * below the lowest surface) and moves to the nearest spot where it and one of its hint spots (below it, else beside
 * it) are inside the canvas, out of the bottom `reserve` (the action band) and clear of everything in `avoid`
 * (what the run sweeps: bodies, arrows, ropes, surfaces). Neither comes within 16px of the primary action.
 */
export function gaugePlacement({ anchor, canvas, hint, avoid = [], reserve = 0 }: { anchor: Point; canvas: { width: number; height: number }; hint: { width: number; height: number }; avoid?: LabelRect[]; reserve?: number }) {
  const margin = 8, gap = 12, gauge = GAUGE_SIZE, floor = canvas.height - Math.max(reserve, margin);
  const action = { x: canvas.width / 2 - 28 - 16, y: canvas.height - 24 - 56 - 16, width: 56 + 32, height: 56 + 32 };
  const inside = (rect: LabelRect) => rect.x >= margin && rect.y >= margin && rect.x + rect.width <= canvas.width - margin && rect.y + rect.height <= floor && !overlaps(rect, action);
  const left = Math.max(margin, Math.min(canvas.width - gauge.width - margin, anchor.x - gauge.width / 2));
  const top = Math.max(margin, Math.min(floor - gauge.height, anchor.y));
  const hintsAt = (x: number, y: number) => [
    { x, y: y + gauge.height + gap, pointer: "up" as const },
    { x: x + gauge.width + gap, y, pointer: "left" as const },
    { x: x - gap - hint.width, y, pointer: "right" as const },
  ].map((item) => ({ ...item, ...hint }));
  // Nearest spot first; if none is fully clear, the permitted spot (inside the canvas, out of the band) overlapping least.
  const pad = (rect: LabelRect) => ({ x: rect.x - 8, y: rect.y - 8, width: rect.width + 16, height: rect.height + 16 });
  const covered = (rect: LabelRect) => avoid.reduce((sum, item) => sum + overlapArea(pad(rect), item), 0);
  let best: { gauge: LabelRect; hint: ReturnType<typeof hintsAt>[number]; score: number } | null = null;
  for (const [dx, dy] of GRID) {
    const box = { x: left + dx, y: top + dy, ...gauge };
    if (!inside(box)) continue;
    const gaugeScore = covered(box);
    if (best && gaugeScore >= best.score) continue;
    for (const item of hintsAt(box.x, box.y)) {
      if (!inside(item) || overlaps(item, box)) continue;
      const score = gaugeScore + covered(item);
      if (!best || score < best.score) best = { gauge: box, hint: item, score };
      if (score === 0) return { gauge: box, hint: item };
    }
  }
  if (best) return { gauge: best.gauge, hint: best.hint };
  // A canvas too small for the pair at all: keep the gauge at its anchor.
  const box = { x: left, y: top, ...gauge };
  return { gauge: box, hint: hintsAt(left, top)[0] };
}

const overlapArea = (a: LabelRect, b: LabelRect) => Math.max(0, Math.min(a.x + a.width, b.x + b.width) - Math.max(a.x, b.x)) * Math.max(0, Math.min(a.y + a.height, b.y + b.height) - Math.max(a.y, b.y));
/** Offsets of a 24px search grid around the anchor, nearest first (vertical steps count 1.5 times). Built once. */
const GRID: [number, number][] = (() => {
  const grid: [number, number][] = [];
  for (let dx = -480; dx <= 480; dx += 24) for (let dy = -480; dy <= 480; dy += 24) grid.push([dx, dy]);
  return grid.sort((a, b) => Math.hypot(a[0], a[1] * 1.5) - Math.hypot(b[0], b[1] * 1.5));
})();
