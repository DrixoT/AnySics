import { Group, Line } from "react-konva";
import { CaretRight, FlagPennant, Globe, HandGrabbing } from "@phosphor-icons/react";
import type { Analysis, Finding, StudentForce } from "../analyze/api";
import { ForceArrow } from "../canvas/ForceArrow";
import { forceArrowGeometry, forceColor, forceSymbol, flagOffset } from "../canvas/forces";
import { Feedback } from "../canvas/Feedback";
import { MagnitudeScrubber, StudentArrow } from "./StudentArrow";
import { ForceRing } from "./ForceRing";
import { CheckAction } from "./CheckAction";
import { SurfaceGlyph, RopeGlyph } from "../glyphs/tools";
import { forceNames } from "../glyphs/forces";
import { useSceneStore } from "../scene/store";
import { bodyPose, forceEdgePoint, pointOnSurface, ropePath, surfaceEnd } from "../scene/geometry";
import type { Scene } from "../scene/types";
import type { ThemeTokens } from "../theme";
import type { StageTransform } from "../canvas/Stage";
import { nextFeedbackStep } from "./feedback";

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
  runCheck: () => void;
};

export function exerciseFindingKey(finding: Finding, index: number) { return `${index}:${finding.studentForceId ?? `${finding.bodyId}:${finding.forceType}`}`; }

function forceLayout(scene: Scene, force: StudentForce, transform: StageTransform) {
  const body = scene.bodies.find(({ id }) => id === force.bodyId);
  if (!body) return null;
  const pose = bodyPose(scene, body), start = forceEdgePoint(pose, force.angleDeg, pose.rotationDeg);
  const length = 80 / transform.scale, arrow = forceArrowGeometry(start.x, start.y, force.angleDeg, length);
  return { body, pose, start, tip: transform.worldToScreen(arrow.tipX, arrow.tipY), screenStart: transform.worldToScreen(start.x, start.y), length };
}

export function ExerciseCanvasLayer({ scene, tokens, transform, agentForceId, reference, feedbackFindingId, feedbackStep, findings, selectedStudentForceId, onSelectForce, onAngleChange }: Pick<Props, "scene" | "tokens" | "transform" | "agentForceId" | "reference" | "feedbackFindingId"> & {
  feedbackStep: number; findings: Finding[]; selectedStudentForceId: string | null; onSelectForce: (id: string) => void; onAngleChange: (id: string, angleDeg: number) => void;
}) {
  const forces = useSceneStoreForces();
  const force = forces.find(({ id }) => id === agentForceId), agentBody = force && scene.bodies.find(({ id }) => id === force.bodyId);
  const surface = agentBody?.surfaceId && scene.surfaces.find(({ id }) => id === agentBody.surfaceId);
  const ropes = agentBody ? scene.ropes.filter((rope) => rope.fromBodyId === agentBody.id || rope.toBodyId === agentBody.id) : [];
  const selectedIndex = findings.findIndex((item, index) => exerciseFindingKey(item, index) === feedbackFindingId), keyFinding = findings[selectedIndex];
  return <>
    {surface && <Line points={[surface.x, surface.y, ...Object.values(surfaceEnd(surface))]} stroke={tokens.accent} strokeWidth={6 / transform.scale} opacity={.72} listening={false} />}
    {ropes.map((rope) => <Line key={rope.id} points={ropePath(scene, rope)} stroke={tokens.accent} strokeWidth={6 / transform.scale} opacity={.72} listening={false} />)}
    {forces.map((item) => {
      const layout = forceLayout(scene, item, transform);
      if (!layout) return null;
      const selected = item.id === selectedStudentForceId;
      return <Group key={item.id} onMouseDown={(event) => { event.cancelBubble = true; onSelectForce(item.id); }} onTap={(event) => { event.cancelBubble = true; onSelectForce(item.id); }}>
        <StudentArrow force={item} x={layout.start.x} y={layout.start.y} length={layout.length} color={forceColor(item.type, tokens)} selected={selected} onAngleChange={(angleDeg) => onAngleChange(item.id, angleDeg)} />
      </Group>;
    })}
    {feedbackStep === 3 && keyFinding && reference && reference.forces.filter(({ bodyId }) => bodyId === keyFinding.bodyId).map((item, index) => {
      const body = scene.bodies.find(({ id }) => id === item.bodyId);
      if (!body) return null;
      const pose = bodyPose(scene, body), start = forceEdgePoint(pose, item.angleDeg, pose.rotationDeg);
      return <ForceArrow key={`${item.bodyId}-${item.type}-${index}`} x={start.x} y={start.y} angleDeg={item.angleDeg} length={Math.max(24, Math.min(160, item.magnitude * 3)) / transform.scale} color={forceColor(item.type, tokens)} symbol={forceSymbol(item.type)} dashed opacity={.6} selectable={false} />;
    })}
  </>;
}

function useSceneStoreForces() {
  return useSceneStore((state) => state.studentForces);
}

export function ExerciseLayer({ scene, transform, size, ringBodyId, setRingBodyId, agentForceId, setAgentForceId, feedbackFindingId, setFeedbackFindingId, errorLine, unsupportedCheck = false, runCheck }: Omit<Props, "tokens" | "reference">) {
  const studentForces = useSceneStore((state) => state.studentForces), selectedStudentForceId = useSceneStore((state) => state.selectedStudentForceId);
  const findings = useSceneStore((state) => state.findings), checkState = useSceneStore((state) => state.checkState), feedbackStep = useSceneStore((state) => state.feedbackStep);
  const setFeedbackStep = useSceneStore((state) => state.setFeedbackStep);
  const focusBody = (bodyId: string) => document.querySelector<HTMLButtonElement>(`.canvas-element-button[data-body-id="${bodyId}"]`)?.focus({ preventScroll: true });
  const pickForce = (bodyId: string, type: StudentForce["type"]) => {
    const next: StudentForce = { id: `student-force-${crypto.randomUUID().slice(0, 8)}`, bodyId, type, exertedBy: "", angleDeg: 45 };
    useSceneStore.getState().addStudentForce(next); setRingBodyId(null); setAgentForceId(next.id); focusBody(bodyId);
  };
  const clickFlag = (finding: Finding, index: number) => {
    const key = exerciseFindingKey(finding, index), same = feedbackFindingId === key;
    const next = nextFeedbackStep(feedbackStep, same);
    setFeedbackFindingId(next.active ? key : null); setFeedbackStep(next.step);
  };
  const pulseForces = checkState === "done" && findings.length === 0 && !unsupportedCheck && !window.matchMedia("(prefers-reduced-motion: reduce)").matches;
  return <>
    {ringBodyId && scene.bodies.find(({ id }) => id === ringBodyId) && (() => {
      const body = scene.bodies.find(({ id }) => id === ringBodyId)!;
      const point = transform.worldToScreen(bodyPose(scene, body).x, bodyPose(scene, body).y);
      return <ForceRing x={point.x} y={point.y} width={size.width} height={size.height} onPick={(type) => pickForce(body.id, type)} onClose={() => { setRingBodyId(null); focusBody(body.id); }} />;
    })()}
    {agentForceId && (() => {
      const force = studentForces.find(({ id }) => id === agentForceId), body = force && scene.bodies.find(({ id }) => id === force.bodyId);
      if (!force || !body) return null;
      const pose = bodyPose(scene, body), screenBody = transform.worldToScreen(pose.x, pose.y), surface = body.surfaceId && scene.surfaces.find(({ id }) => id === body.surfaceId), ropes = scene.ropes.filter((rope) => rope.fromBodyId === body.id || rope.toBodyId === body.id);
      const choose = (exertedBy: string) => { useSceneStore.getState().updateStudentForce(force.id, { exertedBy }); setAgentForceId(null); };
      const buttonClass = "absolute z-30 flex h-11 w-11 -translate-x-1/2 -translate-y-1/2 items-center justify-center rounded-full border border-accent bg-panel text-accent shadow-sm hover:bg-paper focus-visible:outline focus-visible:outline-2 focus-visible:outline-accent active:-translate-y-[calc(50%+1px)]";
      const surfacePoint = surface ? transform.worldToScreen(pointOnSurface(surface, .5).x, pointOnSurface(surface, .5).y) : null;
      const ropePoints = ropes.map((rope) => { const path = ropePath(scene, rope), n = Math.floor(path.length / 4) * 2; return { rope, point: transform.worldToScreen(path[n] ?? pose.x, path[n + 1] ?? pose.y) }; });
      return <>
        {surface && surfacePoint && <button type="button" aria-label="Surface" title="Surface" className={buttonClass} style={{ left: surfacePoint.x, top: surfacePoint.y - 28 }} onClick={() => choose(surface.id)}><SurfaceGlyph className="h-6 w-6" /></button>}
        {ropePoints.map(({ rope, point }) => <button key={rope.id} type="button" aria-label="Rope" title="Rope" className={buttonClass} style={{ left: point.x, top: point.y - 28 }} onClick={() => choose(rope.id)}><RopeGlyph className="h-6 w-6" /></button>)}
        <button type="button" aria-label="Hand" title="Hand" className={buttonClass} style={{ left: screenBody.x - 50, top: screenBody.y + 50 }} onClick={() => choose("hand")}><HandGrabbing size={24} weight="regular" /></button>
        <button type="button" aria-label="Earth" title="Earth" className={buttonClass} style={{ left: size.width / 2, top: size.height - 124 }} onClick={() => choose("earth")}><Globe size={24} weight="regular" /></button>
      </>;
    })()}
    {studentForces.map((force) => {
      const layout = forceLayout(scene, force, transform);
      if (!layout) return null;
      const { tip, screenStart, length } = layout, surface = scene.surfaces.find(({ id }) => id === force.exertedBy), rope = scene.ropes.find(({ id }) => id === force.exertedBy);
      const radius = length * transform.scale / 2 + 8;
      return <span key={`exercise-ui-${force.id}`}>
        {force.exertedBy && <span className="pointer-events-none absolute z-20 flex h-6 w-6 items-center justify-center rounded-full border border-hairline bg-panel text-muted" style={{ left: screenStart.x - 12, top: screenStart.y - 12 }}>{force.exertedBy === "earth" ? <Globe size={15} /> : force.exertedBy === "hand" ? <HandGrabbing size={15} /> : surface ? <SurfaceGlyph className="h-4 w-4" /> : rope ? <RopeGlyph className="h-4 w-4" /> : null}</span>}
        {pulseForces && <span aria-hidden="true" className="force-pulse pointer-events-none absolute z-10 rounded-full border-2 border-accent" style={{ left: (screenStart.x + tip.x) / 2 - radius, top: (screenStart.y + tip.y) / 2 - radius, width: radius * 2, height: radius * 2 }} />}
        {selectedStudentForceId === force.id && forceSymbol(force.type) && <MagnitudeScrubber symbol={forceSymbol(force.type) ?? ""} value={force.magnitude} onChange={(magnitude) => useSceneStore.getState().updateStudentForce(force.id, { magnitude })} style={{ left: tip.x + 30, top: tip.y - 22 }} />}
      </span>;
    })}
    {findings.map((finding, index) => {
      const body = scene.bodies.find(({ id }) => id === finding.bodyId);
      if (!body) return null;
      const prior = findings.slice(0, index).filter((item) => item.bodyId === finding.bodyId && (finding.studentForceId ? item.studentForceId === finding.studentForceId : !item.studentForceId)).length;
      let point: { x: number; y: number };
      if (finding.kind === "missing" || !finding.studentForceId) {
        const pose = bodyPose(scene, body), count = findings.filter((item) => item.bodyId === finding.bodyId && (item.kind === "missing" || !item.studentForceId)).length;
        point = transform.worldToScreen(pose.x - (count - 1) * 24 + prior * 48, pose.y - 56);
      } else {
        const studentForce = studentForces.find(({ id }) => id === finding.studentForceId);
        if (!studentForce) return null;
        const layout = forceLayout(scene, studentForce, transform);
        if (!layout) return null;
        const offset = flagOffset(studentForce.angleDeg);
        point = { x: layout.tip.x + offset.x, y: layout.tip.y + offset.y };
      }
      point = { x: Math.max(22, Math.min(size.width - 22, point.x)), y: Math.max(22, Math.min(size.height - 22, point.y)) };
      const key = exerciseFindingKey(finding, index), active = feedbackFindingId === key, message = feedbackStep === 1 ? finding.question : feedbackStep === 2 ? finding.explanation : null;
      return <span key={key}>
        <button type="button" aria-label={`Flag: ${forceNames[finding.forceType]}`} title="Flag" className="absolute z-30 flex h-11 w-11 -translate-x-1/2 -translate-y-1/2 items-center justify-center rounded-full text-signal focus-visible:outline focus-visible:outline-2 focus-visible:outline-accent" style={{ left: point.x, top: point.y }} onClick={() => clickFlag(finding, index)}><FlagPennant size={26} weight="fill" /><CaretRight className="absolute right-0 top-1" size={12} weight="bold" /></button>
        {active && message && <Feedback issue={{ code: finding.kind, message }} style={{ left: Math.min(size.width - 340, point.x + 24), top: point.y - 20 }} />}
      </span>;
    })}
    {(checkState === "error" || (checkState === "done" && unsupportedCheck)) && <Feedback issue={{ code: unsupportedCheck ? "unsupported" : "check-error", message: errorLine }} style={{ left: 16, bottom: 92 }} />}
    <div className="absolute bottom-6 left-1/2 z-30 -translate-x-1/2"><CheckAction state={checkState} disabled={!studentForces.length} onCheck={runCheck} /></div>
  </>;
}
