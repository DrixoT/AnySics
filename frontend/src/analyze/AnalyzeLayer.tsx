import { useMemo } from "react";
import { Arrow, Circle, Group, Line, Rect, Text } from "react-konva";
import { ForceArrow } from "../canvas/ForceArrow";
import { forceColor } from "../canvas/forces";
import { bodyPose, forceEdgePoint } from "../scene/geometry";
import type { Scene } from "../scene/types";
import type { ThemeTokens } from "../theme";
import type { Analysis } from "./api";
import { beats } from "./beats";
import { easeOutExpo } from "./animate";
import { endSceneForAnswer, layoutAnalyzeLabels, type LabelRect } from "./labels";
import { motionDiagram } from "./motionDiagram";
import { arrowBelowByBody } from "./labels";

export function analyzeLiveText(answer: Analysis) {
  return answer.regime === "static" ? "a 0 m/s²" : `a ${answer.acceleration.toFixed(2)} m/s²${answer.tension == null ? "" : ` T ${answer.tension.toFixed(1)} N`}`;
}

export function AnalyzeLayer({ scene, origin, answer, elapsed, scale, reduced, tokens, overlay = [] }: { scene: Scene; origin: Scene; answer: Analysis; elapsed: number; scale: number; reduced: boolean; tokens: ThemeTokens; overlay?: LabelRect[] }) {
  const timing = beats(answer), order = [...new Set(answer.forces.map(({ bodyId }) => bodyId))];
  const arrows = answer.forces.map((force, index) => {
    const body = scene.bodies.find(({ id }) => id === force.bodyId); if (!body) return null;
    const bodyIndex = Math.max(0, order.indexOf(force.bodyId)), progress = reduced ? 1 : easeOutExpo((elapsed - bodyIndex * timing.stagger) / timing.arrows);
    const pose = bodyPose(scene, body), start = forceEdgePoint(pose, force.angleDeg, pose.rotationDeg);
    return <ForceArrow key={`ai-${force.bodyId}-${force.type}-${index}`} x={start.x} y={start.y} angleDeg={force.angleDeg} length={Math.max(24, Math.min(160, force.magnitude * 3)) / scale} color={forceColor(force.type, tokens)} aiMarker aiMarkerColor={tokens.accent} progress={progress} selectable={false} />;
  });
  const endScene = endSceneForAnswer(origin, answer, scale);
  const dots = useMemo(() => motionDiagram(origin, answer, arrowBelowByBody(origin, answer, scale)), [origin, answer, scale]);
  const labels = layoutAnalyzeLabels(endScene, answer, scale, overlay).map((label) => {
    const now = label.bodyId && scene.bodies.find(({ id }) => id === label.bodyId), end = label.bodyId && endScene.bodies.find(({ id }) => id === label.bodyId);
    if (!now || !end) return label;
    const current = bodyPose(scene, now), final = bodyPose(endScene, end);
    return { ...label, x: label.x + current.x - final.x, y: label.y + current.y - final.y };
  });
  const ghosts = (reduced || elapsed >= timing.motionStart + timing.motion) ? answer.motion.flatMap((motion) => {
    const body = origin.bodies.find(({ id }) => id === motion.bodyId); if (!body) return [];
    const start = bodyPose(origin, body), endBody = endScene.bodies.find(({ id }) => id === body.id)!;
    const end = bodyPose(endScene, endBody), shift = { x: end.x - start.x, y: end.y - start.y };
    return [<Group key={`start-ghost-${body.id}`} x={start.x} y={start.y} rotation={start.rotationDeg} listening={false}><Rect x={-28} y={-28} width={56} height={56} stroke={tokens.muted} opacity={.45} strokeWidth={1 / scale} dash={[5 / scale, 4 / scale]} cornerRadius={4} /></Group>, ...(reduced ? [<Group key={`ghost-${body.id}`} x={end.x} y={end.y} rotation={end.rotationDeg} listening={false}><Rect x={-28} y={-28} width={56} height={56} stroke={tokens.muted} strokeWidth={2 / scale} dash={[6 / scale, 4 / scale]} cornerRadius={4} /></Group>, <Arrow key={`displacement-${body.id}`} points={[start.x, start.y, start.x + shift.x, start.y + shift.y]} stroke={tokens.muted} fill={tokens.muted} strokeWidth={2 / scale} dash={[6 / scale, 4 / scale]} pointerLength={8 / scale} pointerWidth={8 / scale} listening={false} />] : [])];
  }) : [];
  const color = (key: string) => tokens[key as keyof ThemeTokens] as string;
  const markers = answer.regime === "static" ? [] : answer.motion.flatMap((motion) => {
    const body = origin.bodies.find(({ id }) => id === motion.bodyId); if (!body) return [];
    const pose = bodyPose(scene, scene.bodies.find(({ id }) => id === body.id) ?? body), radians = -motion.directionDeg * Math.PI / 180;
    const x = pose.x - Math.sin(radians) * 38 / scale, y = pose.y + Math.cos(radians) * 38 / scale, length = 30 / scale;
    const tx = x + Math.cos(radians) * length, ty = y + Math.sin(radians) * length;
    return [<Line key={`accel-${body.id}`} points={[x, y, tx, ty]} stroke={tokens.accent} strokeWidth={2 / scale} dash={[5 / scale, 3 / scale]} listening={false}/>, <Line key={`accel-head-${body.id}`} points={[tx - Math.cos(radians - .55) * 7 / scale, ty - Math.sin(radians - .55) * 7 / scale, tx, ty, tx - Math.cos(radians + .55) * 7 / scale, ty - Math.sin(radians + .55) * 7 / scale]} stroke={tokens.accent} strokeWidth={2 / scale} listening={false}/>];
  });
  return <>{arrows}{dots.filter((dot) => elapsed >= timing.motionStart + dot.progress * timing.motion || reduced).map((dot, i) => <Circle key={`dot-${dot.bodyId}-${i}`} x={dot.x} y={dot.y} radius={2.5 / scale} fill={tokens.muted} stroke={tokens.panel} strokeWidth={1 / scale} opacity={dot.opacity} listening={false}/>)}{markers}{labels.map((label, index) => <Text key={`label-${label.kind}-${index}`} x={label.x} y={label.y} width={label.width} height={label.height} text={label.text} fontFamily="Geist Mono Variable" fontSize={13 / scale} fill={label.color === "ink" ? tokens.ink : color(label.color)} listening={false} />)}{ghosts}</>;
}
