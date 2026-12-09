import { Group, Line } from "react-konva";
import { useEffect, useLayoutEffect, useMemo, useRef, useState } from "react";
import { Drop, Globe, HandGrabbing, HandPointing } from "@phosphor-icons/react";
import type { Analysis, Finding, StudentForce } from "../analyze/api";
import { ForceArrow } from "../canvas/ForceArrow";
import { forceArrowGeometry, forceColor, forceLabelBox, forceSymbol } from "../canvas/forces";
import { ActionFeedback, Feedback } from "../canvas/Feedback";
import { AccelerationArrow, MOMENT_CHIP_WIDTH, MagnitudeScrubber, MomentChip, StudentArrow } from "./StudentArrow";
import { ACCELERATION, ACCELERATION_PX, accelerationArrow, accelerationChipPlacement, accelerationSpots, accelerationSymbol, bodyAcceleration, forceStart, forcesOnly, isAcceleration } from "./acceleration";
import { AXIS_PX, FrameAxes, NAME_PX } from "./FrameAxes";
import { frameOf } from "./frame";
import { PointTargets } from "./PointTargets";
import { FLUID_FORCE_TYPES, FORCE_TYPES, ForceRing } from "./ForceRing";
import { MEDIUM_NAMES, inFluid, mediumOf } from "../scene/fluids";
import { CheckAction } from "./CheckAction";
import { CheckResult } from "./CheckResult";
import { PlayedBlocks } from "./PlayedBlocks";
import { PlayForcesAction } from "./PlayForcesAction";
import { playedShift, usePlayForces } from "./playForces";
import { workingDock } from "./workingDock";
import { WorkingPanel, defaultWorkingBody } from "./WorkingPanel";
import { ShapeGlyph, SurfaceGlyph, RopeGlyph, SpringGlyph } from "../glyphs/tools";
import { useSceneStore } from "../scene/store";
import { useHistory } from "../scene/history";
import { aimTargets, snapAim, snappedTarget } from "./aim";
import { POINT_SNAP_PX, applicationPoints, atCentre, exitPoint, snapPoint, toLocal, toWorld, type Point } from "./points";
import { BODY_SIZE, blocksTouching, bodyName, bodyNoun, bodyPose, forceEdgePoint, fulcrumOf, isRound, isWall, ropePath, springGeometry, springPoints, surfaceEnd, tetherGeometry, tetherPoints } from "../scene/geometry";
import type { Body, Scene } from "../scene/types";
import type { ThemeTokens } from "../theme";
import type { StageTransform } from "../canvas/camera";
import { aboutAcceleration, accelerationOverlay, arrowOpacity, blockingFindings, checkCounts, correctForces, feedbackFlags, overlaid } from "./feedback";
import { ExerciseFlags } from "./ExerciseFlags";
import { agentChoicePoints, crowdedStudentSymbols, magnitudeChipPlacement, momentChipPlacement, referenceArrows, referenceMatches, type ChipObstacle } from "./flagLayout";
import { easeOutExpo, start } from "../analyze/animate";
import "./exercise.css";
import { newId } from "../scene/id";

/** A body as an agent: its glyph (a block, a ball, a cylinder or a ring) with its letter. */
function LetteredBlock({ body, size, text }: { body: Body; size: string; text: string }) {
  return <span className={`relative inline-flex ${size} items-center justify-center`}><ShapeGlyph shape={bodyNoun(body)} className={size} /><span className={`absolute inset-0 flex items-center justify-center font-mono ${text} font-semibold leading-none`}>{body.label}</span></span>;
}

export { exerciseFindingKey } from "./feedback";
const noFlags: ReturnType<typeof feedbackFlags> = [];
const noCorrect: StudentForce[] = [];
const noIds: string[] = [];
/** The `a` arrow's size chip: its symbol, up to five digits and m/s². */
const A_CHIP_WIDTH = 132;

type Props = {
  scene: Scene;
  tokens: ThemeTokens;
  transform: StageTransform;
  size: { width: number; height: number };
  ringBodyId: string | null;
  setRingBodyId: (id: string | null) => void;
  agentForceId: string | null;
  setAgentForceId: (id: string | null) => void;
  reference: Analysis | null;
  feedbackFindingId: string | null;
  setFeedbackFindingId: (id: string | null) => void;
  errorLine: string;
  unsupportedCheck?: boolean;
  /** The check's one line on what to look at next, shown beside Check once no flag is open. */
  advice?: string;
  /** The AI, not the solver, gave the correct forces (a scene the solver cannot settle): Play stays off. */
  aiJudged?: boolean;
  runCheck: () => void;
};

/**
 * Where a student's arrow is drawn: from where it leaves the body (`start`, world units) 80 screen px out to its tip,
 * and `point`, where the force acts when the student set one (else null: the arrow leaves the edge, as from the centre).
 * An `a` arrow is drawn 44 screen px long about its middle (`centre`), at its body's spot beside it (`spots`).
 */
function forceLayout(scene: Scene, force: StudentForce, transform: StageTransform, spots: Record<string, Point>, dragged?: Point) {
  if (isAcceleration(force)) {
    const body = scene.bodies.find(({ id }) => id === force.bodyId), centre = spots[force.bodyId];
    if (!body || !centre) return null;
    const { tail, tip } = accelerationArrow(centre, force.angleDeg, transform.scale);
    return { body, pose: bodyPose(scene, body), point: null, centre, start: tail, tip: transform.worldToScreen(tip.x, tip.y), screenStart: transform.worldToScreen(tail.x, tail.y), length: ACCELERATION_PX / transform.scale };
  }
  const placed = forceStart(scene, force, dragged);
  if (!placed) return null;
  const { body, pose, point, start } = placed;
  const length = 80 / transform.scale, arrow = forceArrowGeometry(start.x, start.y, force.angleDeg, length);
  return { body, pose, point, centre: null, start, tip: transform.worldToScreen(arrow.tipX, arrow.tipY), screenStart: transform.worldToScreen(start.x, start.y), length };
}

/** Where an arrow's agent badge sits (screen px): at its tail, or 16px up its shaft when it starts right at its point, off the point's dot. */
function badgeAt(layout: NonNullable<ReturnType<typeof forceLayout>>, angleDeg: number) {
  const onDot = layout.point && Math.hypot(layout.point.x - layout.start.x, layout.point.y - layout.start.y) < 1, way = angleDeg * Math.PI / 180;
  return onDot ? { x: layout.screenStart.x + Math.cos(way) * 16, y: layout.screenStart.y - Math.sin(way) * 16 } : layout.screenStart;
}

export function ExerciseCanvasLayer({ scene, tokens, transform, agentForceId, reference, feedbackFindingId, feedbackStep, findings, selectedStudentForceId, onSelectForce, onAngleChange, onBodyClick }: Pick<Props, "scene" | "tokens" | "transform" | "agentForceId" | "reference" | "feedbackFindingId"> & {
  feedbackStep: number; findings: Finding[]; selectedStudentForceId: string | null; onSelectForce: (id: string) => void; onAngleChange: (id: string, angleDeg: number) => void;
  /** A tap on the axes' origin, which sits on a body: what a tap on that body does (opens its force ring). */
  onBodyClick?: (body: Body) => void;
}) {
  // In the Axes step the scene's one set of axes is drawn, and each arrow carries its moment; a play shows them as they are.
  const axesStep = useSceneStore((state) => state.exerciseStep) === "axes", playShown = usePlayForces((state) => state.plan !== null || state.waiting);
  // Each body's application points (its centre, the middle of each line it touches along, where it is held), and the
  // one a dragged tail has snapped to, shown while it is dragged.
  const points = useMemo(() => Object.fromEntries(scene.bodies.map((body) => [body.id, applicationPoints(scene, body)])), [scene]);
  const [pointDrag, setPointDrag] = useState<{ forceId: string; at: Point; snapped: Point | null } | null>(null);
  const movePoint = (force: StudentForce, world: Point, done: boolean) => {
    const body = scene.bodies.find(({ id }) => id === force.bodyId);
    if (!body) return;
    const pose = bodyPose(scene, body), { at, snapped } = snapPoint(body, toLocal(pose, world), points[body.id] ?? [], POINT_SNAP_PX / transform.scale);
    const same = atCentre(at) ? atCentre(force.at) : !!force.at && Math.hypot(force.at.x - at!.x, force.at.y - at!.y) < 1e-6;
    if (!same) useSceneStore.getState().updateStudentForce(force.id, { at });
    setPointDrag(done ? null : { forceId: force.id, at: at ?? { x: 0, y: 0 }, snapped: snapped?.at ?? null });
  };
  const forces = useSceneStoreForces();
  const spots = useMemo(() => accelerationSpots(scene, forces, transform.scale), [scene, forces, transform.scale]);
  const highlightedAgent = useSceneStore((state) => state.selectionId);
  const checked = useSceneStore((state) => state.checkState) === "done";
  const surface = agentForceId && scene.surfaces.find(({ id }) => id === highlightedAgent);
  const ropes = agentForceId ? scene.ropes.filter(({ id }) => id === highlightedAgent) : [];
  const springs = agentForceId ? scene.springs.flatMap((spring) => { const layout = spring.id === highlightedAgent && springGeometry(scene, spring); return layout ? [{ id: spring.id, points: springPoints(layout) }] : []; }) : [];
  const tethers = agentForceId ? scene.tethers.flatMap((tether) => { const layout = tether.id === highlightedAgent && tetherGeometry(scene, tether); return layout ? [{ id: tether.id, points: tetherPoints(layout) }] : []; }) : [];
  const flag = feedbackFlags(findings).find(({ key }) => key === feedbackFindingId);
  const overlayBody = flag && overlaid(flag) && feedbackStep === flag.steps ? flag.findings[0].bodyId : null;
  // A flag on the acceleration overlays the expected `a` alone, beside the body; any other overlays the body's forces.
  const overlayAcceleration = !!flag && accelerationOverlay(flag);
  const crowded = overlayBody && reference && !overlayAcceleration ? crowdedStudentSymbols(scene, forces, reference, overlayBody, transform.scale) : null;
  const unjudged = useSceneStore((state) => state.liveCheck?.unjudged) ?? noIds;
  const matched = overlayBody && reference && !overlayAcceleration ? referenceMatches(correctForces(forces, findings, unjudged), reference, overlayBody) : null;
  // Each body's snap directions: straight up, down and sideways, along and across its surface, along its rope and its push.
  const aim = useMemo(() => Object.fromEntries(scene.bodies.map((body) => [body.id, aimTargets(scene, body)])), [scene]);
  const aimed = forces.find(({ id }) => id === selectedStudentForceId), aiming = useAiming(aimed);
  const snapped = aimed && aiming ? snappedTarget(aimed.angleDeg, aim[aimed.bodyId] ?? []) : null;
  const dragged = pointDrag && forces.find(({ id }) => id === pointDrag.forceId), draggedBody = dragged && scene.bodies.find(({ id }) => id === dragged.bodyId);
  return <>
    {aimed && snapped !== null && <AimGuide scene={scene} force={aimed} angleDeg={snapped} transform={transform} color={tokens.accent} spots={spots} />}
    {pointDrag && draggedBody && <PointTargets bodies={[{ pose: bodyPose(scene, draggedBody), points: points[draggedBody.id] ?? [] }]} snapped={pointDrag.snapped} snappedPose={bodyPose(scene, draggedBody)} tokens={tokens} />}
    {axesStep && <FrameAxes scene={scene} transform={transform} tokens={tokens} editable={!playShown} onBodyClick={onBodyClick} />}
    {surface && <Line points={[surface.x, surface.y, ...Object.values(surfaceEnd(surface))]} stroke={tokens.accent} strokeWidth={6 / transform.scale} opacity={.72} listening={false} />}
    {ropes.map((rope) => <Line key={rope.id} points={ropePath(scene, rope)} stroke={tokens.accent} strokeWidth={6 / transform.scale} opacity={.72} listening={false} />)}
    {springs.map((spring) => <Line key={spring.id} points={spring.points} stroke={tokens.accent} strokeWidth={6 / transform.scale} lineJoin="round" opacity={.72} listening={false} />)}
    {tethers.map((tether) => <Line key={tether.id} points={tether.points} stroke={tokens.accent} strokeWidth={6 / transform.scale} lineCap="round" opacity={.72} listening={false} />)}
    {forces.map((item) => {
      const layout = forceLayout(scene, item, transform, spots, pointDrag?.forceId === item.id ? pointDrag.at : undefined);
      if (!layout) return null;
      const selected = item.id === selectedStudentForceId, focusId = agentForceId ?? selectedStudentForceId;
      const opacity = arrowOpacity(item, { focusId, checked, flag, step: feedbackStep });
      return <Group key={item.id} onMouseDown={(event) => { event.cancelBubble = true; onSelectForce(item.id); }} onTap={(event) => { event.cancelBubble = true; onSelectForce(item.id); }}>
        {layout.centre ? <AccelerationArrow centre={layout.centre} body={layout.pose} angleDeg={item.angleDeg} scale={transform.scale} color={forceColor(item.type, tokens)} selected={selected} opacity={opacity} knockout={tokens.panel} onAngleChange={(angleDeg) => onAngleChange(item.id, snapAim(angleDeg, aim[item.bodyId] ?? []))} /> : <StudentArrow force={item} x={layout.start.x} y={layout.start.y} point={layout.point} length={layout.length} color={forceColor(item.type, tokens)} selected={selected} opacity={opacity} hideSymbol={!!crowded?.has(item.id)} hideHead={!!matched?.has(item.id)} knockout={tokens.panel} showMoment={axesStep} onAngleChange={(angleDeg) => onAngleChange(item.id, snapAim(angleDeg, aim[item.bodyId] ?? []))} onPointMove={(world, done) => movePoint(item, world, done)} />}
      </Group>;
    })}
    {overlayBody && reference && (overlayAcceleration
      ? <ReferenceAcceleration key={feedbackFindingId} scene={scene} reference={reference} bodyId={overlayBody} spot={spots[overlayBody]} transform={transform} tokens={tokens} />
      : <ReferenceOverlay key={feedbackFindingId} scene={scene} reference={reference} bodyId={overlayBody} transform={transform} tokens={tokens} />)}
    <PlayedBlocks scene={scene} tokens={tokens} scale={transform.scale} />
  </>;
}

/**
 * Whether the selected arrow is being aimed: while its head is dragged, and for a moment after each turn (a drag or an
 * arrow key), so the guide of the direction it snapped to can be read.
 */
function useAiming(force: StudentForce | undefined) {
  const gesture = useHistory((state) => state.gesture);
  const [recent, setRecent] = useState(false), last = useRef<{ id: string; angleDeg: number } | null>(null);
  const id = force?.id, angleDeg = force?.angleDeg;
  useEffect(() => {
    const before = last.current;
    last.current = id === undefined || angleDeg === undefined ? null : { id, angleDeg };
    if (!before || before.id !== id) { setRecent(false); return; }
    if (before.angleDeg === angleDeg) return;
    setRecent(true);
    const timer = setTimeout(() => setRecent(false), 900);
    return () => clearTimeout(timer);
  }, [id, angleDeg]);
  return !!force && (gesture || recent);
}

/**
 * A dashed Cobalt line through the body along the direction its arrow snapped to, through the force's point (its
 * centre when it has none), from behind the body to past the arrowhead.
 */
function AimGuide({ scene, force, angleDeg, transform, color, spots }: { scene: Scene; force: StudentForce; angleDeg: number; transform: StageTransform; color: string; spots: Record<string, Point> }) {
  const body = scene.bodies.find(({ id }) => id === force.bodyId);
  if (!body) return null;
  const pose = bodyPose(scene, body), round = isRound(body), r = angleDeg * Math.PI / 180, ux = Math.cos(r), uy = -Math.sin(r);
  // The `a` arrow turns about its middle beside the body: its guide runs through that middle instead.
  const centre = isAcceleration(force) ? spots[force.bodyId] : null;
  if (centre) {
    const back = (ACCELERATION_PX / 2 + 20) / transform.scale, front = (ACCELERATION_PX / 2 + 28) / transform.scale;
    return <Line points={[centre.x - ux * back, centre.y - uy * back, centre.x + ux * front, centre.y + uy * front]} stroke={color} strokeWidth={1.5 / transform.scale} dash={[5 / transform.scale, 4 / transform.scale]} opacity={.6} lineCap="round" listening={false} />;
  }
  const through = atCentre(force.at) ? pose : toWorld(pose, force.at!), back = exitPoint(pose, through, angleDeg + 180, round), front = exitPoint(pose, through, angleDeg, round);
  const past = 20 / transform.scale, reach = 80 / transform.scale + 28 / transform.scale;
  return <Line points={[back.x - ux * past, back.y - uy * past, front.x + ux * reach, front.y + uy * reach]} stroke={color} strokeWidth={1.5 / transform.scale} dash={[5 / transform.scale, 4 / transform.scale]} opacity={.6} lineCap="round" listening={false} />;
}

function ReferenceOverlay({ scene, reference, bodyId, transform, tokens }: { scene: Scene; reference: Analysis; bodyId: string; transform: StageTransform; tokens: ThemeTokens }) {
  const forces = reference.forces.filter((force) => force.bodyId === bodyId);
  const reduced = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
  const [elapsed, setElapsed] = useState(0);
  useEffect(() => reduced ? undefined : start(400 + Math.max(0, forces.length - 1) * 80, setElapsed), [reduced, forces.length]);
  return referenceArrows(scene, reference, bodyId, transform.scale).map(({ force, start: edge, length, labelOffset }, index) => {
    return <ForceArrow key={`${force.type}-${index}`} x={edge.x} y={edge.y} angleDeg={force.angleDeg} length={length} labelOffset={labelOffset} color={forceColor(force.type, tokens)} symbol={forceSymbol(force.type)} knockout={tokens.panel} dashed opacity={.9} progress={reduced ? 1 : easeOutExpo((elapsed - index * 80) / 400)} selectable={false} />;
  });
}

/** The expected `a` at the body's spot, dashed, drawn out from its tail as the overlay's forces are: a flag's last step. */
function ReferenceAcceleration({ scene, reference, bodyId, spot, transform, tokens }: { scene: Scene; reference: Analysis; bodyId: string; spot?: Point; transform: StageTransform; tokens: ThemeTokens }) {
  const real = bodyAcceleration(reference, bodyId), body = scene.bodies.find(({ id }) => id === bodyId);
  const reduced = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
  const [elapsed, setElapsed] = useState(0);
  useEffect(() => reduced ? undefined : start(400, setElapsed), [reduced]);
  if (!real || !body || !spot) return null;
  // Revealed from its tail: a disc about the tail grows past its head and symbol.
  const progress = reduced ? 1 : Math.max(0, Math.min(1, easeOutExpo(elapsed / 400))), { tail } = accelerationArrow(spot, real.angleDeg, transform.scale);
  const reach = Math.max(1e-6, progress * ((ACCELERATION_PX + 12) / transform.scale + 16));
  return <Group listening={false} opacity={.9} clipFunc={(context) => { context.beginPath(); context.arc(tail.x, tail.y, reach, 0, Math.PI * 2); }}>
    <AccelerationArrow centre={spot} body={bodyPose(scene, body)} angleDeg={real.angleDeg} scale={transform.scale} color={tokens.accent} selected={false} knockout={tokens.panel} onAngleChange={() => undefined} />
  </Group>;
}

function useSceneStoreForces() {
  return useSceneStore((state) => state.studentForces);
}

type Coach = { added: boolean; aimed: boolean; agent: boolean; checked: boolean; flagged: boolean; turned: boolean; marked: boolean };
const COACH_KEY = "anysics.coach";
const NEW_COACH: Coach = { added: false, aimed: false, agent: false, checked: false, flagged: false, turned: false, marked: false };
function readCoach(): Coach {
  try { return { ...NEW_COACH, ...JSON.parse(localStorage.getItem(COACH_KEY) ?? "{}") }; } catch { return NEW_COACH; }
}

/** The hand at the push's tail: shows where the scene is pushed without drawing the F arrow the student must place. */
function PushHands({ scene, transform }: { scene: Scene; transform: StageTransform }) {
  return <>{scene.appliedForces.map((push) => {
    const body = scene.bodies.find(({ id }) => id === push.bodyId);
    if (!body) return null;
    const pose = bodyPose(scene, body), back = forceEdgePoint(pose, push.angleDeg + 180, pose.rotationDeg, BODY_SIZE, isRound(body)), rad = push.angleDeg * Math.PI / 180;
    const point = transform.worldToScreen(back.x - Math.cos(rad) * 18 / transform.scale, back.y + Math.sin(rad) * 18 / transform.scale);
    return <span key={push.id} aria-hidden="true" className="pointer-events-none absolute z-10 -translate-x-1/2 -translate-y-1/2 text-force-applied" style={{ left: point.x, top: point.y, transform: `translate(-50%, -50%) rotate(${90 - push.angleDeg}deg)` }}><HandPointing size={30} weight="duotone" /></span>;
  })}</>;
}

export function ExerciseLayer({ scene, transform, size, ringBodyId, setRingBodyId, agentForceId, setAgentForceId, feedbackFindingId, setFeedbackFindingId, errorLine, unsupportedCheck = false, advice = "", aiJudged = false, runCheck, reference }: Omit<Props, "tokens">) {
  const sceneEpoch = useSceneStore((state) => state.sceneEpoch), exerciseStep = useSceneStore((state) => state.exerciseStep);
  const studentForces = useSceneStore((state) => state.studentForces), selectedStudentForceId = useSceneStore((state) => state.selectedStudentForceId);
  const findings = useSceneStore((state) => state.findings), checkState = useSceneStore((state) => state.checkState), feedbackStep = useSceneStore((state) => state.feedbackStep);
  const setFeedbackStep = useSceneStore((state) => state.setFeedbackStep);
  const focusBody = (bodyId: string) => document.querySelector<HTMLButtonElement>(`.canvas-element-button[data-body-id="${bodyId}"]`)?.focus({ preventScroll: true });
  const pickForce = (bodyId: string, type: StudentForce["type"]) => {
    // A body has one acceleration: picking `a` again selects the one drawn. Nothing exerts it, so no agent is asked for:
    // it is selected to be aimed at once, with the focus on it so the arrow keys aim it.
    if (type === ACCELERATION) {
      const drawn = studentForces.find((force) => force.bodyId === bodyId && isAcceleration(force)), id = drawn?.id ?? newId("student-force");
      if (drawn) useSceneStore.getState().selectStudentForce(id);
      else useSceneStore.getState().addStudentForce({ id, bodyId, type, exertedBy: "", angleDeg: 45 });
      setRingBodyId(null); setAgentForceId(null);
      setTimeout(() => document.querySelector<HTMLButtonElement>(`.canvas-element-button[data-student-force-id="${id}"]`)?.focus({ preventScroll: true }), 0);
      return;
    }
    const next: StudentForce = { id: newId("student-force"), bodyId, type, exertedBy: "", angleDeg: 45 };
    useSceneStore.getState().addStudentForce(next); setRingBodyId(null); setAgentForceId(next.id); focusBody(bodyId);
  };
  const flags = useMemo(() => feedbackFlags(findings), [findings]);
  const bodies = useMemo(() => scene.bodies.map((body) => {
    const pose = bodyPose(scene, body);
    return { id: body.id, ...transform.worldToScreen(pose.x, pose.y), halfSize: BODY_SIZE * transform.scale / 2, rotationDeg: pose.rotationDeg };
  }), [scene, transform]);
  // Where each body's `a` arrow is drawn, beside it (see acceleration.ts).
  const spots = useMemo(() => accelerationSpots(scene, studentForces, transform.scale), [scene, studentForces, transform.scale]);
  const arrows = useMemo(() => studentForces.flatMap((force) => {
    const layout = forceLayout(scene, force, transform, spots);
    if (!layout) return [];
    // Where the arrow's symbol is painted, in screen px, so a check mark never sits on it.
    const symbol = forceSymbol(force.type), at = layout.centre && accelerationSymbol(layout.centre, force.angleDeg, transform.scale, layout.pose);
    const box = at ? { x: at.x - 5, y: at.y - 8, width: 10, height: 16 } : symbol ? forceLabelBox(layout.start.x, layout.start.y, force.angleDeg, layout.length, symbol) : null, corner = box && transform.worldToScreen(box.x, box.y);
    // The `a` arrow's mark goes past whichever of its ends is further from its body, off the body's forces.
    const body = transform.worldToScreen(layout.pose.x, layout.pose.y), outer = Math.hypot(layout.tip.x - body.x, layout.tip.y - body.y) >= Math.hypot(layout.screenStart.x - body.x, layout.screenStart.y - body.y) ? layout.tip : layout.screenStart;
    const inner = outer === layout.tip ? layout.screenStart : layout.tip, along = Math.hypot(outer.x - inner.x, outer.y - inner.y) || 1;
    const mark = layout.centre ? { mark: { tie: outer, at: { x: outer.x + (outer.x - inner.x) / along * 4, y: outer.y + (outer.y - inner.y) / along * 4 } } } : {};
    return [{ id: force.id, bodyId: force.bodyId, start: layout.screenStart, tip: layout.tip, angleDeg: force.angleDeg, ...(box && corner ? { label: { ...corner, width: box.width * transform.scale, height: box.height * transform.scale } } : {}), ...mark }];
  }), [scene, studentForces, transform, spots]);
  // After a check every edit is judged at once (see live.ts): an arrow made right gets its mark; one changed into
  // anything else, or a force taken out, waits for the next check, and until then the diagram is not all right.
  const liveCheck = useSceneStore((state) => state.liveCheck), unjudged = liveCheck?.unjudged ?? noIds, changed = unjudged.length + (liveCheck?.open ?? 0);
  const correct = useMemo(
    () => checkState === "done" && !unsupportedCheck ? correctForces(studentForces, findings, unjudged) : noCorrect,
    [checkState, unsupportedCheck, studentForces, findings, unjudged],
  );
  const counts = useMemo(() => checkCounts(studentForces, findings, unjudged), [studentForces, findings, unjudged]);
  const allCorrect = checkState === "done" && !unsupportedCheck && blockingFindings(findings).length === 0 && changed === 0;
  // In Axes, forces right but moments still unmarked: the advice asks for the moments and another check, so the check
  // stays the loud button and Play waits quiet until they are marked.
  const momentsLeft = exerciseStep === "axes" && forcesOnly(studentForces).some((force) => !force.moment);
  const visibleCounts = Number(counts.correct > 0) + Number(counts.wrong > 0) + Number(counts.missing > 0) + Number(counts.optional > 0);
  const showResult = checkState === "done" && !unsupportedCheck && visibleCounts > 0;
  const resultRef = useRef<HTMLDivElement>(null);
  const [resultWidth, setResultWidth] = useState(0);
  useLayoutEffect(() => {
    if (!showResult || !resultRef.current) { setResultWidth(0); return; }
    const measure = () => setResultWidth(resultRef.current?.offsetWidth ?? 0);
    measure();
    const observer = new ResizeObserver(measure);
    observer.observe(resultRef.current);
    return () => observer.disconnect();
  }, [showResult, counts.correct, counts.wrong, counts.missing, counts.optional]);
  useEffect(() => { useSceneStore.getState().select(null); }, [agentForceId]);
  const [coach, setCoach] = useState(readCoach);
  const studentFrame = useSceneStore((state) => state.studentFrame);
  useEffect(() => {
    const next = { ...coach };
    if (studentForces.length) next.added = true;
    if (studentForces.some((force) => force.angleDeg !== 45)) next.aimed = true;
    if (studentForces.some((force) => force.exertedBy)) next.agent = true;
    if (checkState === "done") next.checked = true;
    if (feedbackFindingId) next.flagged = true;
    if (studentFrame.deg !== undefined || studentFrame.origin) next.turned = true;
    if (studentForces.some((force) => force.moment)) next.marked = true;
    if (Object.keys(next).some((key) => next[key as keyof Coach] !== coach[key as keyof Coach])) { setCoach(next); try { localStorage.setItem(COACH_KEY, JSON.stringify(next)); } catch { /* storage unavailable */ } }
  }, [studentForces, studentFrame, checkState, feedbackFindingId, coach]);
  const agentForce = studentForces.find(({ id }) => id === agentForceId), agentLayout = agentForce && forceLayout(scene, agentForce, transform, spots);
  // While a play of the student's forces is shown, its blocks and its one line take the stage: flags and coach lines wait.
  const playShown = usePlayForces((state) => state.plan !== null || state.waiting);
  const busyLine = playShown || !!feedbackFindingId || checkState === "error" || (checkState === "done" && unsupportedCheck);
  // Every coach line sits beside the Check button (after the result chip when both show), wrapping before the 16px gutter, so it never covers the scene.
  const chipWidth = showResult ? (resultWidth || visibleCounts * 40 + 24) : 0;
  const coachLeft = showResult ? size.width / 2 + 40 + chipWidth + 16 : size.width / 2 + 44;
  const coachSpot: React.CSSProperties = { left: coachLeft, bottom: showResult ? 24 : 34, maxWidth: Math.min(416, Math.max(120, size.width - coachLeft - 16)) };
  const coachLine: { message: string; style: React.CSSProperties } | null = busyLine ? null
    : ringBodyId ? null
    : !studentForces.length && !coach.added && scene.bodies.length ? { message: "Tap a block to add a force.", style: coachSpot }
    : agentLayout && agentForce?.angleDeg === 45 && !coach.aimed ? { message: "Drag the arrowhead or use arrow keys to aim it.", style: coachSpot }
    : agentLayout && !coach.agent ? { message: "Tap what exerts this force.", style: coachSpot }
    // The Axes step's own two: turning the axes, then marking a moment.
    : exerciseStep === "axes" && !agentForceId && !coach.turned ? { message: "Drag a tip of the axes to turn them, or their origin to move it.", style: coachSpot }
    : exerciseStep === "axes" && studentForces.length && !agentForceId && checkState !== "done" && !coach.marked ? { message: "Tap an arrow and mark which way it turns its body about the origin.", style: coachSpot }
    : studentForces.length && !agentForceId && checkState === "idle" && !coach.checked ? { message: "Add every force, then press the check.", style: coachSpot }
    : blockingFindings(findings).length && !coach.flagged ? { message: "Tap a flag to see what to fix.", style: coachSpot }
    // The check's advice: what to look at next across the whole diagram, or the next step once it is right.
    : checkState === "done" && advice && !agentForceId ? { message: advice, style: coachSpot }
    : null;
  const reduceMotion = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
  const pulseForces = allCorrect && !reduceMotion;
  // The working is read from the answer the play was made from.
  const plan = usePlayForces((state) => state.plan);
  const [workingPick, setWorkingPick] = useState<string | null>(null);
  useEffect(() => { setWorkingPick(null); }, [plan]);
  const playedReference = plan && reference?.supported ? reference : null;
  const workingBodyId = plan && playedReference ? (workingPick && plan.bodies.some(({ bodyId }) => bodyId === workingPick) ? workingPick : defaultWorkingBody(plan, studentForces)) : null;
  // The panel docks where it covers no body, none of the played copies (from where they start to where the play ends) and no arrowhead of the student's.
  const dock = useMemo(() => {
    if (!plan) return null;
    const boxes = plan.bodies.flatMap(({ bodyId, mine, real }) => {
      const body = scene.bodies.find(({ id }) => id === bodyId);
      if (!body) return [];
      const pose = bodyPose(scene, body), r = BODY_SIZE * transform.scale * Math.SQRT1_2;
      return [{ dx: 0, dy: 0 }, playedShift(mine, plan.seconds), playedShift(real, plan.seconds)].map(({ dx, dy }) => ({ ...transform.worldToScreen(pose.x + dx, pose.y + dy), r }));
    });
    return workingDock([...boxes, ...arrows.map(({ tip }) => ({ ...tip, r: 16 }))], size);
  }, [plan, scene, transform, size, arrows]);
  // Where a missing `a` goes, beside its body: no mark sits there, nor the bubble that shows the expected one there.
  const reserved = useMemo(() => findings.filter((finding) => finding.kind === "missing" && aboutAcceleration(finding)).flatMap(({ bodyId }) => {
    const spot = spots[bodyId];
    return spot ? [{ ...transform.worldToScreen(spot.x, spot.y), radius: ACCELERATION_PX / 2 + 8 }] : [];
  }), [findings, spots, transform]);
  // The surfaces and ropes as drawn, in screen px: marks keep off them.
  const lines = useMemo(() => {
    const segments = (points: number[]) => points.slice(0, -2).flatMap((_, index) => index % 2 ? [] : [{ from: transform.worldToScreen(points[index], points[index + 1]), to: transform.worldToScreen(points[index + 2], points[index + 3]) }]);
    return [...scene.surfaces.flatMap((surface) => { const end = surfaceEnd(surface); return segments([surface.x, surface.y, end.x, end.y]).map((line) => ({ ...line, solid: true })); }), ...scene.ropes.flatMap((rope) => segments(ropePath(scene, rope)))];
  }, [scene, transform]);
  // Marks also keep off a slope wedge's upright side and base, which the surface line alone leaves out, and in the Axes
  // step off the axes (from the origin to about their tips).
  const studentFrameNow = useSceneStore((state) => state.studentFrame);
  const axisLines = useMemo(() => {
    const frame = exerciseStep === "axes" ? frameOf(scene, studentFrameNow) : null;
    if (!frame) return [];
    // Past the tip to beyond its name.
    const from = transform.worldToScreen(frame.point.x, frame.point.y), reach = BODY_SIZE / 2 * transform.scale + AXIS_PX + NAME_PX + 8;
    return [frame.deg, frame.deg + 90].map((deg) => { const r = deg * Math.PI / 180; return { from, to: { x: from.x + Math.cos(r) * reach, y: from.y - Math.sin(r) * reach } }; });
  }, [exerciseStep, scene, studentFrameNow, transform]);
  // The moment chip keeps off the other arrows, every agent badge and the axes, so it reads as its own arrow's.
  const chipObstacles = (selectedId: string): ChipObstacle[] => [...axisLines.map(({ from, to }) => ({ from, to, clear: 8 })), ...studentForces.flatMap((force) => {
    const layout = forceLayout(scene, force, transform, spots);
    if (!layout) return [];
    const badge = badgeAt(layout, force.angleDeg), around = force.exertedBy ? [{ from: badge, to: badge, clear: 20 }] : [];
    return force.id === selectedId ? around : [...around, { from: layout.screenStart, to: layout.tip, clear: 8 }];
  })];
  const markLines = useMemo(() => [...lines, ...axisLines, ...scene.surfaces.flatMap((surface) => {
    if (!surface.angleDeg || isWall(surface) || fulcrumOf(surface)) return [];
    const end = surfaceEnd(surface), at = (x: number, y: number) => transform.worldToScreen(x, y);
    const corner = surface.angleDeg > 0 ? at(end.x, surface.y) : at(surface.x, end.y);
    return [{ from: at(end.x, end.y), to: corner }, { from: at(surface.x, surface.y), to: corner }].filter(({ from, to }) => Math.hypot(from.x - to.x, from.y - to.y) > 1);
  })], [lines, axisLines, scene.surfaces, transform]);
  return <>
    <PushHands scene={scene} transform={transform} />
    {!studentForces.length && !coach.added && !ringBodyId && scene.bodies.map((body) => {
      const pose = bodyPose(scene, body), point = transform.worldToScreen(pose.x, pose.y), size = 56 * transform.scale + 18;
      return <span key={`coach-${body.id}`} aria-hidden="true" className={`pointer-events-none absolute z-10 rounded-[12px] border-2 border-accent ${reduceMotion ? "opacity-60" : "coach-pulse"}`} style={{ left: point.x - size / 2, top: point.y - size / 2, width: size, height: size }} />;
    })}
    {coachLine && <Feedback issue={{ code: "coach", message: coachLine.message }} style={coachLine.style} />}
    {ringBodyId && scene.bodies.find(({ id }) => id === ringBodyId) && (() => {
      const body = scene.bodies.find(({ id }) => id === ringBodyId)!;
      const point = transform.worldToScreen(bodyPose(scene, body).x, bodyPose(scene, body).y);
      return <ForceRing x={point.x} y={point.y} width={size.width} height={size.height} types={inFluid(scene) ? FLUID_FORCE_TYPES : FORCE_TYPES} onPick={(type) => pickForce(body.id, type)} onClose={() => { setRingBodyId(null); focusBody(body.id); }} />;
    })()}
    {agentForceId && (() => {
      const force = studentForces.find(({ id }) => id === agentForceId), body = force && scene.bodies.find(({ id }) => id === force.bodyId);
      if (!force || !body) return null;
      const pose = bodyPose(scene, body), screenBody = transform.worldToScreen(pose.x, pose.y), surface = body.surfaceId ? scene.surfaces.find(({ id }) => id === body.surfaceId) : undefined, ropes = scene.ropes.filter((rope) => rope.fromBodyId === body.id || rope.toBodyId === body.id);
      const choose = (exertedBy: string) => { useSceneStore.getState().updateStudentForce(force.id, { exertedBy }); setAgentForceId(null); document.querySelector<HTMLElement>('[aria-label="Canvas"]')?.focus({ preventScroll: true }); };
      const buttonClass = "absolute z-30 flex h-11 w-11 -translate-x-1/2 -translate-y-1/2 items-center justify-center rounded-full border border-accent bg-panel text-accent shadow-sm hover:bg-paper focus-visible:outline focus-visible:outline-2 focus-visible:outline-accent active:-translate-y-[calc(50%+1px)]";
      const layout = forceLayout(scene, force, transform, spots);
      if (!layout) return null;
      const choices = [
        ...(surface ? [{ key: surface.id, label: "Surface", icon: <SurfaceGlyph className="h-6 w-6" /> }] : []),
        ...ropes.map((rope) => ({ key: rope.id, label: "Rope", icon: <RopeGlyph className="h-6 w-6" /> })),
        ...scene.tethers.filter((tether) => tether.bodyId === body.id).map((tether) => ({ key: tether.id, label: tether.end === "hook" ? "Rope to the hook" : "Rope to the post", icon: <RopeGlyph className="h-6 w-6" /> })),
        ...scene.springs.filter((spring) => spring.bodyId === body.id).map((spring) => ({ key: spring.id, label: "Spring", icon: <SpringGlyph className="h-6 w-6" /> })),
        ...blocksTouching(scene, body).map((other) => ({ key: other.id, label: `${bodyName(other)} ${other.label}`, icon: <LetteredBlock body={other} size="h-6 w-6" text="text-[10px]" /> })),
        { key: "hand", label: "Hand", icon: <HandGrabbing size={24} weight="regular" /> },
        { key: "earth", label: "Earth", icon: <Globe size={24} weight="regular" /> },
        // The fluid the scene is in pushes and drags on every body in it.
        ...(inFluid(scene) ? [{ key: "fluid", label: MEDIUM_NAMES[mediumOf(scene)], icon: <Drop size={24} weight="regular" /> }] : []),
      ];
      const points = agentChoicePoints(layout.tip, screenBody, choices.length, size);
      return <>
        {choices.map((choice, index) => {
          return <button key={choice.key} type="button" data-agent-choice aria-label={choice.label} title={choice.label} className={buttonClass} style={{ left: points[index].x, top: points[index].y }} onPointerEnter={() => useSceneStore.getState().select(choice.key)} onPointerLeave={() => useSceneStore.getState().select(null)} onFocus={() => useSceneStore.getState().select(choice.key)} onBlur={() => useSceneStore.getState().select(null)} onClick={() => choose(choice.key)}>{choice.icon}</button>;
        })}
      </>;
    })()}
    {studentForces.map((force) => {
      const layout = forceLayout(scene, force, transform, spots);
      if (!layout) return null;
      const { tip, screenStart, length } = layout, surface = scene.surfaces.find(({ id }) => id === force.exertedBy), rope = scene.ropes.find(({ id }) => id === force.exertedBy) ?? scene.tethers.find(({ id }) => id === force.exertedBy), spring = scene.springs.find(({ id }) => id === force.exertedBy), block = scene.bodies.find(({ id }) => id === force.exertedBy);
      const radius = length * transform.scale / 2 + 8;
      // The agent's badge sits at the arrow's tail; when the arrow starts right at its point, it moves up the shaft off the point's dot.
      const badge = badgeAt(layout, force.angleDeg);
      return <span key={`exercise-ui-${force.id}`}>
        {force.exertedBy && <span className="pointer-events-none absolute z-20 flex h-6 w-6 items-center justify-center rounded-full border border-hairline bg-panel text-muted" style={{ left: badge.x - 12, top: badge.y - 12 }}>{force.exertedBy === "earth" ? <Globe size={15} /> : force.exertedBy === "hand" ? <HandGrabbing size={15} /> : force.exertedBy === "fluid" ? <Drop size={15} /> : surface ? <SurfaceGlyph className="h-4 w-4" /> : rope ? <RopeGlyph className="h-4 w-4" /> : spring ? <SpringGlyph className="h-4 w-4" /> : block ? <LetteredBlock body={block} size="h-4 w-4" text="text-[7px]" /> : null}</span>}
        {pulseForces && <span aria-hidden="true" className="force-pulse pointer-events-none absolute z-10 rounded-full border-2 border-success" style={{ left: (screenStart.x + tip.x) / 2 - radius, top: (screenStart.y + tip.y) / 2 - radius, width: radius * 2, height: radius * 2 }} />}
        {/* The chip of the step: the force's size in Sizes, its moment about the origin in Axes. */}
        {/* The `a` arrow's size is in m/s², to two decimals as Analyze writes it; its chip sits beyond it, away from the body. */}
        {exerciseStep === "sizes" && selectedStudentForceId === force.id && agentForceId !== force.id && layout.centre && <MagnitudeScrubber symbol="a" unit="m/s²" digits={2} perPx={.05} value={force.magnitude} onChange={(magnitude) => useSceneStore.getState().updateStudentForce(force.id, { magnitude })} style={accelerationChipPlacement(transform.worldToScreen(layout.centre.x, layout.centre.y), transform.worldToScreen(layout.pose.x, layout.pose.y), size, A_CHIP_WIDTH)} />}
        {exerciseStep === "sizes" && selectedStudentForceId === force.id && agentForceId !== force.id && !layout.centre && forceSymbol(force.type) && <MagnitudeScrubber symbol={forceSymbol(force.type) ?? ""} value={force.magnitude} onChange={(magnitude) => useSceneStore.getState().updateStudentForce(force.id, { magnitude })} style={magnitudeChipPlacement(tip, force.angleDeg, transform.scale, forceSymbol(force.type) ?? "", size)} />}
        {exerciseStep === "axes" && !playShown && selectedStudentForceId === force.id && agentForceId !== force.id && !layout.centre && <MomentChip value={force.moment} onChange={(moment) => useSceneStore.getState().updateStudentForce(force.id, { moment })} style={momentChipPlacement(screenStart, tip, force.angleDeg, size, MOMENT_CHIP_WIDTH, chipObstacles(force.id))} />}
      </span>;
    })}
    <ExerciseFlags key={sceneEpoch} flags={playShown || unsupportedCheck || checkState === "error" ? noFlags : flags} correct={playShown || unsupportedCheck || checkState === "error" ? noCorrect : correct} bodies={bodies} arrows={arrows} obstacles={reserved} segments={markLines} size={size} activeKey={feedbackFindingId} step={feedbackStep} behind={!!ringBodyId || !!agentForceId} onStep={(key, step) => { setFeedbackFindingId(key); setFeedbackStep(step); }} />
    {checkState === "done" && !unsupportedCheck && <div role="status" aria-label="Check result" className="sr-only">{correct.length} of {studentForces.length} {studentForces.some(isAcceleration) || findings.some(aboutAcceleration) ? "arrows" : "forces"} correct{counts.wrong > 0 ? `, ${counts.wrong} wrong` : ""}{counts.missing > 0 ? `, ${counts.missing} missing` : ""}{counts.optional > 0 ? `, ${counts.optional} optional` : ""}{changed > 0 ? `, ${changed} changed since the check` : ""}</div>}
    {(checkState === "error" || (checkState === "done" && unsupportedCheck)) && <ActionFeedback issue={{ code: unsupportedCheck ? "unsupported" : "check-error", message: errorLine }} />}
    {workingBodyId && playedReference && dock && <WorkingPanel scene={scene} forces={studentForces} reference={playedReference} bodyId={workingBodyId} onBody={setWorkingPick} dock={dock} />}
    <PlayForcesAction scene={scene} reference={reference} checkState={checkState} unsupported={unsupportedCheck} blocked={aiJudged && checkState === "done" ? "Play needs the solver, which doesn't cover this setup yet" : undefined} allCorrect={allCorrect && !aiJudged && !momentsLeft} runCheck={runCheck} centre={size.width / 2} />
    <div className="absolute bottom-6 left-1/2 z-30 -translate-x-1/2"><CheckAction state={checkState} disabled={!studentForces.length} onCheck={runCheck} quiet={allCorrect && !aiJudged && !momentsLeft} /></div>
    {showResult && <CheckResult ref={resultRef} counts={counts} allCorrect={allCorrect} left={size.width / 2 + 40} />}
  </>;
}
