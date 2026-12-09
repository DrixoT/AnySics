import { flagOffset, forceLabelBox, forceSymbol } from "../canvas/forces";
import { BODY_SIZE, bodyPose, forceEdgePoint, isRound } from "../scene/geometry";
import type { Scene } from "../scene/types";
import type { Analysis, StudentForce } from "../analyze/api";
import { rectDistance, rectSegmentDistance } from "../analyze/labels";

export type Point = { x: number; y: number };
export type FlagBody = Point & { id: string; halfSize: number; rotationDeg: number };
/**
 * `label`: the box the arrow's symbol is painted in, in screen px. `mark`, when an arrow's mark is not placed off its tip:
 * the point of the arrow it is tied to (`tie`), and the way it goes from there (toward `at`), its first choice being
 * just past `at`. The `a` arrow, beside its body, takes its mark past whichever of its ends is further from the body.
 */
export type FlagArrow = { id: string; bodyId?: string; start: Point; tip: Point; angleDeg: number; label?: Point & { width: number; height: number }; mark?: { at: Point; tie: Point } };
/** `half`: half the mark's size in px. A flag is a 44px target (22, the default); a check mark is a 22px disc (11) and sits closer to its arrowhead. */
export type FlagAnchor = { key: string; bodyId: string; studentForceId: string | null; half?: number };
export type FlagPosition = Point & { key: string };
export type FlagObstacle = Point & { radius: number };
/** A drawn line on the canvas (a surface, a wedge's side, a rope), in screen px: marks keep off it. */
export type FlagSegment = { from: Point; to: Point };

export function agentChoicePoints(tip: Point, body: Point, count: number, size: { width: number; height: number }) {
  const outward = Math.atan2(tip.y - body.y, tip.x - body.x);
  const points = Array.from({ length: count }, (_, index) => {
    const angle = outward + (index - (count - 1) / 2) * .6;
    return { x: tip.x + Math.cos(angle) * 96, y: tip.y + Math.sin(angle) * 96 };
  });
  const dx = Math.max(0, 26 - Math.min(...points.map(({ x }) => x))) - Math.max(0, Math.max(...points.map(({ x }) => x)) - size.width + 26);
  const dy = Math.max(0, 26 - Math.min(...points.map(({ y }) => y))) - Math.max(0, Math.max(...points.map(({ y }) => y)) - size.height + 110);
  return points.map(({ x, y }) => ({ x: x + dx, y: y + dy }));
}

/** Distance from a point to a line segment. */
export function segmentDistance(point: Point, from: Point, to: Point) {
  const dx = to.x - from.x, dy = to.y - from.y;
  const t = Math.max(0, Math.min(1, ((point.x - from.x) * dx + (point.y - from.y) * dy) / (dx * dx + dy * dy || 1)));
  return Math.hypot(point.x - from.x - t * dx, point.y - from.y - t * dy);
}
const liesOn = (point: Point, from: Point, to: Point) => segmentDistance(point, from, to) < 2 && Math.min(Math.hypot(point.x - from.x, point.y - from.y), Math.hypot(point.x - to.x, point.y - to.y)) > 6;
const distanceToArrow = (point: Point, arrow: FlagArrow) => segmentDistance(point, arrow.start, arrow.tip);

const CORNER_OUT = 14 / Math.SQRT2;

/** Whether segments ab and cd cross (touching ends do not count). */
export function crosses(a: Point, b: Point, c: Point, d: Point) {
  const side = (p: Point, q: Point, r: Point) => Math.sign((q.x - p.x) * (r.y - p.y) - (q.y - p.y) * (r.x - p.x));
  return side(a, b, c) * side(a, b, d) < 0 && side(c, d, a) * side(c, d, b) < 0;
}
const CORNERS: readonly [number, number][] = [[1, -1], [-1, -1], [1, 1], [-1, 1]];

/** Screen-space layout: reserve each mark's whole size (a flag's 44px target, a check's 22px disc), including around rotated bodies. */
export function layoutFlags(flags: FlagAnchor[], bodies: FlagBody[], arrows: FlagArrow[], size: { width: number; height: number }, previous: FlagPosition[] = [], obstacles: FlagObstacle[] = [], segments: FlagSegment[] = []): FlagPosition[] {
  const placed: (FlagPosition & { half: number })[] = [];
  // `tie`: the arrowhead a mark judges; no drawn line may cut between them, or the mark reads as judging that line. A
  // line the head itself lies on (friction along its slope) cuts nothing off: the mark may sit on either side of it.
  // A head at a line's end (a slope's corner) is not on it: there the other line meeting it would be cut across.
  const clear = (point: Point, half: number, ownBodyId?: string, tie?: Point) => point.x >= half && point.y >= half && point.x <= size.width - half && point.y <= size.height - half
    && placed.every((other) => Math.hypot(point.x - other.x, point.y - other.y) >= half + other.half)
    && obstacles.every((obstacle) => Math.hypot(point.x - obstacle.x, point.y - obstacle.y) >= obstacle.radius + half)
    && arrows.every((arrow) => distanceToArrow(point, arrow) >= half + 6)
    && segments.every(({ from, to }) => segmentDistance(point, from, to) >= half + 4 && (!tie || liesOn(tie, from, to) || !crosses(point, tie, from, to)))
    // A check mark is all disc, so it keeps off the symbols too; a flag's glyph is well inside its 44px target and its offset already clears them.
    && (half >= 22 || arrows.every(({ label }) => !label || rectDistance({ x: point.x, y: point.y, width: 0, height: 0 }, label) >= half + 2))
    && bodies.every((body) => {
      const rotation = body.rotationDeg * Math.PI / 180, dx = point.x - body.x, dy = point.y - body.y;
      const x = Math.abs(dx * Math.cos(rotation) + dy * Math.sin(rotation)), y = Math.abs(-dx * Math.sin(rotation) + dy * Math.cos(rotation));
      // A missing-forces pennant is a badge of its own block, so it may hug a corner without entering the mass label.
      return Math.hypot(Math.max(0, x - body.halfSize), Math.max(0, y - body.halfSize)) >= (body.id === ownBodyId ? 12 : half + 2);
    });
  // Keep surviving flags in place before searching for spaces for new ones.
  for (const flag of flags) {
    const old = previous.find(({ key }) => key === flag.key), half = flag.half ?? 22, ownBodyId = flag.studentForceId ? undefined : flag.bodyId;
    const tied = arrows.find(({ id }) => id === flag.studentForceId), tie = tied?.mark?.tie ?? tied?.tip;
    if (old && clear(old, half, ownBodyId, tie)) placed.push({ key: old.key, x: old.x, y: old.y, half });
  }
  for (const flag of flags) {
    if (placed.some(({ key }) => key === flag.key)) continue;
    const body = bodies.find(({ id }) => id === flag.bodyId), arrow = arrows.find(({ id }) => id === flag.studentForceId);
    if (!body) continue;
    const half = flag.half ?? 22, rotation = body.rotationDeg * Math.PI / 180, ownBodyId = flag.studentForceId ? undefined : flag.bodyId;
    let point: Point | undefined;
    if (!flag.studentForceId) {
      const cos = Math.cos(rotation), sin = Math.sin(rotation), reach = body.halfSize + CORNER_OUT;
      const bodyArrows = arrows.some((item) => item.bodyId !== undefined) ? arrows.filter((item) => item.bodyId === body.id) : arrows;
      let bestDistance = -1;
      for (const [sx, sy] of CORNERS) {
        const lx = sx * reach, ly = sy * reach;
        const candidate = { x: body.x + lx * cos - ly * sin, y: body.y + lx * sin + ly * cos };
        if (!clear(candidate, half, ownBodyId)) continue;
        const distance = bodyArrows.length ? Math.min(...bodyArrows.map((item) => distanceToArrow(candidate, item))) : Infinity;
        if (distance > bestDistance) { bestDistance = distance; point = candidate; }
      }
    }
    if (!point) {
      const offset = arrow && flagOffset(arrow.angleDeg, half * 2 + 2), tie = arrow?.mark?.tie ?? arrow?.tip;
      const out = arrow?.mark && { x: arrow.mark.at.x - arrow.mark.tie.x, y: arrow.mark.at.y - arrow.mark.tie.y }, outLength = out ? Math.hypot(out.x, out.y) || 1 : 1;
      const anchor = arrow?.mark && out ? { x: arrow.mark.at.x + out.x / outLength * (half + 2), y: arrow.mark.at.y + out.y / outLength * (half + 2) }
        : arrow && offset ? { x: arrow.tip.x + offset.x, y: arrow.tip.y + offset.y }
        : { x: body.x + Math.sin(rotation) * (body.halfSize + 48), y: body.y - Math.cos(rotation) * (body.halfSize + 48) };
      const origin = { x: Math.max(half, Math.min(size.width - half, anchor.x)), y: Math.max(half, Math.min(size.height - half, anchor.y)) };
      point = clear(origin, half, ownBodyId, tie) ? origin : undefined;
      for (let radius = 8; !point && radius <= Math.hypot(size.width, size.height); radius += 8) {
        for (let angle = 0; angle < 360; angle += 15) {
          const candidate = { x: origin.x + Math.sin(angle * Math.PI / 180) * radius, y: origin.y - Math.cos(angle * Math.PI / 180) * radius };
          if (clear(candidate, half, ownBodyId, tie)) { point = candidate; break; }
        }
      }
    }
    // shortcut: an occupied canvas omits unsafe targets, add overflow UI if dense scenes become supported.
    if (point) placed.push({ key: flag.key, ...point, half });
  }
  return placed.map(({ key, x, y }) => ({ key, x, y }));
}

/**
 * The magnitude chip (screen px) beyond a student arrow's symbol label, along the arrow, clamped inside the canvas;
 * `width` for another chip in its place (the moment chip). The label sits where ForceArrow draws it: 15 world units
 * past the tip, 13-unit mono text.
 */
export function magnitudeChipPlacement(tip: Point, angleDeg: number, scale: number, symbol: string, size: { width: number; height: number }, width = (symbol.length + 6) * 8 + 40) {
  const height = 44, gap = 8, radians = -angleDeg * Math.PI / 180, dx = Math.cos(radians), dy = Math.sin(radians);
  const label = { x: tip.x + dx * 15 * scale, y: tip.y + (dy * 15 - 8) * scale, width: symbol.length * 8 * scale, height: 16 * scale };
  // Distance from the tip to the label's far corner along the arrow, then half the chip's extent along it.
  const corners = [[label.x, label.y], [label.x + label.width, label.y], [label.x, label.y + label.height], [label.x + label.width, label.y + label.height]];
  const past = Math.max(0, ...corners.map(([x, y]) => (x - tip.x) * dx + (y - tip.y) * dy));
  const reach = past + gap + Math.abs(dx) * width / 2 + Math.abs(dy) * height / 2;
  return {
    left: Math.max(8, Math.min(size.width - width - 8, tip.x + dx * reach - width / 2)),
    top: Math.max(8, Math.min(size.height - height - 8, tip.y + dy * reach - height / 2)),
  };
}

/** Something the moment chip keeps `clear` px off: another arrow's shaft, an agent badge (a point), an axis. */
export type ChipObstacle = { from: Point; to: Point; clear: number };

/**
 * Where the Axes step's moment chip sits (top-left, screen px): beside the arrow's shaft on its clockwise side (the
 * moment's mark takes the other), at its middle, or further toward its head, or further out, whichever first keeps
 * clear of every obstacle (the other arrows, their badges, the axes); when none does, the one that comes least close.
 * Kept inside the canvas.
 */
export function momentChipPlacement(start: Point, tip: Point, angleDeg: number, size: { width: number; height: number }, width: number, obstacles: ChipObstacle[] = []) {
  const height = 44, gap = 14, radians = angleDeg * Math.PI / 180, nx = Math.sin(radians), ny = Math.cos(radians);
  const spot = ([along, out]: number[]) => {
    const at = { x: start.x + (tip.x - start.x) * along, y: start.y + (tip.y - start.y) * along }, reach = gap + out + Math.abs(nx) * width / 2 + Math.abs(ny) * height / 2;
    return {
      left: Math.max(8, Math.min(size.width - width - 8, at.x + nx * reach - width / 2)),
      top: Math.max(8, Math.min(size.height - height - 8, at.y + ny * reach - height / 2)),
    };
  };
  const spots = [[.5, 0], [.75, 0], [1, 0], [.5, 24], [.75, 24], [.5, 48]].map(spot);
  // How far a spot keeps beyond what each obstacle asks for, at its worst; a free spot's is at least 0.
  const margin = ({ left, top }: { left: number; top: number }) => Math.min(Infinity, ...obstacles.map(({ from, to, clear }) => rectSegmentDistance({ x: left, y: top, width, height }, { x1: from.x, y1: from.y, x2: to.x, y2: to.y }) - clear));
  return spots.find((spot) => margin(spot) >= 0) ?? spots.reduce((best, spot) => margin(spot) > margin(best) ? spot : best);
}

/**
 * The dashed reference arrows on `bodyId` at the overlay step, as drawn (world units). A tension label moves
 * 14 units off its arrow, to the upper (or right) side, because the rope runs along a tension arrow.
 */
export function referenceArrows(scene: Scene, reference: Analysis, bodyId: string, scale: number) {
  const body = scene.bodies.find(({ id }) => id === bodyId);
  if (!body) return [];
  const pose = bodyPose(scene, body);
  return reference.forces.filter((force) => force.bodyId === bodyId).map((force) => {
    const start = forceEdgePoint(pose, force.angleDeg, pose.rotationDeg, BODY_SIZE, isRound(body)), radians = -force.angleDeg * Math.PI / 180;
    let across = { x: Math.sin(radians), y: -Math.cos(radians) };
    if (across.y > 1e-6 || (Math.abs(across.y) <= 1e-6 && across.x < 0)) across = { x: -across.x, y: -across.y };
    const labelOffset = force.type === "tension" ? { x: across.x * 14, y: across.y * 14 } : undefined;
    return { force, start, length: Math.max(24, Math.min(160, force.magnitude * 3)) / scale, labelOffset };
  });
}

/** Student arrows on `bodyId` whose symbol sits within 12px of a reference symbol at the overlay step; their symbol hides. */
export function crowdedStudentSymbols(scene: Scene, students: StudentForce[], reference: Analysis, bodyId: string, scale: number) {
  const body = scene.bodies.find(({ id }) => id === bodyId);
  if (!body) return new Set<string>();
  const pose = bodyPose(scene, body);
  const references = referenceArrows(scene, reference, bodyId, scale).flatMap(({ force, start, length, labelOffset }) => {
    const symbol = forceSymbol(force.type);
    return symbol ? [forceLabelBox(start.x, start.y, force.angleDeg, length, symbol, labelOffset)] : [];
  });
  return new Set(students.filter((force) => {
    const symbol = forceSymbol(force.type);
    // The `a` arrow is drawn beside the body, away from the forces' arrows.
    if (force.bodyId !== bodyId || !symbol || force.type === "acceleration") return false;
    const start = forceEdgePoint(pose, force.angleDeg, pose.rotationDeg, BODY_SIZE, isRound(body)), box = forceLabelBox(start.x, start.y, force.angleDeg, 80 / scale, symbol);
    return references.some((other) => rectDistance(box, other) * scale < 12);
  }).map(({ id }) => id));
}

/** ✓ student arrows on `bodyId` that a reference arrow repeats (same type, within 10°): at the overlay step the reference head and label read alone. */
export function referenceMatches(correct: StudentForce[], reference: Analysis, bodyId: string) {
  const turn = (a: number, b: number) => Math.abs(((a - b) % 360 + 540) % 360 - 180);
  return new Set(correct.filter((force) => force.bodyId === bodyId && reference.forces.some((other) => other.bodyId === bodyId && other.type === force.type && turn(other.angleDeg, force.angleDeg) <= 10)).map(({ id }) => id));
}
