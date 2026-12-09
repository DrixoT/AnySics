import { Group, Line } from "react-konva";
import { useEffect, useLayoutEffect, useMemo, useRef, useState } from "react";
import { Drop, Globe, HandGrabbing, HandPointing } from "@phosphor-icons/react";
import type { Analysis, Finding, StudentForce } from "../analyze/api";
import { ForceArrow } from "../canvas/ForceArrow";
import { forceArrowGeometry, forceColor, forceLabelBox, forceSymbol } from "../canvas/forces";
import { ActionFeedback, Feedback } from "../canvas/Feedback";
import { MagnitudeScrubber, StudentArrow } from "./StudentArrow";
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
import { BODY_SIZE, blocksTouching, bodyName, bodyNoun, bodyPose, forceEdgePoint, fulcrumOf, isRound, isWall, ropePath, springGeometry, springPoints, surfaceEnd, tetherGeometry, tetherPoints } from "../scene/geometry";
import type { Body, Scene } from "../scene/types";
import type { ThemeTokens } from "../theme";
import type { StageTransform } from "../canvas/camera";
import { arrowOpacity, blockingFindings, checkCounts, correctForces, feedbackFlags } from "./feedback";
import { ExerciseFlags } from "./ExerciseFlags";
import { agentChoicePoints, crowdedStudentSymbols, magnitudeChipPlacement, referenceArrows, referenceMatches } from "./flagLayout";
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

function forceLayout(scene: Scene, force: StudentForce, transform: StageTransform) {
  const body = scene.bodies.find(({ id }) => id === force.bodyId);
  if (!body) return null;
  const pose = bodyPose(scene, body), start = forceEdgePoint(pose, force.angleDeg, pose.rotationDeg, BODY_SIZE, isRound(body));
  const length = 80 / transform.scale, arrow = forceArrowGeometry(start.x, start.y, force.angleDeg, length);
  return { body, pose, start, tip: transform.worldToScreen(arrow.tipX, arrow.tipY), screenStart: transform.worldToScreen(start.x, start.y), length };
}

export function ExerciseCanvasLayer({ scene, tokens, transform, agentForceId, reference, feedbackFindingId, feedbackStep, findings, selectedStudentForceId, onSelectForce, onAngleChange }: Pick<Props, "scene" | "tokens" | "transform" | "agentForceId" | "reference" | "feedbackFindingId"> & {
  feedbackStep: number; findings: Finding[]; selectedStudentForceId: string | null; onSelectForce: (id: string) => void; onAngleChange: (id: string, angleDeg: number) => void;
}) {
  const forces = useSceneStoreForces();
  const highlightedAgent = useSceneStore((state) => state.selectionId);
  const checked = useSceneStore((state) => state.checkState) === "done";
  const surface = agentForceId && scene.surfaces.find(({ id }) => id === highlightedAgent);
  const ropes = agentForceId ? scene.ropes.filter(({ id }) => id === highlightedAgent) : [];
  const springs = agentForceId ? scene.springs.flatMap((spring) => { const layout = spring.id === highlightedAgent && springGeometry(scene, spring); return layout ? [{ id: spring.id, points: springPoints(layout) }] : []; }) : [];
  const tethers = agentForceId ? scene.tethers.flatMap((tether) => { const layout = tether.id === highlightedAgent && tetherGeometry(scene, tether); return layout ? [{ id: tether.id, points: tetherPoints(layout) }] : []; }) : [];
  const flag = feedbackFlags(findings).find(({ key }) => key === feedbackFindingId);
  const overlayBody = flag && flag.findings[0].kind !== "optional" && feedbackStep === flag.steps ? flag.findings[0].bodyId : null;
  const crowded = overlayBody && reference ? crowdedStudentSymbols(scene, forces, reference, overlayBody, transform.scale) : null;
  const matched = overlayBody && reference ? referenceMatches(correctForces(forces, findings), reference, overlayBody) : null;
  // Each body's snap directions: straight up, down and sideways, along and across its surface, along its rope and its push.
  const aim = useMemo(() => Object.fromEntries(scene.bodies.map((body) => [body.id, aimTargets(scene, body)])), [scene]);
  const aimed = forces.find(({ id }) => id === selectedStudentForceId), aiming = useAiming(aimed);
  const snapped = aimed && aiming ? snappedTarget(aimed.angleDeg, aim[aimed.bodyId] ?? []) : null;
  return <>
    {aimed && snapped !== null && <AimGuide scene={scene} force={aimed} angleDeg={snapped} transform={transform} color={tokens.accent} />}
    {surface && <Line points={[surface.x, surface.y, ...Object.values(surfaceEnd(surface))]} stroke={tokens.accent} strokeWidth={6 / transform.scale} opacity={.72} listening={false} />}
    {ropes.map((rope) => <Line key={rope.id} points={ropePath(scene, rope)} stroke={tokens.accent} strokeWidth={6 / transform.scale} opacity={.72} listening={false} />)}
    {springs.map((spring) => <Line key={spring.id} points={spring.points} stroke={tokens.accent} strokeWidth={6 / transform.scale} lineJoin="round" opacity={.72} listening={false} />)}
    {tethers.map((tether) => <Line key={tether.id} points={tether.points} stroke={tokens.accent} strokeWidth={6 / transform.scale} lineCap="round" opacity={.72} listening={false} />)}
    {forces.map((item) => {
      const layout = forceLayout(scene, item, transform);
      if (!layout) return null;
      const selected = item.id === selectedStudentForceId, focusId = agentForceId ?? selectedStudentForceId;
      return <Group key={item.id} onMouseDown={(event) => { event.cancelBubble = true; onSelectForce(item.id); }} onTap={(event) => { event.cancelBubble = true; onSelectForce(item.id); }}>
        <StudentArrow force={item} x={layout.start.x} y={layout.start.y} length={layout.length} color={forceColor(item.type, tokens)} selected={selected} opacity={arrowOpacity(item, { focusId, checked, flag, step: feedbackStep })} hideSymbol={!!crowded?.has(item.id)} hideHead={!!matched?.has(item.id)} knockout={tokens.panel} onAngleChange={(angleDeg) => onAngleChange(item.id, snapAim(angleDeg, aim[item.bodyId] ?? []))} />
      </Group>;
    })}
    {overlayBody && reference && <ReferenceOverlay key={feedbackFindingId} scene={scene} reference={reference} bodyId={overlayBody} transform={transform} tokens={tokens} />}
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

/** A dashed Cobalt line through the body along the direction its arrow snapped to, from behind it to past the arrowhead. */
function AimGuide({ scene, force, angleDeg, transform, color }: { scene: Scene; force: StudentForce; angleDeg: number; transform: StageTransform; color: string }) {
  const body = scene.bodies.find(({ id }) => id === force.bodyId);
  if (!body) return null;
  const pose = bodyPose(scene, body), round = isRound(body), r = angleDeg * Math.PI / 180, ux = Math.cos(r), uy = -Math.sin(r);
  const back = forceEdgePoint(pose, angleDeg + 180, pose.rotationDeg, BODY_SIZE, round), front = forceEdgePoint(pose, angleDeg, pose.rotationDeg, BODY_SIZE, round);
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

function useSceneStoreForces() {
  return useSceneStore((state) => state.studentForces);
}

type Coach = { added: boolean; aimed: boolean; agent: boolean; checked: boolean; flagged: boolean };
const COACH_KEY = "anysics.coach";
function readCoach(): Coach {
  try { return { added: false, aimed: false, agent: false, checked: false, flagged: false, ...JSON.parse(localStorage.getItem(COACH_KEY) ?? "{}") }; } catch { return { added: false, aimed: false, agent: false, checked: false, flagged: false }; }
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
  const sceneEpoch = useSceneStore((state) => state.sceneEpoch);
  const studentForces = useSceneStore((state) => state.studentForces), selectedStudentForceId = useSceneStore((state) => state.selectedStudentForceId);
  const findings = useSceneStore((state) => state.findings), checkState = useSceneStore((state) => state.checkState), feedbackStep = useSceneStore((state) => state.feedbackStep);
  const setFeedbackStep = useSceneStore((state) => state.setFeedbackStep);
  const focusBody = (bodyId: string) => document.querySelector<HTMLButtonElement>(`.canvas-element-button[data-body-id="${bodyId}"]`)?.focus({ preventScroll: true });
  const pickForce = (bodyId: string, type: StudentForce["type"]) => {
    const next: StudentForce = { id: newId("student-force"), bodyId, type, exertedBy: "", angleDeg: 45 };
    useSceneStore.getState().addStudentForce(next); setRingBodyId(null); setAgentForceId(next.id); focusBody(bodyId);
  };
  const flags = useMemo(() => feedbackFlags(findings), [findings]);
  const bodies = useMemo(() => scene.bodies.map((body) => {
    const pose = bodyPose(scene, body);
    return { id: body.id, ...transform.worldToScreen(pose.x, pose.y), halfSize: BODY_SIZE * transform.scale / 2, rotationDeg: pose.rotationDeg };
  }), [scene, transform]);
  const arrows = useMemo(() => studentForces.flatMap((force) => {
    const layout = forceLayout(scene, force, transform);
    if (!layout) return [];
    // Where the arrow's symbol is painted, in screen px, so a check mark never sits on it.
    const symbol = forceSymbol(force.type), box = symbol ? forceLabelBox(layout.start.x, layout.start.y, force.angleDeg, layout.length, symbol) : null, corner = box && transform.worldToScreen(box.x, box.y);
    return [{ id: force.id, bodyId: force.bodyId, start: layout.screenStart, tip: layout.tip, angleDeg: force.angleDeg, ...(box && corner ? { label: { ...corner, width: box.width * transform.scale, height: box.height * transform.scale } } : {}) }];
  }), [scene, studentForces, transform]);
  const correct = useMemo(
    () => checkState === "done" && !unsupportedCheck ? correctForces(studentForces, findings) : noCorrect,
    [checkState, unsupportedCheck, studentForces, findings],
  );
  const counts = useMemo(() => checkCounts(studentForces, findings), [studentForces, findings]);
  const allCorrect = checkState === "done" && !unsupportedCheck && blockingFindings(findings).length === 0;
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
  useEffect(() => {
    const next = { ...coach };
    if (studentForces.length) next.added = true;
    if (studentForces.some((force) => force.angleDeg !== 45)) next.aimed = true;
    if (studentForces.some((force) => force.exertedBy)) next.agent = true;
    if (checkState === "done") next.checked = true;
    if (feedbackFindingId) next.flagged = true;
    if (Object.keys(next).some((key) => next[key as keyof Coach] !== coach[key as keyof Coach])) { setCoach(next); try { localStorage.setItem(COACH_KEY, JSON.stringify(next)); } catch { /* storage unavailable */ } }
  }, [studentForces, checkState, feedbackFindingId, coach]);
  const agentForce = studentForces.find(({ id }) => id === agentForceId), agentLayout = agentForce && forceLayout(scene, agentForce, transform);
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
  // The surfaces and ropes as drawn, in screen px: marks keep off them.
  const lines = useMemo(() => {
    const segments = (points: number[]) => points.slice(0, -2).flatMap((_, index) => index % 2 ? [] : [{ from: transform.worldToScreen(points[index], points[index + 1]), to: transform.worldToScreen(points[index + 2], points[index + 3]) }]);
    return [...scene.surfaces.flatMap((surface) => { const end = surfaceEnd(surface); return segments([surface.x, surface.y, end.x, end.y]).map((line) => ({ ...line, solid: true })); }), ...scene.ropes.flatMap((rope) => segments(ropePath(scene, rope)))];
  }, [scene, transform]);
  // Marks also keep off a slope wedge's upright side and base, which the surface line alone leaves out.
  const markLines = useMemo(() => [...lines, ...scene.surfaces.flatMap((surface) => {
    if (!surface.angleDeg || isWall(surface) || fulcrumOf(surface)) return [];
    const end = surfaceEnd(surface), at = (x: number, y: number) => transform.worldToScreen(x, y);
    const corner = surface.angleDeg > 0 ? at(end.x, surface.y) : at(surface.x, end.y);
    return [{ from: at(end.x, end.y), to: corner }, { from: at(surface.x, surface.y), to: corner }].filter(({ from, to }) => Math.hypot(from.x - to.x, from.y - to.y) > 1);
  })], [lines, scene.surfaces, transform]);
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
      const layout = forceLayout(scene, force, transform);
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
      const layout = forceLayout(scene, force, transform);
      if (!layout) return null;
      const { tip, screenStart, length } = layout, surface = scene.surfaces.find(({ id }) => id === force.exertedBy), rope = scene.ropes.find(({ id }) => id === force.exertedBy) ?? scene.tethers.find(({ id }) => id === force.exertedBy), spring = scene.springs.find(({ id }) => id === force.exertedBy), block = scene.bodies.find(({ id }) => id === force.exertedBy);
      const radius = length * transform.scale / 2 + 8;
      return <span key={`exercise-ui-${force.id}`}>
        {force.exertedBy && <span className="pointer-events-none absolute z-20 flex h-6 w-6 items-center justify-center rounded-full border border-hairline bg-panel text-muted" style={{ left: screenStart.x - 12, top: screenStart.y - 12 }}>{force.exertedBy === "earth" ? <Globe size={15} /> : force.exertedBy === "hand" ? <HandGrabbing size={15} /> : force.exertedBy === "fluid" ? <Drop size={15} /> : surface ? <SurfaceGlyph className="h-4 w-4" /> : rope ? <RopeGlyph className="h-4 w-4" /> : spring ? <SpringGlyph className="h-4 w-4" /> : block ? <LetteredBlock body={block} size="h-4 w-4" text="text-[7px]" /> : null}</span>}
        {pulseForces && <span aria-hidden="true" className="force-pulse pointer-events-none absolute z-10 rounded-full border-2 border-accent" style={{ left: (screenStart.x + tip.x) / 2 - radius, top: (screenStart.y + tip.y) / 2 - radius, width: radius * 2, height: radius * 2 }} />}
        {selectedStudentForceId === force.id && agentForceId !== force.id && forceSymbol(force.type) && <MagnitudeScrubber symbol={forceSymbol(force.type) ?? ""} value={force.magnitude} onChange={(magnitude) => useSceneStore.getState().updateStudentForce(force.id, { magnitude })} style={magnitudeChipPlacement(tip, force.angleDeg, transform.scale, forceSymbol(force.type) ?? "", size)} />}
      </span>;
    })}
    <ExerciseFlags key={sceneEpoch} flags={playShown || unsupportedCheck || checkState === "error" ? noFlags : flags} correct={playShown || unsupportedCheck || checkState === "error" ? noCorrect : correct} bodies={bodies} arrows={arrows} segments={markLines} size={size} activeKey={feedbackFindingId} step={feedbackStep} behind={!!ringBodyId || !!agentForceId} onStep={(key, step) => { setFeedbackFindingId(key); setFeedbackStep(step); }} />
    {checkState === "done" && !unsupportedCheck && <div role="status" aria-label="Check result" className="sr-only">{correct.length} of {studentForces.length} forces correct{counts.wrong > 0 ? `, ${counts.wrong} wrong` : ""}{counts.missing > 0 ? `, ${counts.missing} missing` : ""}{counts.optional > 0 ? `, ${counts.optional} optional` : ""}</div>}
    {(checkState === "error" || (checkState === "done" && unsupportedCheck)) && <ActionFeedback issue={{ code: unsupportedCheck ? "unsupported" : "check-error", message: errorLine }} />}
    {workingBodyId && playedReference && dock && <WorkingPanel scene={scene} forces={studentForces} reference={playedReference} bodyId={workingBodyId} onBody={setWorkingPick} dock={dock} />}
    <PlayForcesAction scene={scene} reference={reference} checkState={checkState} unsupported={unsupportedCheck} blocked={aiJudged && checkState === "done" ? "Play needs the solver, which doesn't cover this setup yet" : undefined} allCorrect={allCorrect && !aiJudged} runCheck={runCheck} centre={size.width / 2} />
    <div className="absolute bottom-6 left-1/2 z-30 -translate-x-1/2"><CheckAction state={checkState} disabled={!studentForces.length} onCheck={runCheck} quiet={allCorrect && !aiJudged} /></div>
    {showResult && <CheckResult ref={resultRef} counts={counts} allCorrect={allCorrect} left={size.width / 2 + 40} />}
  </>;
}
