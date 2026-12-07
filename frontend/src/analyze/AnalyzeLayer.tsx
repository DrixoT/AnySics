import { useMemo } from "react";
import { Circle, Group, Arrow, Line, Rect, Text } from "react-konva";
import type Konva from "konva";
import { create } from "zustand";
import { ForceArrow } from "../canvas/ForceArrow";
import { massLabel } from "../canvas/elements/massLabel";
import { forceColor } from "../canvas/forces";
import { CAR_CABIN, CAR_CHASSIS, CAR_WHEELS, bodyPose, isCar, isHeavy, isRound } from "../scene/geometry";
import type { Body, Scene } from "../scene/types";
import type { ThemeTokens } from "../theme";
import type { Analysis } from "./api";
import { beats } from "./beats";
import { easeOutExpo } from "./animate";
import { aiForceSegments, endSceneForAnswer, labelsNow, ropeTensions, tetherTensions, LINE_SAMPLE, type LabelRect } from "./labels";
import { accelerationOf } from "./displacement";
import { motionDiagram, visibleDots } from "./motionDiagram";
import { laneSpeedAt, motionAt, roundTime } from "./timeline";
import { answerAt, springForcesAt, springRun } from "./oscillation";
import { physicsDots, physicsRun, releaseOpacity } from "./physics";
import { signed } from "../scene/geometry";

/** A car's outline as its dashed ghost draws it: the body with its cabin on top (toward the way it faces), and its two wheels. */
function CarOutline({ body, stroke, strokeWidth, dash, opacity }: { body: Body; stroke: string; strokeWidth: number; dash: number[]; opacity?: number }) {
  const facing = (body.vx ?? 0) < 0 ? -1 : 1, cabin = Array.from({ length: 4 }, (_, index) => ({ x: CAR_CABIN[index * 2] * facing, y: CAR_CABIN[index * 2 + 1] })).sort((a, b) => a.x - b.x);
  const top = CAR_CHASSIS.top, bottom = CAR_CHASSIS.bottom, half = 28;
  const points = [-half, top, ...cabin.flatMap(({ x, y }) => [x, y]), half, top, half, bottom, -half, bottom];
  return <Group opacity={opacity}>
    <Line points={points} closed stroke={stroke} strokeWidth={strokeWidth} dash={dash} lineJoin="round" />
    {[-1, 1].map((side) => <Circle key={side} x={side * CAR_WHEELS.x} y={CAR_WHEELS.y} radius={CAR_WHEELS.radius} stroke={stroke} strokeWidth={strokeWidth} dash={dash} />)}
  </Group>;
}

/** The answer's numbers as the screen reader hears them; blocks moving at different rates each say their own `a`. */
export function analyzeLiveText(answer: Analysis, scene?: Scene) {
  if (answer.regime === "static") {
    // Held still by a rope to a post: what that rope pulls with.
    const held = scene ? tetherTensions(scene, answer).map(({ tension }) => `${tension.toFixed(1)} N`) : [];
    return `a 0 m/s²${held.length ? ` T ${held.join(", ")}` : ""}`;
  }
  const own = answer.motion.map(({ bodyId }) => accelerationOf(answer, bodyId)), apart = own.some((value) => Math.abs(value - own[0]) > 5e-3);
  const label = (bodyId: string) => scene?.bodies.find(({ id }) => id === bodyId)?.label ?? bodyId;
  const accelerations = apart ? answer.motion.map(({ bodyId }) => `${label(bodyId)} a ${accelerationOf(answer, bodyId).toFixed(2)} m/s²`).join(", ") : `a ${answer.acceleration.toFixed(2)} m/s²`;
  // Each rope's pull, and each side's of a rope over a turning pulley with mass.
  const pulls = scene && (scene.ropes.length > 1 || scene.pulleys.some(isHeavy)) ? ropeTensions(scene, answer).map(({ tension }) => tension) : answer.tension == null ? [] : [answer.tension];
  return `${accelerations}${pulls.length ? ` T ${pulls.map((value) => `${value.toFixed(1)} N`).join(", ")}` : ""}`;
}

/** Which AI force's value chip is open (hover, focus or tap); one at a time. */
export const useForceChip = create<{ index: number | null }>()(() => ({ index: null }));
export const closeForceChip = (index?: number) => useForceChip.setState((state) => index === undefined || state.index === index ? { index: null } : state);

function setCursor(event: Konva.KonvaEventObject<Event>, cursor: string) {
  const container = event.target.getStage()?.container();
  if (container) container.style.cursor = cursor;
}

export function AnalyzeLayer({ scene, origin, answer, elapsed, time, travel = 2, scale, reduced, tokens, overlay = [] }: { scene: Scene; origin: Scene; answer: Analysis; elapsed: number; time?: number; travel?: number; scale: number; reduced: boolean; tokens: ThemeTokens; overlay?: LabelRect[] }) {
  const timing = beats(answer, travel, travel > 0), order = [...new Set(answer.forces.map(({ bodyId }) => bodyId))];
  const t = time ?? Math.max(0, Math.min(travel, (elapsed - timing.motionStart) / 1000)), speed = (bodyId?: string) => motionAt(origin, answer, roundTime(t), bodyId).v;
  // A run the physics engine plays keeps the AI's arrows and labels where the scene was let go, since they are the forces
  // of that instant, dimmed once the run is under way; the moving bodies carry only their mass.
  const physics = useMemo(() => physicsRun(origin), [origin]), drawn = physics ? origin : scene, release = physics ? releaseOpacity(t) : 1;
  // The `v` arrow's length is v over the run's top speed (the fastest block's): v = a·t for a run from rest, a swing that flips for a spring.
  const topSpeed = useMemo(() => physics ? 1 : Math.max(1e-9, ...answer.motion.flatMap(({ bodyId }) => Array.from({ length: 97 }, (_, index) => Math.abs(laneSpeedAt(origin, answer, travel * index / 96, bodyId))))), [physics, origin, answer, travel]);
  // A spring run's forces and `a` are drawn as they are at t; any other answer's are its own.
  const run = useMemo(() => springRun(origin, answer), [origin, answer]), live = run && springForcesAt(run, answer, t), shown = answerAt(origin, answer, t);
  // Longest first, so a shorter arrow on the same line (friction along the spring force) stays visible on top.
  const arrows = aiForceSegments(drawn, shown, scale).sort((first, second) => second.length - first.length).map(({ index, force, start, end, length }) => {
    const bodyIndex = Math.max(0, order.indexOf(force.bodyId)), progress = reduced ? 1 : easeOutExpo((elapsed - bodyIndex * timing.stagger) / timing.arrows);
    const open = (event: Konva.KonvaEventObject<Event>) => { event.cancelBubble = true; useForceChip.setState({ index }); };
    return <Group key={`ai-${force.bodyId}-${force.type}-${index}`}>
      <ForceArrow x={start.x} y={start.y} angleDeg={force.angleDeg} length={length} color={forceColor(force.type, tokens)} aiMarker aiMarkerColor={tokens.accent} progress={progress} selectable={false} />
      <Line points={[start.x, start.y, end.x, end.y]} stroke="transparent" strokeWidth={1} hitStrokeWidth={16 / scale} onMouseEnter={(event) => { setCursor(event, "pointer"); useForceChip.setState({ index }); }} onMouseLeave={(event) => { setCursor(event, "default"); closeForceChip(index); }} onMouseDown={open} onTouchStart={open} />
    </Group>;
  });
  const endScene = endSceneForAnswer(origin, answer, scale);
  const dots = useMemo(() => physics ? physicsDots(origin, physics) : motionDiagram(origin, answer, scale, travel), [physics, origin, answer, scale, travel]);
  // Labels and `a` markers are laid out on the final frame, then ride along with their body (a spring run's, on the frame at t).
  const labels = labelsNow(scene, origin, answer, scale, overlay, t);
  // The start ghost marks where the run began from the moment it begins, so a scrubbed frame matches the played one.
  // The bodies that move: those the answer sets off, or those the physics engine moves (a car already rolling too).
  const movers = physics ? physics.movers : answer.motion.map(({ bodyId }) => bodyId);
  const ghosts = (reduced || (timing.motion > 0 && elapsed >= timing.motionStart)) ? movers.flatMap((bodyId) => {
    const body = origin.bodies.find(({ id }) => id === bodyId); if (!body) return [];
    const start = bodyPose(origin, body), endBody = endScene.bodies.find(({ id }) => id === body.id)!;
    const end = bodyPose(endScene, endBody), shift = { x: end.x - start.x, y: end.y - start.y };
    // A ghost has its body's outline: a square, a circle for a ball, a cylinder or a ring, a car's shape for a car.
    const outline = (strokeWidth: number, dash: number[], opacity?: number) => isRound(body)
      ? <Circle radius={28} stroke={tokens.muted} opacity={opacity} strokeWidth={strokeWidth} dash={dash} />
      : isCar(body) ? <CarOutline body={body} stroke={tokens.muted} strokeWidth={strokeWidth} dash={dash} opacity={opacity} />
      : <Rect x={-28} y={-28} width={56} height={56} stroke={tokens.muted} opacity={opacity} strokeWidth={strokeWidth} dash={dash} cornerRadius={4} />;
    // A run the physics engine plays rarely goes straight, so its end ghost has no straight arrow to it: its dots show the way.
    return [<Group key={`start-ghost-${body.id}`} x={start.x} y={start.y} rotation={start.rotationDeg} listening={false}>{outline(1 / scale, [5 / scale, 4 / scale], .45)}</Group>, ...(reduced ? [<Group key={`ghost-${body.id}`} x={end.x} y={end.y} rotation={end.rotationDeg} opacity={.4} listening={false}>{outline(2 / scale, [6 / scale, 4 / scale])}</Group>, ...(physics ? [] : [<Arrow key={`displacement-${body.id}`} opacity={.4} points={[start.x, start.y, start.x + shift.x, start.y + shift.y]} stroke={tokens.muted} fill={tokens.muted} strokeWidth={2 / scale} dash={[6 / scale, 4 / scale]} pointerLength={8 / scale} pointerWidth={8 / scale} listening={false} />])] : [])];
  }) : [];
  const color = (key: string) => tokens[key as keyof ThemeTokens] as string;
  const markers = labels.flatMap(({ marker: lane, bodyId }) => {
    // A spring's `a` turns round with the swing and is gone at rest, and while it is zero (a car passing the natural length).
    if (!lane || live?.resting || (live && Math.abs(live.a) < 1e-9)) return [];
    const marker = live && live.a * run.direction < 0 ? { x1: lane.x2, y1: lane.y2, x2: lane.x1, y2: lane.y1 } : lane;
    const angle = Math.atan2(marker.y2 - marker.y1, marker.x2 - marker.x1), head = 8 / scale;
    const wing = (side: number) => [marker.x2 - Math.cos(angle + side * .5) * head, marker.y2 - Math.sin(angle + side * .5) * head];
    return [<Line key={`accel-${bodyId}`} points={[marker.x1, marker.y1, marker.x2, marker.y2]} stroke={tokens.accent} strokeWidth={2 / scale} dash={[5 / scale, 4 / scale]} lineCap="round" listening={false} />, <Line key={`accel-head-${bodyId}`} points={[...wing(-1), marker.x2, marker.y2, ...wing(1)]} stroke={tokens.accent} strokeWidth={2 / scale} lineCap="round" lineJoin="round" listening={false} />];
  });
  // `v` grows along its lane in proportion to v = a·t, reaching the lane's full length at the end of the run:
  // solid with a filled head, where the `a` marker beside it is dashed with an open head.
  const velocities = travel > 0 && !physics ? labels.flatMap(({ vector, bodyId }) => {
    const reach = Math.max(-1, Math.min(1, laneSpeedAt(origin, answer, t, bodyId) / topSpeed));
    if (!vector || Math.abs(reach) < 1e-3) return [];
    // Backwards (a spring swinging back) grows from the lane's far end, so the arrow never leaves its lane.
    const tail = reach > 0 ? { x: vector.x1, y: vector.y1 } : { x: vector.x2, y: vector.y2 }, to = reach > 0 ? { x: vector.x2, y: vector.y2 } : { x: vector.x1, y: vector.y1 };
    const head = { x: tail.x + (to.x - tail.x) * Math.abs(reach), y: tail.y + (to.y - tail.y) * Math.abs(reach) }, tip = Math.min(9, Math.hypot(head.x - tail.x, head.y - tail.y) * scale * .6) / scale;
    return [<Arrow key={`velocity-${bodyId}`} points={[tail.x, tail.y, head.x, head.y]} stroke={tokens.accent} fill={tokens.accent} strokeWidth={2.5 / scale} pointerLength={tip} pointerWidth={tip} lineCap="round" listening={false} />];
  }) : [];
  // Arrow heads and AI markers can cross a block's mass text; a Panel knockout keeps it readable above them.
  // A round body's knockout stays inside its marks, as its label does.
  const masses = scene.bodies.map((body) => {
    const pose = bodyPose(scene, body), label = massLabel(body, pose.rotationDeg), width = label.text.length * label.fontSize * .62 + (label.round ? 2 : 6);
    return <Group key={`mass-${body.id}`} x={pose.x} y={pose.y} rotation={label.rotationDeg} listening={false}>
      <Rect x={-width / 2} y={label.y - 1} width={width} height={label.fontSize + 4} cornerRadius={2} fill={tokens.panel} />
      <Text x={-28} y={label.y} width={56} text={label.text} align="center" wrap="none" fontFamily="Geist Mono Variable" fontSize={label.fontSize} fill={tokens.ink} />
    </Group>;
  });
  // Reduced motion shows the whole equal-time record at once; while playing, dots under a moving block hide.
  const shownDots = reduced ? dots : visibleDots(dots.filter((dot) => elapsed >= timing.motionStart + dot.progress * timing.motion), scene);
  return <>{shownDots.map((dot) => <Circle key={`dot-${dot.bodyId}-${dot.progress}`} x={dot.x} y={dot.y} radius={3 / scale} fill={tokens.muted} stroke={tokens.panel} strokeWidth={1 / scale} opacity={dot.opacity} listening={false} />)}{ghosts}<Group opacity={release}>{arrows}{markers}</Group>{velocities}<Group opacity={release} listening={false}>{labels.filter((label) => !label.hidden && (label.kind !== "velocity" || travel > 0)).map((label, index) => <Group key={`label-${label.kind}-${index}`} listening={false}>
    {/* Panel knockout: no label is read through a ghost outline, a motion dot or a rope. */}
    <Rect x={label.x - 2 / scale} y={label.y - 1 / scale} width={label.width + 4 / scale} height={label.height + 2 / scale} cornerRadius={2 / scale} fill={tokens.panel} />
    {(label.kind === "velocity" || label.kind === "acceleration") && <Line points={[label.x + 1 / scale, label.y + label.height / 2 - 2 / scale, label.x + 13 / scale, label.y + label.height / 2 - 2 / scale]} stroke={tokens.accent} strokeWidth={2 / scale} dash={label.kind === "acceleration" ? [4 / scale, 3 / scale] : undefined} lineCap="round" />}
    <Text x={label.x + (label.kind === "velocity" || label.kind === "acceleration" ? LINE_SAMPLE / scale : 0)} y={label.y} width={label.width - (label.kind === "velocity" || label.kind === "acceleration" ? LINE_SAMPLE / scale : 0)} height={label.height} text={label.kind === "velocity" ? `v = ${signed(speed(label.bodyId))} m/s` : label.kind === "stretch" && run ? `x = ${signed(motionAt(origin, answer, roundTime(t)).x)} m` : label.text} fontFamily="Geist Mono Variable" fontSize={13 / scale} fill={label.kind === "velocity" ? tokens.accent : label.color === "ink" ? tokens.ink : color(label.color)} />
  </Group>)}</Group>{masses}</>;
}
