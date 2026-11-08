import { bodyPose, forceEdgePoint, pulleyRadius, ropePath, sceneBounds, slopeUnit, surfaceEnd } from "../scene/geometry";
import type { Scene } from "../scene/types";
import type { Analysis } from "./api";
import { displacementAt, ropeDisplacements } from "./displacement";
import { overlaps } from "./beats";

export type LabelRect = { x: number; y: number; width: number; height: number };
export type AnalyzeLabel = LabelRect & { kind: "acceleration" | "force" | "tension"; text: string; bodyId?: string; color: "ink" | "force-friction" | "force-applied" | "force-tension" | "force-normal" | "force-gravity" };

export function placeLabel(candidates: LabelRect[], occupied: LabelRect[]) {
  return candidates.find((candidate) => !occupied.some((item) => overlaps(candidate, item))) ?? candidates[0];
}

function rectAround(x: number, y: number, width: number, height: number, pad = 0): LabelRect {
  return { x: Math.min(x, x + width) - pad, y: Math.min(y, y + height) - pad, width: Math.abs(width) + pad * 2, height: Math.abs(height) + pad * 2 };
}

function segmentRect(x1: number, y1: number, x2: number, y2: number, pad = 6): LabelRect {
  return { x: Math.min(x1, x2) - pad, y: Math.min(y1, y2) - pad, width: Math.abs(x2 - x1) + pad * 2, height: Math.abs(y2 - y1) + pad * 2 };
}

export function arrowBelowByBody(scene: Scene, answer: Analysis, scale = 1) {
  const below: Record<string, number> = {};
  for (const force of answer.forces) {
    const body = scene.bodies.find(({ id }) => id === force.bodyId);
    if (!body) continue;
    const pose = bodyPose(scene, body), start = forceEdgePoint(pose, force.angleDeg, pose.rotationDeg);
    const length = Math.max(24, Math.min(160, force.magnitude * 3)) / scale;
    const tipY = start.y + Math.sin(-force.angleDeg * Math.PI / 180) * length;
    below[body.id] = Math.max(below[body.id] ?? 0, tipY - pose.y, 0);
  }
  return below;
}

export function endSceneForAnswer(scene: Scene, answer: Analysis, scale = 1): Scene {
  const limits = arrowBelowByBody(scene, answer, scale);
  const moves = answer.motion.flatMap((motion) => {
    const body = scene.bodies.find(({ id }) => id === motion.bodyId);
    return body ? [{ body, motion }] : [];
  });
  const linked = scene.ropes.length && moves.length > 1
    ? ropeDisplacements(scene, moves.map(({ body, motion }) => ({ body, directionDeg: motion.directionDeg })), answer.acceleration, 2, limits)
    : [];
  const bodies = scene.bodies.map((body) => {
    const index = moves.findIndex(({ body: candidate }) => candidate.id === body.id);
    if (index < 0) return body;
    const { motion } = moves[index];
    const shift = linked.length ? linked[index] : displacementAt(scene, body, motion.directionDeg, answer.acceleration, 1, limits[body.id] ?? 0);
    if (body.surfaceId) {
      const surface = scene.surfaces.find(({ id }) => id === body.surfaceId);
      if (surface) {
        const unit = slopeUnit(surface);
        return { ...body, s: Math.max(0, Math.min(1, body.s + (shift.x * unit.x + shift.y * unit.y) / surface.length)) };
      }
    }
    return { ...body, x: body.x + shift.x, y: body.y + shift.y };
  });
  return { ...scene, bodies };
}

function labelCandidates(x: number, y: number, width: number, height: number, direction: { x: number; y: number }) {
  const norm = Math.hypot(direction.x, direction.y) || 1, along = { x: direction.x / norm, y: direction.y / norm }, across = { x: -along.y, y: along.x };
  return [18, 34].flatMap((distance) => [
    { x: along.x * distance, y: along.y * distance }, { x: -along.x * distance, y: -along.y * distance },
    { x: across.x * distance, y: across.y * distance }, { x: -across.x * distance, y: -across.y * distance },
  ]).map((offset) => ({ x: x + offset.x - width / 2, y: y + offset.y - height / 2, width, height }));
}

export function layoutAnalyzeLabels(scene: Scene, answer: Analysis, scale: number, overlay: LabelRect[] = []): AnalyzeLabel[] {
  const occupied: LabelRect[] = [...overlay];
  for (const surface of scene.surfaces) {
    const end = surfaceEnd(surface);
    occupied.push(segmentRect(surface.x, surface.y, end.x, end.y, 5));
    if (surface.angleDeg > 0) occupied.push(rectAround(surface.x + 46, surface.y - 18, 38, 20, 2));
  }
  for (const pulley of scene.pulleys) { const radius = pulleyRadius(scene, pulley); occupied.push({ x: pulley.x - radius, y: pulley.y - radius, width: radius * 2, height: radius * 2 }); }
  for (const rope of scene.ropes) {
    const path = ropePath(scene, rope);
    for (let index = 0; index + 3 < path.length; index += 2) occupied.push(segmentRect(path[index], path[index + 1], path[index + 2], path[index + 3], 6));
  }
  const bodyRects = scene.bodies.map((body) => { const pose = bodyPose(scene, body); return { x: pose.x - 30, y: pose.y - 30, width: 60, height: 60 }; });
  occupied.push(...bodyRects);
  const forces = answer.forces.flatMap((force) => {
    const body = scene.bodies.find(({ id }) => id === force.bodyId);
    if (!body) return [];
    const pose = bodyPose(scene, body), start = forceEdgePoint(pose, force.angleDeg, pose.rotationDeg);
    const length = Math.max(24, Math.min(160, force.magnitude * 3)) / scale, angle = -force.angleDeg * Math.PI / 180;
    const end = { x: start.x + Math.cos(angle) * length, y: start.y + Math.sin(angle) * length };
    occupied.push(segmentRect(start.x, start.y, end.x, end.y, 9));
    return [{ force, body, end, direction: { x: Math.cos(angle), y: Math.sin(angle) } }];
  });
  const labels: AnalyzeLabel[] = [];
  if (answer.regime !== "static") {
    for (const { body } of answer.motion.flatMap((motion) => {
      const body = scene.bodies.find(({ id }) => id === motion.bodyId);
      return body ? [{ body }] : [];
    })) {
      const pose = bodyPose(scene, body), width = 128 / scale, height = 18 / scale;
      const motion = answer.motion.find(({ bodyId }) => bodyId === body.id)!;
      const radians = -motion.directionDeg * Math.PI / 180;
      const marker = { x: pose.x - Math.sin(radians) * 38 / scale + Math.cos(radians) * 30 / scale, y: pose.y + Math.cos(radians) * 38 / scale + Math.sin(radians) * 30 / scale };
      const candidates = labelCandidates(marker.x + 8 / scale, marker.y - 8 / scale, width, height, { x: Math.cos(radians), y: Math.sin(radians) });
      const rect = placeLabel(candidates, occupied);
      occupied.push(rect);
      labels.push({ ...rect, kind: "acceleration", text: `a ${answer.acceleration.toFixed(2)} m/s²`, bodyId: body.id, color: "ink" });
    }
  }
  for (const { force, end, direction } of forces) {
    if (force.type === "tension" && answer.tension != null && answer.tension > 0) continue;
    const symbol = ({ friction: "f", applied: "F", tension: "T", normal: "N", gravity: "mg" } as Record<string, string>)[force.type];
    if (!symbol) continue;
    const width = (symbol.length * 9 + 4) / scale, height = 16 / scale;
    const rect = placeLabel(labelCandidates(end.x, end.y, width, height, direction), occupied);
    occupied.push(rect);
    labels.push({ ...rect, kind: "force", text: symbol, bodyId: force.bodyId, color: `force-${force.type}` as AnalyzeLabel["color"] });
  }
  if (answer.tension != null && answer.tension > 0 && scene.ropes[0]) {
    const path = ropePath(scene, scene.ropes[0]);
    let longest = { x: path[0] ?? 0, y: path[1] ?? 0, dx: 1, dy: 0, length: 0 };
    for (let index = 0; index + 3 < path.length; index += 2) {
      const dx = path[index + 2] - path[index], dy = path[index + 3] - path[index + 1], length = Math.hypot(dx, dy);
      if (length > longest.length) longest = { x: (path[index] + path[index + 2]) / 2, y: (path[index + 1] + path[index + 3]) / 2, dx, dy, length };
    }
    const width = 88 / scale, height = 18 / scale;
    const rect = placeLabel(labelCandidates(longest.x, longest.y, width, height, { x: -longest.dy, y: longest.dx }), occupied);
    occupied.push(rect);
    labels.push({ ...rect, kind: "tension", text: `T ${answer.tension.toFixed(1)} N`, color: "force-tension" });
  }
  return labels;
}

export function analyzeEndBounds(scene: Scene, answer: Analysis, labels: AnalyzeLabel[], scale = 1) {
  const endScene = endSceneForAnswer(scene, answer, scale), bounds = sceneBounds(endScene);
  for (const force of answer.forces) {
    const body = endScene.bodies.find(({ id }) => id === force.bodyId);
    if (!body) continue;
    const pose = bodyPose(endScene, body), start = forceEdgePoint(pose, force.angleDeg, pose.rotationDeg), length = Math.max(24, Math.min(160, force.magnitude * 3)) / scale;
    const angle = -force.angleDeg * Math.PI / 180;
    bounds.minX = Math.min(bounds.minX, start.x + Math.cos(angle) * length - 12);
    bounds.maxX = Math.max(bounds.maxX, start.x + Math.cos(angle) * length + 12);
    bounds.minY = Math.min(bounds.minY, start.y + Math.sin(angle) * length - 12);
    bounds.maxY = Math.max(bounds.maxY, start.y + Math.sin(angle) * length + 12);
  }
  for (const label of labels) {
    bounds.minX = Math.min(bounds.minX, label.x); bounds.maxX = Math.max(bounds.maxX, label.x + label.width);
    bounds.minY = Math.min(bounds.minY, label.y); bounds.maxY = Math.max(bounds.maxY, label.y + label.height);
  }
  return bounds;
}

export function overlayPlacement(bounds: { minX: number; minY: number; maxX: number; maxY: number }, viewport: { width: number; height: number }, overlay: { width: number; height: number }) {
  const bandTop = viewport.height - 104, belowTop = bounds.maxY + 24;
  const left = Math.max(8, Math.min(viewport.width - overlay.width - 8, (bounds.minX + bounds.maxX - overlay.width) / 2));
  if (belowTop + overlay.height <= bandTop) return { left, top: belowTop, side: false };
  const sideRoom = bounds.minX - overlay.width - 24, aboveTop = bounds.minY - 24 - overlay.height;
  if (sideRoom < 8 && aboveTop >= 8) return { left, top: aboveTop, side: false };
  const sideLeft = Math.max(8, sideRoom);
  return { left: Math.min(viewport.width - overlay.width - 8, sideLeft), top: Math.max(8, Math.min(viewport.height - overlay.height - 8, (bounds.minY + bounds.maxY - overlay.height) / 2)), side: true };
}
