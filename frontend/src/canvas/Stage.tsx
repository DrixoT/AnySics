import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import type { ReactNode } from "react";
import { Arrow, Circle, Group, Layer, Line, Rect, Stage as KonvaStage, Text } from "react-konva";
import Konva from "konva";
import { useSceneStore } from "../scene/store";
import type { AppliedForce, Body, Pulley, Scene } from "../scene/types";
import { useThemeTokens } from "../theme";
import { bodyPose, forceEdgePoint, nearestSurface, pointOnSurface, pulleyRadius, ropePath, surfaceEnd } from "../scene/geometry";
import { SurfaceElement } from "./elements/Surface";
import { BlockElement } from "./elements/Block";
import { PulleyElement } from "./elements/Pulley";
import { RopeElement } from "./elements/Rope";
import { AppliedForceElement } from "./elements/AppliedForce";
import { Feedback } from "./Feedback";
import { Scrubber, scrubberSpecs } from "./Scrubber";
import { validate } from "../scene/validate";
import { LockSimple } from "@phosphor-icons/react";
import { handleCanvasKey, nudgeSelection } from "./keyboard";
import { createPlacement } from "./placement";
import { buildRope, nextRopePicks, repositionHangingBodies, type RopePick } from "./ropeBuilder";
import { ForceArrow } from "./ForceArrow";
import { ForceRing } from "../exercise/ForceRing";
import { StudentArrow, MagnitudeScrubber } from "../exercise/StudentArrow";
import { forceNames } from "../glyphs/forces";
import { check, ApiError } from "../analyze/api";
import type { Analysis, Finding, StudentForce } from "../analyze/api";
import { HandGrabbing, Globe, Check as CheckIcon, ArrowClockwise, CaretRight, FlagPennant } from "@phosphor-icons/react";
import { SurfaceGlyph, RopeGlyph } from "../glyphs/tools";
import { AnalyzeAction, useAnalyzePlayback } from "../analyze/Playback";
import { NetPullBar } from "../analyze/NetPullBar";
import { displacementAt } from "../analyze/displacement";

const WORLD_W = 1100, WORLD_H = 640;
const easeProgress = (elapsed: number, start: number, duration: number) => { const t = Math.max(0, Math.min(1, (elapsed - start) / duration)); return t === 1 ? 1 : 1 - 2 ** (-10 * t); };
export type StageTransform = { scale: number; offsetX: number; offsetY: number; worldToScreen: (x: number, y: number) => { x: number; y: number }; screenToWorld: (x: number, y: number) => { x: number; y: number } };
export function useStageTransform(): StageTransform { return useStageTransformContext(); }
let activeTransform: StageTransform = { scale: 1, offsetX: 0, offsetY: 0, worldToScreen: (x,y) => ({x,y}), screenToWorld: (x,y) => ({x,y}) };
function useStageTransformContext() { const [, update] = useState(0); useEffect(() => { const listener = () => update((v) => v + 1); window.addEventListener("anysics-stage-transform", listener); return () => window.removeEventListener("anysics-stage-transform", listener); }, []); return activeTransform; }

export function SceneDrawing({ scene, tokens, selectionId = null, onSelect, mini = false, children, renderElements }: { scene: Scene; tokens: ReturnType<typeof useThemeTokens>; selectionId?: string | null; onSelect?: (id: string) => void; mini?: boolean; children?: ReactNode; renderElements?: () => ReactNode }) {
  return <>
    {!renderElements && scene.surfaces.map((surface) => <SurfaceElement key={surface.id} surface={surface} tokens={tokens} selected={selectionId === surface.id} onSelect={() => onSelect?.(surface.id)} />)}
    {!renderElements && scene.pulleys.map((pulley) => <PulleyElement key={pulley.id} pulley={pulley} scene={scene} tokens={tokens} selected={selectionId === pulley.id} onSelect={() => onSelect?.(pulley.id)} />)}
    {!renderElements && scene.ropes.map((rope) => <RopeElement key={rope.id} rope={rope} scene={scene} tokens={tokens} selected={selectionId === rope.id} onSelect={() => onSelect?.(rope.id)} />)}
    {!renderElements && scene.bodies.map((body) => <BlockElement key={body.id} body={body} scene={scene} tokens={tokens} selected={selectionId === body.id} onSelect={() => onSelect?.(body.id)} />)}
    {!renderElements && scene.appliedForces.map((force) => <AppliedForceElement key={force.id} force={force} scene={scene} tokens={tokens} selected={selectionId === force.id} onSelect={() => onSelect?.(force.id)} />)}
    {renderElements?.()}
    {!mini && !renderElements && <Text x={24} y={608} text={`g ${scene.g.toFixed(1)} m/s²`} fontFamily="Geist Mono Variable" fontSize={13} fill={tokens.muted} listening={false} />}
    {children}
  </>;
}
function id(prefix: string) { return `${prefix}-${crypto.randomUUID().slice(0, 8)}`; }
function SceneIds(scene: Scene) { return [...scene.surfaces, ...scene.bodies, ...scene.pulleys, ...scene.ropes, ...scene.appliedForces].map(({ id: elementId }) => elementId); }
function ScaleInGroup({ x, y, active, children }: { x: number; y: number; active: boolean; children: React.ReactNode }) {
  const ref = useRef<Konva.Group>(null);
  useEffect(() => {
    if (!active || !ref.current) return;
    const node = ref.current;
    if (window.matchMedia("(prefers-reduced-motion: reduce)").matches) { node.scale({ x: 1, y: 1 }); return; }
    node.scale({ x: .92, y: .92 });
    const tween = new Konva.Tween({ node, scaleX: 1, scaleY: 1, duration: .14, easing: Konva.Easings.EaseOut });
    tween.play();
    return () => tween.destroy();
  }, [active]);
  return <Group ref={ref} x={x} y={y} offsetX={x} offsetY={y}>{children}</Group>;
}
function poseCenter(scene: Scene, elementId: string | null) {
  const body = scene.bodies.find((item) => item.id === elementId); if (body) return bodyPose(scene, body);
  const surface = scene.surfaces.find((item) => item.id === elementId); if (surface) return { x: surface.x + 80, y: surface.y - 40 };
  const pulley = scene.pulleys.find((item) => item.id === elementId); if (pulley) return pulley;
  const force = scene.appliedForces.find((item) => item.id === elementId); if (force) { const body = scene.bodies.find((item) => item.id === force.bodyId); if (body) return bodyPose(scene, body); }
  return { x: 550, y: 60 };
}
function accelerationLabel(scene: Scene, body: Body, answer: Analysis, scale: number, occupied: { x: number; y: number; width: number; height: number }[] = []) {
  const pose = bodyPose(scene, body), width = 128 / scale, height = 18 / scale;
  const candidates = [{ x: pose.x + 38 / scale, y: pose.y - 40 / scale }, { x: pose.x + 38 / scale, y: pose.y + 24 / scale }, { x: pose.x - width - 10 / scale, y: pose.y - 40 / scale }, { x: pose.x - width - 10 / scale, y: pose.y + 24 / scale }];
  const heads = answer.forces.filter(({ bodyId }) => bodyId === body.id).map((force) => {
    const start = forceEdgePoint(pose, force.angleDeg, pose.rotationDeg), angle = -force.angleDeg * Math.PI / 180, length = Math.max(24, Math.min(160, force.magnitude * 3)) / scale;
    return { x: start.x + Math.cos(angle) * length, y: start.y + Math.sin(angle) * length };
  });
  const overlaps = (candidate: { x: number; y: number }) => {
    const bodies = scene.bodies.map((item) => bodyPose(scene, item));
    return bodies.some((point) => candidate.x < point.x + 30 && candidate.x + width > point.x - 30 && candidate.y < point.y + 30 && candidate.y + height > point.y - 30) || heads.some((point) => candidate.x < point.x + 16 / scale && candidate.x + width > point.x - 16 / scale && candidate.y < point.y + 16 / scale && candidate.y + height > point.y - 16 / scale) || occupied.some((rect) => candidate.x < rect.x + rect.width && candidate.x + width > rect.x && candidate.y < rect.y + rect.height && candidate.y + height > rect.y);
  };
  return candidates.find((candidate) => !overlaps(candidate)) ?? candidates[0];
}
export function Stage({ children }: { children?: ReactNode }) {
  const hostRef = useRef<HTMLDivElement>(null), stageRef = useRef<Konva.Stage>(null);
  const scene = useSceneStore((state) => state.scene), tool = useSceneStore((state) => state.tool), selectionId = useSceneStore((state) => state.selectionId), mode = useSceneStore((state) => state.mode);
  const tokens = useThemeTokens();
  const playback = useAnalyzePlayback(scene, mode);
  const [size, setSize] = useState({ width: 0, height: 0 }), [preview, setPreview] = useState<{ x: number; y: number } | null>(null), [ropePicks, setRopePicks] = useState<RopePick[]>([]), [forceStart, setForceStart] = useState<{ bodyId: string; x: number; y: number; rotationDeg: number } | null>(null), [liveIssue, setLiveIssue] = useState<null | { code: string; message: string; elementId?: string }>(null), [hoverId, setHoverId] = useState<string | null>(null), [editorFor, setEditorFor] = useState<string | null>(null), [enteringId, setEnteringId] = useState<string | null>(null);
  const [ringBodyId, setRingBodyId] = useState<string | null>(null), [agentForceId, setAgentForceId] = useState<string | null>(null), [reference, setReference] = useState<Analysis | null>(null), [feedbackFindingId, setFeedbackFindingId] = useState<string | null>(null), [errorLine, setErrorLine] = useState(""), [pulseForces, setPulseForces] = useState(false);
  const studentForces = useSceneStore((state) => state.studentForces), selectedStudentForceId = useSceneStore((state) => state.selectedStudentForceId), findings = useSceneStore((state) => state.findings), checkState = useSceneStore((state) => state.checkState), feedbackStep = useSceneStore((state) => state.feedbackStep);
  const previousScene = useRef(scene), enteringTimer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const lastValidatedScene = useRef(scene);
  useEffect(() => { if(mode!=="exercise"){setRingBodyId(null);setAgentForceId(null);setFeedbackFindingId(null);useSceneStore.getState().setFeedbackStep(0);} },[mode]);
  useEffect(() => { if(ringBodyId&&!scene.bodies.some(({id})=>id===ringBodyId))setRingBodyId(null);if(agentForceId&&!studentForces.some(({id})=>id===agentForceId))setAgentForceId(null); },[ringBodyId,agentForceId,scene.bodies,studentForces]);
  const transform = useMemo<StageTransform>(() => { const scale = Math.min(1, size.width / WORLD_W || 1, size.height / WORLD_H || 1), offsetX = (size.width - WORLD_W * scale) / 2, offsetY = (size.height - WORLD_H * scale) / 2; return { scale, offsetX, offsetY, worldToScreen: (x,y) => ({ x: offsetX + x * scale, y: offsetY + y * scale }), screenToWorld: (x,y) => ({ x: (x - offsetX) / scale, y: (y - offsetY) / scale }) }; }, [size]);
  const arrowsMs = playback.answer ? 400 + 80 * Math.max(0, new Set(playback.answer.forces.map(({ bodyId }) => bodyId)).size - 1) : 400;
  const barStart = arrowsMs, movementStart = arrowsMs + 500;
  const moving = playback.status === "playing" || playback.status === "done";
  const motionProgress = playback.reduced ? 0 : easeProgress(playback.elapsed, movementStart, 2000);
  const analysisScene = useMemo(() => {
    if (!playback.answer || !motionProgress) return scene;
    const bodies = scene.bodies.map((body) => {
      const motion = playback.answer!.motion.find(({ bodyId }) => bodyId === body.id);
      if (!motion) return body;
      const shift = displacementAt(scene, body, motion.directionDeg, playback.answer!.acceleration, motionProgress);
      if (body.surfaceId) {
        const surface = scene.surfaces.find(({ id }) => id === body.surfaceId);
        if (surface) {
          const unit = { x: Math.cos(surface.angleDeg * Math.PI / 180), y: -Math.sin(surface.angleDeg * Math.PI / 180) };
          return { ...body, s: Math.max(0, Math.min(1, body.s + (shift.x * unit.x + shift.y * unit.y) / surface.length)) };
        }
      }
      return { ...body, x: body.x + shift.x, y: body.y + shift.y };
    });
    return { ...scene, bodies };
  }, [scene, playback.answer, motionProgress]);
  activeTransform = transform;
  useEffect(() => { window.dispatchEvent(new Event("anysics-stage-transform")); }, [transform]);
  useEffect(() => {
    const before = new Set(SceneIds(previousScene.current)), added = SceneIds(scene).find((elementId) => !before.has(elementId));
    previousScene.current = scene;
    if (!added) return;
    if(enteringTimer.current) clearTimeout(enteringTimer.current); setEnteringId(added);
    enteringTimer.current = setTimeout(() => setEnteringId(null), 180);
    return () => { if(enteringTimer.current) clearTimeout(enteringTimer.current); };
  }, [scene]);
  useEffect(() => { const node = hostRef.current; if (!node) return; const observer = new ResizeObserver(([entry]) => setSize({ width: entry.contentRect.width, height: entry.contentRect.height })); observer.observe(node); return () => observer.disconnect(); }, []);
  useEffect(() => { const onKey = (event: KeyboardEvent) => handleCanvasKey(event, (key) => { const target = event.target as HTMLElement | null, canvasFocused = target === hostRef.current || !!target?.closest(".canvas-element-button"); if (key === "Escape") { setRopePicks([]); setForceStart(null); setLiveIssue(null); setEditorFor(null); setRingBodyId(null); setAgentForceId(null); setFeedbackFindingId(null); useSceneStore.getState().setFeedbackStep(0); useSceneStore.getState().setTool(null); useSceneStore.getState().select(null); } else if (mode === "exercise" && canvasFocused && (key === "Delete" || key === "Backspace") && selectedStudentForceId) { event.preventDefault(); useSceneStore.getState().removeStudentForce(selectedStudentForceId); } else if (mode === "build" && canvasFocused && (key === "Delete" || key === "Backspace") && selectionId) { event.preventDefault(); useSceneStore.getState().remove(selectionId); } else if (mode === "build" && canvasFocused && selectionId && ["ArrowLeft", "ArrowRight", "ArrowUp", "ArrowDown"].includes(key)) { event.preventDefault(); nudgeSelection(scene, selectionId, key); } else if (mode === "build" && canvasFocused && key === "Enter" && selectionId) setEditorFor(selectionId); }); window.addEventListener("keydown", onKey); return () => window.removeEventListener("keydown", onKey); }, [selectionId, selectedStudentForceId, scene, mode]);
  const worldPointer = useCallback(() => { const pos = stageRef.current?.getPointerPosition(); return pos ? transform.screenToWorld(pos.x, pos.y) : { x: 0, y: 0 }; }, [transform]);
  const acceptRopePick = (picked: RopePick) => {
    const result = nextRopePicks(ropePicks, picked);
    setRopePicks(result.picks);
    if (result.issue) { setLiveIssue(result.issue); return; }
    if (result.rope) {
      const checked = buildRope(scene, result.rope);
      if (checked.issue) { setLiveIssue(checked.issue); return; }
      useSceneStore.getState().add("rope", result.rope);
      for (const body of repositionHangingBodies(scene, result.rope)) useSceneStore.getState().update(body.id, { x: body.x });
      setLiveIssue(null);
    }
  };
  const clickBody = (body: Body) => {
    if (mode === "exercise") { setRingBodyId(body.id); setAgentForceId(null); useSceneStore.getState().selectStudentForce(null); setTimeout(() => document.querySelector<HTMLButtonElement>("[data-force-ring] button")?.focus(), 0); return; }
    if (tool === "rope") { acceptRopePick({ kind: "body", id: body.id }); return; }
    if (tool === "applied") return;
    useSceneStore.getState().select(body.id);
  };
  const clickPulley = (pulley: Pulley) => {
    if (tool === "rope") { acceptRopePick({ kind: "pulley", id: pulley.id }); return; }
    useSceneStore.getState().select(pulley.id);
  };
  const place = (point: { x: number; y: number }) => {
    const store = useSceneStore.getState(), activeTool = store.tool;
    if (!activeTool) { store.select(null); return; }
    const result = createPlacement(scene, activeTool, point);
    if (!result) { if(activeTool === "block") setLiveIssue(validate({ ...scene, bodies: [...scene.bodies, {} as Body] })[0]); return; }
    store.add(result.kind, result.element);
  };
  const issues = validate(scene), issue = liveIssue ?? issues[0] ?? null, anchor = issue ? (issue.elementId ? poseCenter(scene, issue.elementId) : { x: 550, y: 56 }) : poseCenter(scene, selectionId), selectedPose = poseCenter(scene, selectionId), screenAnchor = transform.worldToScreen(anchor.x, anchor.y), screenSelected = transform.worldToScreen(selectedPose.x, selectedPose.y);
  const barWorldAnchor = scene.surfaces.length ? (() => { const surface = scene.surfaces[0], point = pointOnSurface(surface, 0.5); return { x: point.x, y: point.y + 40 }; })() : (() => { const pulley = scene.pulleys[0]; return pulley ? { x: pulley.x, y: pulley.y + pulleyRadius(scene, pulley) + 40 } : { x: 550, y: 440 }; })();
  const barScreenAnchor = transform.worldToScreen(barWorldAnchor.x, barWorldAnchor.y);
  const chips = scrubberSpecs(scene, selectionId);
  const pickStudentForce = (bodyId: string, type: StudentForce["type"]) => { const force: StudentForce = { id: id("student-force"), bodyId, type, exertedBy: "", angleDeg: 45 }; useSceneStore.getState().addStudentForce(force); setRingBodyId(null); setAgentForceId(force.id); };
  const runCheck = async () => { const store = useSceneStore.getState(); if (store.checkState === "checking" || !store.studentForces.length) return; store.setFindings([]); store.setCheckState("checking"); setErrorLine(""); setFeedbackFindingId(null); setReference(null); try { const result = await check(scene, store.studentForces); setReference(result.reference); store.setFindings(result.findings); if (!result.findings.length && !window.matchMedia("(prefers-reduced-motion: reduce)").matches) { setPulseForces(true); setTimeout(() => setPulseForces(false), 600); } } catch (error) { setErrorLine(error instanceof ApiError ? error.detail : error instanceof Error ? error.message : "Request failed"); store.setCheckState("error"); } };
  const findingKey = (finding: Finding, index: number) => `${index}:${finding.studentForceId ?? `${finding.bodyId}:${finding.forceType}`}`;
  const clickFlag = (finding: Finding, index: number) => { const key = findingKey(finding,index), store = useSceneStore.getState(); if (feedbackFindingId !== key) { setFeedbackFindingId(key); store.setFeedbackStep(1); return; } if (feedbackStep >= 3) { setFeedbackFindingId(null); store.setFeedbackStep(0); return; } store.setFeedbackStep(feedbackStep + 1); };
  const onStageDown = (event: Konva.KonvaEventObject<MouseEvent>) => { const point = worldPointer(); if (mode === "build" && tool && tool !== "rope" && tool !== "applied") { place(point); return; } if (event.target !== event.target.getStage()) return; setLiveIssue(null); useSceneStore.getState().select(null); if(mode==="exercise")useSceneStore.getState().selectStudentForce(null); };
  const onStageUp = () => { if (!forceStart) return; const point=worldPointer(), dx=point.x-forceStart.x, dy=point.y-forceStart.y, dragged=Math.hypot(dx,dy)>=5; const force: AppliedForce={id:id("f"),bodyId:forceStart.bodyId,magnitude:dragged?Math.min(1000,Math.max(1,Math.hypot(dx,dy)/6)):10,angleDeg:dragged?-Math.atan2(dy,dx)*180/Math.PI:0}; useSceneStore.getState().add("appliedForce",force); setForceStart(null); };
  const onMove = () => { const point = worldPointer(); if (tool) setPreview(point); };
  const stageCursor = tool ? "crosshair" : "default";
  const visibleIssue = issue;
  useEffect(() => { if (scene !== lastValidatedScene.current) { lastValidatedScene.current = scene; if (liveIssue && !validate(scene).some((item) => item.code === liveIssue.code && item.elementId === liveIssue.elementId)) setLiveIssue(null); } }, [scene, liveIssue]);
  return <div ref={hostRef} tabIndex={0} role="region" aria-label="Canvas" className="absolute inset-0 overflow-hidden" onDragOver={(event) => { if (mode !== "build") return; event.preventDefault(); const rect = hostRef.current!.getBoundingClientRect(); setPreview(transform.screenToWorld(event.clientX-rect.left,event.clientY-rect.top)); }} onDragLeave={() => setPreview(null)} onDrop={(event) => { if (mode !== "build") return; event.preventDefault(); const kind = event.dataTransfer.getData("application/anysics-tool"); if (kind) { useSceneStore.getState().setTool(kind as "block"|"surface"|"pulley"|"rope"|"applied"); const rect=hostRef.current!.getBoundingClientRect(); place(transform.screenToWorld(event.clientX-rect.left,event.clientY-rect.top)); setPreview(null); } useSceneStore.getState().setTool(null); }} >
    {size.width > 0 && <KonvaStage ref={stageRef} width={size.width} height={size.height} onMouseDown={onStageDown} onMouseUp={onStageUp} onTouchStart={onStageDown as never} onTouchEnd={onStageUp} onMouseMove={onMove} onMouseLeave={() => setPreview(null)} style={{ position:"absolute", inset:0, cursor:stageCursor }}>
      <Layer><Group x={transform.offsetX} y={transform.offsetY} scaleX={transform.scale} scaleY={transform.scale}><SceneDrawing scene={scene} tokens={tokens} selectionId={selectionId} onSelect={(elementId) => useSceneStore.getState().select(elementId)} renderElements={() => <>
        {scene.surfaces.map((surface) => {const center=pointOnSurface(surface,.5);return <ScaleInGroup key={surface.id} x={center.x} y={center.y} active={enteringId===surface.id}><SurfaceElement surface={surface} tokens={tokens} selected={selectionId===surface.id} invalid={issue?.elementId===surface.id} draggable={mode==="build"&&!tool} onSelect={()=>useSceneStore.getState().select(surface.id)} onDragEnd={(x,y)=>useSceneStore.getState().update(surface.id,{x,y})} /></ScaleInGroup>;})}
        {scene.pulleys.map((pulley) => <ScaleInGroup key={pulley.id} x={pulley.x} y={pulley.y} active={enteringId===pulley.id}><PulleyElement pulley={pulley} scene={scene} tokens={tokens} selected={selectionId===pulley.id} draggable={mode==="build"&&!tool} onHover={(hovered)=>setHoverId(hovered?pulley.id:null)} onSelect={()=>clickPulley(pulley)} onMove={(x,y)=>useSceneStore.getState().update(pulley.id,{x,y})} /></ScaleInGroup>)}
        {(mode === "analyze" && moving ? analysisScene : scene).bodies.map((body) => {const drawScene=mode === "analyze"&&moving?analysisScene:scene, pose=bodyPose(drawScene,body);return <ScaleInGroup key={body.id} x={pose.x} y={pose.y} active={enteringId===body.id}><BlockElement body={body} scene={drawScene} tokens={tokens} selected={selectionId===body.id} invalid={issue?.elementId===body.id} draggable={mode==="build"&&!tool} onSelect={()=>clickBody(body)} onDown={()=>{if(mode==="build"&&tool==="applied")setForceStart({bodyId:body.id,...bodyPose(scene,body)});}} onMove={(x,y)=> { const snap=nearestSurface(scene,{x,y}), surface=snap&&snap.distance<60?snap:null; useSceneStore.getState().update(body.id,body.surfaceId||surface?{surfaceId:surface?.surfaceId??body.surfaceId,s:surface?.s??body.s}:{x,y}); }} /></ScaleInGroup>;})}
        {mode !== "analyze" && scene.appliedForces.map((force) => {const body=scene.bodies.find((item)=>item.id===force.bodyId),pose=body?bodyPose(scene,body):{x:0,y:0};return <ScaleInGroup key={force.id} x={pose.x} y={pose.y} active={enteringId===force.id}><AppliedForceElement force={force} scene={scene} tokens={tokens} selected={selectionId===force.id} draggable={mode==="build"} onSelect={()=>useSceneStore.getState().select(force.id)} onMove={(angleDeg,magnitude)=>useSceneStore.getState().update(force.id,{angleDeg,magnitude})} /></ScaleInGroup>;})}
        {(mode === "analyze"&&moving?analysisScene:scene).ropes.map((rope) => {const drawScene=mode === "analyze"&&moving?analysisScene:scene,path=ropePath(drawScene,rope),xs=path.filter((_,i)=>i%2===0),ys=path.filter((_,i)=>i%2===1),x=(Math.min(...xs)+Math.max(...xs))/2,y=(Math.min(...ys)+Math.max(...ys))/2;return <ScaleInGroup key={`rope-top-${rope.id}`} x={x} y={y} active={false}><RopeElement rope={rope} scene={drawScene} tokens={tokens} selected={selectionId===rope.id} onHover={(hovered)=>setHoverId(hovered?rope.id:null)} onSelect={()=>useSceneStore.getState().select(rope.id)} /></ScaleInGroup>;})}
        {mode === "analyze" && playback.answer?.supported && playback.elapsed > 0 && (() => {
          const answer = playback.answer, order = [...new Set(answer.forces.map(({ bodyId }) => bodyId))];
          const symbol: Record<string, string> = { gravity: "mg", normal: "N", friction: "f", tension: "T", applied: "F" };
          const arrowNodes = answer.forces.flatMap((force, index) => {
            const body = analysisScene.bodies.find(({ id }) => id === force.bodyId); if (!body) return [];
            const bodyIndex = Math.max(0, order.indexOf(force.bodyId)), progress = playback.reduced ? 1 : easeProgress(playback.elapsed, bodyIndex * 80, 400);
            const pose = bodyPose(analysisScene, body), start = forceEdgePoint(pose, force.angleDeg, pose.rotationDeg);
            return [<ForceArrow key={`ai-${force.bodyId}-${force.type}-${index}`} x={start.x} y={start.y} angleDeg={force.angleDeg} length={Math.max(24, Math.min(160, force.magnitude * 3)) / transform.scale} color={tokens[`force-${force.type}` as keyof typeof tokens]} aiMarker progress={progress} selectable={false} />];
          });
          const occupied: { x: number; y: number; width: number; height: number }[] = [];
          const labels = answer.regime !== "static" ? answer.motion.flatMap((motion) => {
            const body = analysisScene.bodies.find(({ id }) => id === motion.bodyId); if (!body) return [];
            const point = accelerationLabel(analysisScene, body, answer, transform.scale, occupied);
            occupied.push({ ...point, width: 128 / transform.scale, height: 18 / transform.scale });
            return [<Text key={`accel-${body.id}`} x={point.x} y={point.y} width={128 / transform.scale} text={`a ${answer.acceleration.toFixed(2)} m/s²`} fontFamily="Geist Mono Variable" fontSize={13 / transform.scale} fill={tokens.ink} listening={false} />];
          }) : [];
          const forceLabels = answer.forces.flatMap((force, index) => {
            const body = analysisScene.bodies.find(({ id }) => id === force.bodyId); if (!body) return [];
            const pose = bodyPose(analysisScene, body), angle = -force.angleDeg * Math.PI / 180, length = Math.max(24, Math.min(160, force.magnitude * 3)) / transform.scale, start = forceEdgePoint(pose, force.angleDeg, pose.rotationDeg), tip = { x: start.x + Math.cos(angle) * length, y: start.y + Math.sin(angle) * length }, width = (symbol[force.type].length * 9 + 4) / transform.scale, height = 16 / transform.scale;
            const candidates = [{ x: tip.x + 8 / transform.scale, y: tip.y - height / 2 }, { x: tip.x - width - 8 / transform.scale, y: tip.y - height / 2 }, { x: tip.x + 8 / transform.scale, y: tip.y - 22 / transform.scale }, { x: tip.x - width - 8 / transform.scale, y: tip.y + 8 / transform.scale }];
            const boxes = analysisScene.bodies.map((item) => bodyPose(analysisScene, item));
            const point = candidates.find((candidate) => !boxes.some((box) => candidate.x < box.x + 28 && candidate.x + width > box.x - 28 && candidate.y < box.y + 28 && candidate.y + height > box.y - 28) && !occupied.some((box) => candidate.x < box.x + box.width && candidate.x + width > box.x && candidate.y < box.y + box.height && candidate.y + height > box.y)) ?? candidates[0];
            occupied.push({ ...point, width, height });
            return [<Text key={`force-label-${index}`} x={point.x} y={point.y} width={width} text={symbol[force.type]} fontFamily="Geist Mono Variable" fontSize={13 / transform.scale} fill={tokens[`force-${force.type}` as keyof typeof tokens]} listening={false} />];
          });
          let tensionLabel = null;
          if (answer.tension != null && answer.tension > 0 && analysisScene.ropes[0]) {
            const path = ropePath(analysisScene, analysisScene.ropes[0]), mid = Math.floor(path.length / 4) * 2;
            const width = 88 / transform.scale, height = 18 / transform.scale, candidates = [{ x: path[mid] + 14 / transform.scale, y: path[mid + 1] - 24 / transform.scale }, { x: path[mid] - width - 14 / transform.scale, y: path[mid + 1] - 24 / transform.scale }, { x: path[mid] + 14 / transform.scale, y: path[mid + 1] + 8 / transform.scale }];
            const boxes = analysisScene.bodies.map((body) => bodyPose(analysisScene, body));
            const point = candidates.find((candidate) => !boxes.some((box) => candidate.x < box.x + 28 && candidate.x + width > box.x - 28 && candidate.y < box.y + 28 && candidate.y + height > box.y - 28) && !occupied.some((box) => candidate.x < box.x + box.width && candidate.x + width > box.x && candidate.y < box.y + box.height && candidate.y + height > box.y)) ?? candidates[0];
            tensionLabel = <Text x={point.x} y={point.y} width={width} text={`T ${answer.tension.toFixed(1)} N`} fontFamily="Geist Mono Variable" fontSize={13 / transform.scale} fill={tokens["force-tension"]} listening={false} />;
          }
          const ghosts = playback.reduced ? answer.motion.flatMap((motion) => {
            const body = scene.bodies.find(({ id }) => id === motion.bodyId); if (!body) return [];
            const pose = bodyPose(scene, body), shift = displacementAt(scene, body, motion.directionDeg, answer.acceleration, 1);
            const surface = body.surfaceId ? scene.surfaces.find(({ id }) => id === body.surfaceId) : null;
            const endBody = surface ? { ...body, s: Math.max(0, Math.min(1, body.s + (shift.x * Math.cos(surface.angleDeg * Math.PI / 180) - shift.y * Math.sin(surface.angleDeg * Math.PI / 180)) / surface.length)) } : { ...body, x: body.x + shift.x, y: body.y + shift.y };
            const end = bodyPose({ ...scene, bodies: scene.bodies.map((item) => item.id === body.id ? endBody : item) }, body);
            return [<Group key={`ghost-${body.id}`} x={end.x} y={end.y} rotation={end.rotationDeg} listening={false}><Rect x={-28} y={-28} width={56} height={56} stroke={tokens.muted} strokeWidth={2 / transform.scale} dash={[6 / transform.scale, 4 / transform.scale]} cornerRadius={4} /></Group>, <ForceArrow key={`displacement-${body.id}`} x={pose.x} y={pose.y} angleDeg={motion.directionDeg} length={Math.hypot(shift.x, shift.y)} color={tokens.muted} dashed selectable={false} />];
          }) : [];
          return <>{arrowNodes}{labels}{forceLabels}{tensionLabel}{ghosts}</>;
        })()}
        {mode === "exercise" && agentForceId && (() => { const force = studentForces.find(({id}) => id === agentForceId), body = force && scene.bodies.find(({id}) => id === force.bodyId); if (!force || !body) return null; const surface = body.surfaceId && scene.surfaces.find(({id}) => id === body.surfaceId), ropes = scene.ropes.filter((rope) => rope.fromBodyId === body.id || rope.toBodyId === body.id); return <>{surface && <Line points={[surface.x,surface.y,...Object.values(surfaceEnd(surface))]} stroke={tokens.accent} strokeWidth={6/transform.scale} opacity={.72} listening={false} />}{ropes.map((rope) => <Line key={rope.id} points={ropePath(scene,rope)} stroke={tokens.accent} strokeWidth={6/transform.scale} opacity={.72} listening={false} />)}</>; })()}
        {scene.surfaces.map((surface) => { const end=surfaceEnd(surface), covered=scene.pulleys.some((pulley)=>Math.hypot(pulley.x-end.x,pulley.y-end.y)<pulleyRadius(scene,pulley)+8), active=selectionId===surface.id||hoverId===surface.id; return <Circle key={`${surface.id}-handle`} x={end.x} y={end.y} radius={12} fill={tokens.accent} opacity={active&&!covered?.8:0} listening={!covered} hitStrokeWidth={32} draggable={mode==="build"&&!tool&&!covered} onMouseEnter={()=>setHoverId(surface.id)} onMouseLeave={()=>setHoverId(null)} onClick={()=>useSceneStore.getState().select(surface.id)} onTap={()=>useSceneStore.getState().select(surface.id)} onDragMove={(event)=>{const p=event.target.position(), dx=p.x-surface.x,dy=surface.y-p.y; const angle=Math.min(75,Math.max(0,Math.round(Math.atan2(dy,dx)*180/Math.PI))); useSceneStore.getState().update(surface.id,{angleDeg:angle,length:Math.max(100,Math.hypot(dx,dy))});}} onDragEnd={()=>{}} />; })}
        {preview && tool === "block" && <Rect x={preview.x-28} y={preview.y-28} width={56} height={56} cornerRadius={4} stroke={tokens.accent} strokeWidth={2} dash={[5,4]} listening={false} />}
        {preview && tool === "surface" && <Line points={[preview.x,preview.y,preview.x+420,preview.y]} stroke={tokens.accent} strokeWidth={3} dash={[5,4]} listening={false} />}
        {preview && tool === "pulley" && <Circle x={preview.x} y={preview.y} radius={20} stroke={tokens.accent} strokeWidth={2} dash={[5,4]} listening={false} />}
        {preview && tool === "applied" && <Arrow points={[preview.x,preview.y,preview.x+60,preview.y]} stroke={tokens["force-applied"]} fill={tokens["force-applied"]} strokeWidth={2} dash={[5,4]} listening={false} />}
        {tool === "rope" && ropePicks.length > 0 && <Line points={[...(ropePicks.length===1 ? (()=>{ const body=scene.bodies.find(({id})=>id===ropePicks[0].id); const p=body?bodyPose(scene,body):{x:0,y:0};return [p.x,p.y];})() : (()=>{ const pulley=scene.pulleys.find(({id})=>id===ropePicks[1]?.id); return pulley?[pulley.x,pulley.y]:[];})()), ...(preview?[preview.x,preview.y]:[])]} stroke={tokens.accent} strokeWidth={2} dash={[5,4]} listening={false} />}
        {forceStart && preview && (()=>{const angle=-Math.atan2(preview.y-forceStart.y,preview.x-forceStart.x)*180/Math.PI,start=forceEdgePoint(forceStart,angle,forceStart.rotationDeg);return <Line points={[start.x,start.y,preview.x,preview.y]} stroke={tokens["force-applied"]} strokeWidth={3} pointerAtBeginning={false} pointerAtEnding listening={false} />;})()}
        {mode === "exercise" && studentForces.map((force) => { const body=scene.bodies.find(({id})=>id===force.bodyId); if(!body)return null; const pose=bodyPose(scene,body),start=forceEdgePoint(pose,force.angleDeg,pose.rotationDeg),selected=force.id===selectedStudentForceId,color=force.type==="motion"||force.type==="air"?tokens.muted:tokens[`force-${force.type}` as keyof typeof tokens]; return <Group key={force.id} onMouseDown={(event)=>{event.cancelBubble=true;hostRef.current?.focus({preventScroll:true});useSceneStore.getState().selectStudentForce(force.id);}} onTap={(event)=>{event.cancelBubble=true;useSceneStore.getState().selectStudentForce(force.id);}}><StudentArrow force={force} x={start.x} y={start.y} length={80/transform.scale} color={color} selected={selected} onAngleChange={(angleDeg)=>{useSceneStore.getState().updateStudentForce(force.id,{angleDeg});setAgentForceId(null);}} /></Group>; })}
        {mode === "exercise" && feedbackStep === 3 && (() => { const selectedIndex=findings.findIndex((finding,index)=>findingKey(finding,index)===feedbackFindingId), keyFinding=findings[selectedIndex]; return keyFinding && reference ? reference.forces.filter((force)=>force.bodyId===keyFinding.bodyId).map((force,index)=>{const body=scene.bodies.find(({id})=>id===force.bodyId);if(!body)return null;const pose=bodyPose(scene,body),start=forceEdgePoint(pose,force.angleDeg,pose.rotationDeg),color=tokens[`force-${force.type}` as keyof typeof tokens],symbol:Record<string,string|undefined>={gravity:"mg",normal:"N",friction:"f",tension:"T",applied:"F"};return <ForceArrow key={`${force.bodyId}-${force.type}-${index}`} x={start.x} y={start.y} angleDeg={force.angleDeg} length={Math.max(24,Math.min(160,(force.magnitude??0)*3))/transform.scale} color={color} symbol={symbol[force.type]} dashed opacity={.6} selectable={false} />;}) : null; })()}
        <Rect x={12} y={592} width={184} height={44} fill="transparent" onClick={() => useSceneStore.getState().select("__gravity")} onTap={() => useSceneStore.getState().select("__gravity")} />
        <Text x={24} y={608} text={`g ${scene.g.toFixed(1)} m/s²`} fontFamily="Geist Mono Variable" fontSize={13} fill={tokens.muted} listening={false} />
      </>} >{children}</SceneDrawing></Group></Layer>
    </KonvaStage>}
    {selectionId === "__gravity" && mode === "build" && <Scrubber kind="g" value={scene.g} editable={mode === "build"} open={editorFor === "__gravity"} onCommit={() => setEditorFor(null)} style={{ left: 18, bottom: 52 }} />}
    {mode === "build" && chips.map((chip,index)=> <Scrubber key={chip.kind} kind={chip.kind} id={chip.id ?? undefined} value={chip.value} editable={mode === "build"} open={editorFor===selectionId&&index===0} onCommit={() => setEditorFor(null)} style={{ left: Math.min(Math.max(8,screenSelected.x+38),Math.max(8,size.width-128)), top: screenSelected.y-22+index*48 }} />)}
    {scene.pulleys.filter((item)=>item.id===selectionId||item.id===hoverId).map((pulley)=>{const point=transform.worldToScreen(pulley.x+pulleyRadius(scene,pulley)+5,pulley.y-pulleyRadius(scene,pulley));return <span key={`lock-${pulley.id}`} title="Frictionless" aria-label="Frictionless" className="pointer-events-auto absolute z-20 text-muted" style={{left:point.x,top:point.y}}><LockSimple size={16} weight="regular" /></span>;})}
    {scene.ropes.filter((item)=>item.id===selectionId||item.id===hoverId).map((rope)=>{const path=ropePath(scene,rope), index=Math.max(0,Math.floor(path.length/4)), point=transform.worldToScreen(path[index]??0,path[index+1]??0);return <span key={`lock-${rope.id}`} title="Massless" aria-label="Massless" className="pointer-events-auto absolute z-20 text-muted" style={{left:point.x,top:point.y}}><LockSimple size={16} weight="regular" /></span>;})}
    {mode === "exercise" && ringBodyId && (() => { const body=scene.bodies.find(({id})=>id===ringBodyId); if(!body)return null; const point=transform.worldToScreen(bodyPose(scene,body).x,bodyPose(scene,body).y); return <ForceRing x={point.x} y={point.y} onPick={(type)=>pickStudentForce(body.id,type)} onClose={()=>setRingBodyId(null)} />; })()}
    {mode === "exercise" && agentForceId && (() => {
      const force=studentForces.find(({id})=>id===agentForceId), body=force&&scene.bodies.find(({id})=>id===force.bodyId); if(!force||!body)return null;
      const pose=bodyPose(scene,body), screenBody=transform.worldToScreen(pose.x,pose.y), surface=body.surfaceId&&scene.surfaces.find(({id})=>id===body.surfaceId), ropes=scene.ropes.filter((rope)=>rope.fromBodyId===body.id||rope.toBodyId===body.id);
      const choose=(exertedBy:string)=>{useSceneStore.getState().updateStudentForce(force.id,{exertedBy});setAgentForceId(null);};
      const buttonClass="absolute z-30 flex h-11 w-11 -translate-x-1/2 -translate-y-1/2 items-center justify-center rounded-full border border-accent bg-panel text-accent shadow-sm hover:bg-paper focus-visible:outline focus-visible:outline-2 focus-visible:outline-accent active:-translate-y-[calc(50%+1px)]";
      const surfaceCenter=surface?pointOnSurface(surface,.5):null, surfacePoint=surfaceCenter?transform.worldToScreen(surfaceCenter.x,surfaceCenter.y):null;
      const ropePoints=ropes.map((rope)=>{const path=ropePath(scene,rope), n=Math.floor(path.length/4)*2;return {rope,point:transform.worldToScreen(path[n]??pose.x,path[n+1]??pose.y)};});
      return <>
        {surface&&surfacePoint&&<button type="button" aria-label="Surface" title="Surface" className={buttonClass} style={{left:surfacePoint.x,top:surfacePoint.y-28}} onClick={()=>choose(surface.id)}><SurfaceGlyph className="h-6 w-6"/></button>}
        {ropePoints.map(({rope,point})=><button key={rope.id} type="button" aria-label="Rope" title="Rope" className={buttonClass} style={{left:point.x,top:point.y-28}} onClick={()=>choose(rope.id)}><RopeGlyph className="h-6 w-6"/></button>)}
        <button type="button" aria-label="Hand" title="Hand" className={buttonClass} style={{left:screenBody.x+48,top:screenBody.y-48}} onClick={()=>choose("hand")}><HandGrabbing size={24} weight="regular"/></button>
        <button type="button" aria-label="Earth" title="Earth" className={buttonClass} style={{left:size.width/2,top:size.height-96}} onClick={()=>choose("earth")}><Globe size={24} weight="regular"/></button>
      </>;
    })()}
    {mode === "exercise" && studentForces.map((force)=>{const body=scene.bodies.find(({id})=>id===force.bodyId);if(!body)return null;const pose=bodyPose(scene,body),start=forceEdgePoint(pose,force.angleDeg,pose.rotationDeg),screenStart=transform.worldToScreen(start.x,start.y),tip=transform.worldToScreen(start.x+Math.cos(-force.angleDeg*Math.PI/180)*80/transform.scale,start.y+Math.sin(-force.angleDeg*Math.PI/180)*80/transform.scale),agent=force.exertedBy,surface=scene.surfaces.find(({id})=>id===agent),rope=scene.ropes.find(({id})=>id===agent);return <span key={`force-ui-${force.id}`}>
      {agent&&<span className="pointer-events-none absolute z-20 flex h-6 w-6 items-center justify-center rounded-full border border-hairline bg-panel text-muted" style={{left:screenStart.x-12,top:screenStart.y-12}}>{agent==="earth"?<Globe size={15}/>:agent==="hand"?<HandGrabbing size={15}/>:surface?<SurfaceGlyph className="h-4 w-4"/>:rope?<RopeGlyph className="h-4 w-4"/>:null}</span>}
      {pulseForces&&<span aria-hidden="true" className="force-pulse pointer-events-none absolute z-10 rounded-full border-2 border-accent" style={{left:screenStart.x-10,top:screenStart.y-10,width:20,height:20}}/>}
      {selectedStudentForceId===force.id&&<MagnitudeScrubber symbol={force.type==="gravity"?"mg":force.type==="normal"?"N":force.type==="friction"?"f":force.type==="tension"?"T":force.type==="applied"?"F":"a"} value={force.magnitude} onChange={(magnitude)=>useSceneStore.getState().updateStudentForce(force.id,{magnitude})} style={{left:tip.x+8,top:tip.y-22}}/>}
    </span>;})}
    {mode === "exercise" && findings.map((finding,index)=>{const body=scene.bodies.find(({id})=>id===finding.bodyId);if(!body)return null;let point:{x:number;y:number};const sameAnchorBefore=findings.slice(0,index).filter((item)=>item.bodyId===finding.bodyId&&(finding.studentForceId?item.studentForceId===finding.studentForceId:!item.studentForceId)).length;if(finding.kind==="missing"||!finding.studentForceId){const pose=bodyPose(scene,body);point=transform.worldToScreen(pose.x+28,pose.y-28+sameAnchorBefore*36/transform.scale);}else{const force=studentForces.find(({id})=>id===finding.studentForceId);if(!force)return null;const pose=bodyPose(scene,body),start=forceEdgePoint(pose,force.angleDeg,pose.rotationDeg);point=transform.worldToScreen(start.x+Math.cos(-force.angleDeg*Math.PI/180)*80/transform.scale,start.y+Math.sin(-force.angleDeg*Math.PI/180)*80/transform.scale+sameAnchorBefore*36/transform.scale);}const key=findingKey(finding,index),active=feedbackFindingId===key,message=feedbackStep===1?finding.question:feedbackStep===2?finding.explanation:null;return <span key={key}>
      <button type="button" aria-label="Feedback" title="Feedback" className="absolute z-30 flex h-11 w-11 -translate-x-1/2 -translate-y-1/2 items-center justify-center rounded-full text-signal focus-visible:outline focus-visible:outline-2 focus-visible:outline-accent" style={{left:point.x,top:point.y}} onClick={()=>clickFlag(finding,index)}><FlagPennant size={26} weight="fill"/><CaretRight className="absolute right-0 top-1" size={12} weight="bold"/></button>
      {active&&message&&<Feedback issue={{code:finding.kind,message}} style={{left:point.x+24,top:point.y-20}}/>}
    </span>;})}
    {mode === "exercise" && checkState === "error" && <Feedback issue={{code:"check-error",message:errorLine}} style={{left:16,bottom:92}}/>}
    {mode === "exercise" && <div className="absolute bottom-6 left-1/2 z-30 -translate-x-1/2">{checkState==="checking"?<div aria-label="Checking" className="h-14 w-14 animate-pulse rounded-[8px] bg-hairline"/>:<button type="button" aria-label={checkState==="error"?"Retry":"Check"} title={checkState==="error"?"Retry":"Check"} disabled={!studentForces.length} className="flex h-14 w-14 items-center justify-center rounded-[8px] bg-accent text-on-accent shadow-sm focus-visible:outline focus-visible:outline-2 focus-visible:outline-accent disabled:cursor-not-allowed disabled:opacity-40 active:-translate-y-px" onClick={runCheck}>{checkState==="error"?<ArrowClockwise size={26} weight="regular"/>:<CheckIcon size={26} weight="bold"/>}</button>}</div>}
    {mode === "analyze" && playback.answer?.supported && playback.elapsed >= barStart && <NetPullBar drive={playback.answer.drive} friction={playback.answer.maxStaticFriction} regime={playback.answer.regime} progress={playback.reduced ? 1 : easeProgress(playback.elapsed, barStart, 500)} hint={(playback.reduced || playback.elapsed >= barStart + 500) ? playback.answer.hint : undefined} style={{ left: Math.max(8, Math.min(size.width - 288, barScreenAnchor.x - 140)), top: barScreenAnchor.y }} tokens={{ friction: tokens["force-friction"], applied: tokens["force-applied"], ink: tokens.ink, muted: tokens.muted, panel: tokens.panel, hairline: tokens.hairline }} />}
    {mode === "analyze" && (playback.status === "error" || playback.status === "unsupported") && <Feedback issue={{ code: playback.status, message: playback.status === "error" ? playback.error : playback.answer?.reason ?? "Unsupported" }} style={{ left: Math.max(16, Math.min(size.width - 360, barScreenAnchor.x - 140)), top: barScreenAnchor.y - 56 }} />}
    <Feedback issue={mode === "build" ? visibleIssue : null} style={{ left: screenAnchor.x+24, top: screenAnchor.y-56 }} />
    {mode === "analyze" && <div className="absolute bottom-6 left-1/2 z-30 -translate-x-1/2"><AnalyzeAction playback={playback} /></div>}
    <div className="sr-only">{[...scene.bodies.map((item)=>({id:item.id,label:`Block ${item.label}`})),...scene.surfaces.map((item)=>({id:item.id,label:"Surface"})),...scene.pulleys.map((item)=>({id:item.id,label:"Pulley"})),...scene.ropes.map((item)=>({id:item.id,label:"Rope"})),...scene.appliedForces.map((item)=>({id:item.id,label:"Applied force"})),{id:"__gravity",label:"Gravity"}].map((item)=><button key={item.id} className="canvas-element-button" aria-label={item.label} onFocus={()=>useSceneStore.getState().select(item.id)} onClick={()=>useSceneStore.getState().select(item.id)} />)}{mode==="exercise"&&studentForces.map((force)=><button key={force.id} className="canvas-element-button" aria-label={forceNames[force.type]} onFocus={()=>useSceneStore.getState().selectStudentForce(force.id)} onClick={()=>useSceneStore.getState().selectStudentForce(force.id)}/>)}</div>
  </div>;
}
