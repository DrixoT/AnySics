import { Arrow, Group, Rect, Text } from "react-konva";
import { ForceArrow } from "../canvas/ForceArrow";
import { forceArrowGeometry, forceColor, forceSymbol } from "../canvas/forces";
import { bodyPose, forceEdgePoint, pulleyRadius, ropePath, slopeUnit, surfaceEnd } from "../scene/geometry";
import type { Body, Scene } from "../scene/types";
import type { ThemeTokens } from "../theme";
import type { Analysis } from "./api";
import { beats } from "./beats";
import { easeOutExpo } from "./animate";
import { displacementAt } from "./displacement";
import { placeLabel } from "./labels";

function accelerationLabel(scene: Scene, body: Body, answer: Analysis, scale: number, occupied: { x: number; y: number; width: number; height: number }[]) {
  const pose = bodyPose(scene, body), width = 128 / scale, height = 18 / scale;
  const candidates = [{ x: pose.x + 38 / scale, y: pose.y - 40 / scale }, { x: pose.x + 38 / scale, y: pose.y + 24 / scale }, { x: pose.x - width - 10 / scale, y: pose.y - 40 / scale }, { x: pose.x - width - 10 / scale, y: pose.y + 24 / scale }];
  const bodies = scene.bodies.map((item) => bodyPose(scene, item)).map((point) => ({ x: point.x - 30, y: point.y - 30, width: 60, height: 60 }));
  const heads = answer.forces.filter(({ bodyId }) => bodyId === body.id).map((force) => {
    const start = forceEdgePoint(pose, force.angleDeg, pose.rotationDeg), angle = -force.angleDeg * Math.PI / 180, length = Math.max(24, Math.min(160, force.magnitude * 3)) / scale;
    const x = start.x + Math.cos(angle) * length, y = start.y + Math.sin(angle) * length;
    return { x: x - 16 / scale, y: y - 16 / scale, width: 32 / scale, height: 32 / scale };
  });
  return placeLabel(candidates.map((candidate) => ({ ...candidate, width, height })), [...bodies, ...heads, ...occupied]);
}

export function AnalyzeLayer({ scene, origin, answer, elapsed, scale, reduced, tokens }: { scene: Scene; origin: Scene; answer: Analysis; elapsed: number; scale: number; reduced: boolean; tokens: ThemeTokens }) {
  const timing = beats(answer), order = [...new Set(answer.forces.map(({ bodyId }) => bodyId))];
  const occupied: { x: number; y: number; width: number; height: number }[] = scene.surfaces.map((surface) => {
    const end = surfaceEnd(surface), minX = Math.min(surface.x, end.x), minY = Math.min(surface.y, end.y), maxX = Math.max(surface.x, end.x), maxY = Math.max(surface.y, end.y);
    return { x: minX, y: minY, width: maxX - minX, height: maxY - minY };
  });
  for (const pulley of scene.pulleys) { const radius = pulleyRadius(scene, pulley); occupied.push({ x: pulley.x - radius, y: pulley.y - radius, width: radius * 2, height: radius * 2 }); }
  for (const rope of scene.ropes) {
    const path = ropePath(scene, rope);
    for (let i = 0; i + 3 < path.length; i += 2) occupied.push({ x: Math.min(path[i], path[i + 2]) - 4, y: Math.min(path[i + 1], path[i + 3]) - 4, width: Math.abs(path[i + 2] - path[i]) + 8, height: Math.abs(path[i + 3] - path[i + 1]) + 8 });
  }
  const arrows = answer.forces.map((force, index) => {
    const body = scene.bodies.find(({ id }) => id === force.bodyId); if (!body) return null;
    const bodyIndex = Math.max(0, order.indexOf(force.bodyId)), progress = reduced ? 1 : easeOutExpo((elapsed - bodyIndex * timing.stagger) / timing.arrows);
    const pose = bodyPose(scene, body), start = forceEdgePoint(pose, force.angleDeg, pose.rotationDeg);
    return <ForceArrow key={`ai-${force.bodyId}-${force.type}-${index}`} x={start.x} y={start.y} angleDeg={force.angleDeg} length={Math.max(24, Math.min(160, force.magnitude * 3)) / scale} color={forceColor(force.type, tokens)} aiMarker aiMarkerColor={tokens.accent} progress={progress} selectable={false} />;
  });
  const acceleration = answer.regime !== "static" ? answer.motion.flatMap((motion) => {
    const body = scene.bodies.find(({ id }) => id === motion.bodyId); if (!body) return [];
    const point = accelerationLabel(scene, body, answer, scale, occupied), width = 128 / scale, height = 18 / scale;
    occupied.push({ ...point, width, height });
    return [<Text key={`accel-${body.id}`} x={point.x} y={point.y} width={width} text={`a ${answer.acceleration.toFixed(2)} m/s²`} fontFamily="Geist Mono Variable" fontSize={13 / scale} fill={tokens.ink} listening={false} />];
  }) : [];
  const forceLabels = answer.forces.flatMap((force, index) => {
    const body = scene.bodies.find(({ id }) => id === force.bodyId); if (!body) return [];
    const pose = bodyPose(scene, body), length = Math.max(24, Math.min(160, force.magnitude * 3)) / scale, start = forceEdgePoint(pose, force.angleDeg, pose.rotationDeg), arrow = forceArrowGeometry(start.x, start.y, force.angleDeg, length), tip = { x: arrow.tipX, y: arrow.tipY }, mark = forceSymbol(force.type)!, width = (mark.length * 9 + 4) / scale, height = 16 / scale;
    const candidates = [{ x: tip.x + 8 / scale, y: tip.y - height / 2 }, { x: tip.x - width - 8 / scale, y: tip.y - height / 2 }, { x: tip.x + 8 / scale, y: tip.y - 22 / scale }, { x: tip.x - width - 8 / scale, y: tip.y + 8 / scale }];
    const bodyRects = scene.bodies.map((item) => bodyPose(scene, item)).map((point) => ({ x: point.x - 28, y: point.y - 28, width: 56, height: 56 }));
    const point = placeLabel(candidates.map((candidate) => ({ ...candidate, width, height })), [...bodyRects, ...occupied]);
    occupied.push({ ...point, width, height });
    return [<Text key={`force-label-${index}`} x={point.x} y={point.y} width={width} text={mark} fontFamily="Geist Mono Variable" fontSize={13 / scale} fill={forceColor(force.type, tokens)} listening={false} />];
  });
  let tension = null;
  if (answer.tension != null && answer.tension > 0 && scene.ropes[0]) {
    const path = ropePath(scene, scene.ropes[0]);
    let longest = { x: path[0] ?? 0, y: path[1] ?? 0, dx: 1, dy: 0, length: 0 };
    for (let i = 0; i + 3 < path.length; i += 2) {
      const dx = path[i + 2] - path[i], dy = path[i + 3] - path[i + 1], length = Math.hypot(dx, dy);
      if (length > longest.length) longest = { x: (path[i] + path[i + 2]) / 2, y: (path[i + 1] + path[i + 3]) / 2, dx, dy, length };
    }
    const width = 88 / scale, height = 18 / scale, norm = Math.hypot(longest.dx, longest.dy) || 1, offsetX = -longest.dy / norm * 20 / scale, offsetY = longest.dx / norm * 20 / scale;
    const candidates = [{ x: longest.x + offsetX, y: longest.y + offsetY }, { x: longest.x - width + offsetX, y: longest.y + offsetY }, { x: longest.x + offsetX, y: longest.y - height - offsetY }];
    const bodies = scene.bodies.map((body) => bodyPose(scene, body)).map((point) => ({ x: point.x - 28, y: point.y - 28, width: 56, height: 56 }));
    const point = placeLabel(candidates.map((candidate) => ({ ...candidate, width, height })), [...bodies, ...occupied]);
    tension = <Text x={point.x} y={point.y} width={width} text={`T ${answer.tension.toFixed(1)} N`} fontFamily="Geist Mono Variable" fontSize={13 / scale} fill={tokens["force-tension"]} listening={false} />;
  }
  const ghosts = reduced ? answer.motion.flatMap((motion) => {
    const body = origin.bodies.find(({ id }) => id === motion.bodyId); if (!body) return [];
    const pose = bodyPose(origin, body), shift = displacementAt(origin, body, motion.directionDeg, answer.acceleration, 1);
    const surface = body.surfaceId ? origin.surfaces.find(({ id }) => id === body.surfaceId) : null, unit = surface ? slopeUnit(surface) : null;
    const endBody = surface && unit ? { ...body, s: Math.max(0, Math.min(1, body.s + (shift.x * unit.x + shift.y * unit.y) / surface.length)) } : { ...body, x: body.x + shift.x, y: body.y + shift.y };
    const end = bodyPose({ ...origin, bodies: origin.bodies.map((item) => item.id === body.id ? endBody : item) }, body);
    return [<Group key={`ghost-${body.id}`} x={end.x} y={end.y} rotation={end.rotationDeg} listening={false}><Rect x={-28} y={-28} width={56} height={56} stroke={tokens.muted} strokeWidth={2 / scale} dash={[6 / scale, 4 / scale]} cornerRadius={4} /></Group>, <Arrow key={`displacement-${body.id}`} points={[pose.x, pose.y, pose.x + shift.x, pose.y + shift.y]} stroke={tokens.muted} fill={tokens.muted} strokeWidth={2 / scale} dash={[6 / scale, 4 / scale]} pointerLength={8 / scale} pointerWidth={8 / scale} listening={false} />];
  }) : [];
  return <>{arrows}{acceleration}{forceLabels}{tension}{ghosts}</>;
}
