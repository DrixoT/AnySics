import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import type { ReactNode } from "react";
import { Arrow, Circle, Group, Layer, Line, Rect, Stage as KonvaStage, Text } from "react-konva";
import Konva from "konva";
import { useSceneStore } from "../scene/store";
import type { AppliedForce, Body, Pulley, Scene } from "../scene/types";
import { useThemeTokens } from "../theme";
import { bodyPose, forceEdgePoint, nearestSurface, pointOnSurface, pulleyRadius, ropePath, sceneBounds, slopeUnit, surfaceEnd } from "../scene/geometry";
import { SurfaceElement } from "./elements/Surface";
import { BlockElement } from "./elements/Block";
import { PulleyElement } from "./elements/Pulley";
import { RopeElement } from "./elements/Rope";
import { AppliedForceElement } from "./elements/AppliedForce";
import { Feedback } from "./Feedback";
import { Scrubber, scrubberSpecs } from "./Scrubber";
import { validate } from "../scene/validate";
import { handleCanvasKey, nudgeSelection } from "./keyboard";
import { createPlacement } from "./placement";
import { buildRope, nextRopePicks, repositionHangingBodies, type RopePick } from "./ropeBuilder";
import { ExerciseCanvasLayer, ExerciseLayer } from "../exercise/ExerciseLayer";
import { forceNames } from "../glyphs/forces";
import { check, ApiError } from "../analyze/api";
import type { Analysis } from "../analyze/api";
import { AnalyzeAction, useAnalyzePlayback } from "../analyze/Playback";
import { NetPullBar } from "../analyze/NetPullBar";
import { displacementAt, ropeDisplacements, setPlayfieldBottom } from "../analyze/displacement";
import { redo, undo, useHistory } from "../scene/history";
import { ArrowUUpLeft, ArrowUUpRight } from "@phosphor-icons/react";
import { beats } from "../analyze/beats";
import { easeOutExpo } from "../analyze/animate";
import { AnalyzeLayer, analyzeLiveText } from "../analyze/AnalyzeLayer";
import { analyzeEndBounds, arrowBelowByBody, endSceneForAnswer, layoutAnalyzeLabels, overlayPlacement } from "../analyze/labels";
import { logEvent } from "../events";

const WORLD_W = 1100, WORLD_H = 640;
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
  const rope = scene.ropes.find((item) => item.id === elementId); if (rope) { const pulley = scene.pulleys.find((item) => item.id === rope.pulleyId); if (pulley) return { x: pulley.x + pulleyRadius(scene, pulley), y: pulley.y }; }
  const bounds = sceneBounds(scene);
  return { x: (bounds.minX + bounds.maxX) / 2, y: bounds.minY };
}
export function Stage({ children }: { children?: ReactNode }) {
  const hostRef = useRef<HTMLDivElement>(null), stageRef = useRef<Konva.Stage>(null);
  const scene = useSceneStore((state) => state.scene), tool = useSceneStore((state) => state.tool), selectionId = useSceneStore((state) => state.selectionId), mode = useSceneStore((state) => state.mode);
  const tokens = useThemeTokens();
  const playback = useAnalyzePlayback(scene, mode);
  const [size, setSize] = useState({ width: 0, height: 0 }), [preview, setPreview] = useState<{ x: number; y: number } | null>(null), [ropePicks, setRopePicks] = useState<RopePick[]>([]), [forceStart, setForceStart] = useState<{ bodyId: string; x: number; y: number; rotationDeg: number } | null>(null), [liveIssue, setLiveIssue] = useState<null | { code: string; message: string; elementId?: string }>(null), [hoverId, setHoverId] = useState<string | null>(null), [editorFor, setEditorFor] = useState<string | null>(null), [enteringId, setEnteringId] = useState<string | null>(null);
  const undoCount = useHistory((state) => mode === "build" ? state.build.length : mode === "exercise" ? state.exercise.length : 0);
  const redoCount = useHistory((state) => mode === "build" ? state.buildFuture.length : mode === "exercise" ? state.exerciseFuture.length : 0);
  const [editHint, setEditHint] = useState<{ x: number; y: number } | null>(null), editHintTimer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const [ringBodyId, setRingBodyId] = useState<string | null>(null), [agentForceId, setAgentForceId] = useState<string | null>(null), [reference, setReference] = useState<Analysis | null>(null), [feedbackFindingId, setFeedbackFindingId] = useState<string | null>(null), [errorLine, setErrorLine] = useState(""), [unsupportedCheck, setUnsupportedCheck] = useState(false);
  const [overlaySize, setOverlaySize] = useState({ width: 360, height: 104 });
  const studentForces = useSceneStore((state) => state.studentForces), selectedStudentForceId = useSceneStore((state) => state.selectedStudentForceId), findings = useSceneStore((state) => state.findings), feedbackStep = useSceneStore((state) => state.feedbackStep);
  const previousScene = useRef(scene), enteringTimer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const lastValidatedScene = useRef(scene), checkRequest = useRef(0);
  useEffect(() => { if(mode!=="exercise"){setRingBodyId(null);setAgentForceId(null);setFeedbackFindingId(null);useSceneStore.getState().setFeedbackStep(0);} },[mode]);
  useEffect(() => { if(ringBodyId&&!scene.bodies.some(({id})=>id===ringBodyId))setRingBodyId(null);if(agentForceId&&!studentForces.some(({id})=>id===agentForceId))setAgentForceId(null); },[ringBodyId,agentForceId,scene.bodies,studentForces]);
  const sceneEpoch = useSceneStore((state) => state.sceneEpoch), frameRef = useRef<{ epoch: number; box: { minX: number; minY: number; maxX: number; maxY: number } } | null>(null);
  const frame = useMemo(() => {
    const empty = !scene.surfaces.length && !scene.bodies.length && !scene.pulleys.length;
    const bounds = sceneBounds(scene), padded = empty ? { minX: 0, minY: 0, maxX: WORLD_W, maxY: WORLD_H } : { minX: bounds.minX - 120, minY: bounds.minY - 140, maxX: bounds.maxX + 120, maxY: bounds.maxY + 140 };
    const previous = frameRef.current, box = !previous || previous.epoch !== sceneEpoch ? padded : { minX: Math.min(previous.box.minX, padded.minX), minY: Math.min(previous.box.minY, padded.minY), maxX: Math.max(previous.box.maxX, padded.maxX), maxY: Math.max(previous.box.maxY, padded.maxY) };
    frameRef.current = { epoch: sceneEpoch, box };
    return box;
  }, [scene, sceneEpoch]);
  const transform = useMemo<StageTransform>(() => { const width = frame.maxX - frame.minX, height = frame.maxY - frame.minY, scale = Math.min(1.6, size.width / width || 1, size.height / height || 1), offsetX = (size.width - width * scale) / 2 - frame.minX * scale, offsetY = (size.height - height * scale) / 2 - frame.minY * scale; return { scale, offsetX, offsetY, worldToScreen: (x,y) => ({ x: offsetX + x * scale, y: offsetY + y * scale }), screenToWorld: (x,y) => ({ x: (x - offsetX) / scale, y: (y - offsetY) / scale }) }; }, [size, frame]);
  setPlayfieldBottom(size.height ? transform.screenToWorld(0, size.height).y - 16 / transform.scale : 680);
  const gravityAt = transform.screenToWorld(16, size.height - 52);
  const timing = playback.answer ? beats(playback.answer) : null;
  const barStart = timing?.barStart ?? 0, movementStart = timing?.motionStart ?? 0;
  const moving = playback.status === "playing" || playback.status === "done";
  const motionProgress = playback.reduced || !timing?.motion ? 0 : Math.max(0, Math.min(1, (playback.elapsed - movementStart) / timing.motion));
  const analysisScene = useMemo(() => {
    if (!playback.answer || !motionProgress) return scene;
    const arrowLimits = arrowBelowByBody(scene, playback.answer, transform.scale);
    const moves = playback.answer!.motion.map((motion) => ({ body: scene.bodies.find(({ id }) => id === motion.bodyId), motion })).filter((item): item is { body: Body; motion: NonNullable<typeof item.motion> } => !!item.body);
    const linked = moves.length > 1 && scene.ropes.length > 0 ? ropeDisplacements(scene, moves.map(({ body, motion }) => ({ body, directionDeg: motion.directionDeg })), playback.answer!.acceleration, motionProgress * 2, arrowLimits) : [];
    const bodies = scene.bodies.map((body) => {
      const motion = playback.answer!.motion.find(({ bodyId }) => bodyId === body.id);
      if (!motion) return body;
      const moveIndex = moves.findIndex(({ body: item }) => item.id === body.id);
      const shift = linked.length ? linked[moveIndex] : displacementAt(scene, body, motion.directionDeg, playback.answer!.acceleration, motionProgress, arrowLimits[body.id] ?? 0);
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
  }, [scene, playback.answer, motionProgress, transform.scale]);
  const analyzeLayout = useMemo(() => {
    const answer = playback.answer;
    const endScene = answer ? endSceneForAnswer(scene, answer, transform.scale) : scene;
    const labels = answer ? layoutAnalyzeLabels(endScene, answer, transform.scale) : [];
    const bounds = answer ? analyzeEndBounds(scene, answer, labels, transform.scale) : sceneBounds(endScene);
    const boundsScreen = {
      minX: transform.worldToScreen(bounds.minX, 0).x,
      minY: transform.worldToScreen(0, bounds.minY).y,
      maxX: transform.worldToScreen(bounds.maxX, 0).x,
      maxY: transform.worldToScreen(0, bounds.maxY).y,
    };
    const placement = overlayPlacement(boundsScreen, size, overlaySize);
    const topLeftWorld = transform.screenToWorld(placement.left, placement.top);
    const bottomRightWorld = transform.screenToWorld(placement.left + overlaySize.width, placement.top + overlaySize.height);
    return { ...placement, endScene, overlayWorld: [{ x: topLeftWorld.x, y: topLeftWorld.y, width: bottomRightWorld.x - topLeftWorld.x, height: bottomRightWorld.y - topLeftWorld.y }] };
  }, [scene, playback.answer, transform, size, overlaySize]);
  const onOverlayMeasured = useCallback((measured: { width: number; height: number }) => {
    setOverlaySize((current) => current.width === measured.width && current.height === measured.height ? current : measured);
  }, []);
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
  useEffect(() => { const onKey = (event: KeyboardEvent) => handleCanvasKey(event, (key) => { if ((event.metaKey || event.ctrlKey) && (key.toLowerCase() === "z" || key.toLowerCase() === "y")) { if (mode !== "analyze") { event.preventDefault(); if (event.shiftKey || key.toLowerCase() === "y") redo(mode); else undo(mode); } return; } const target = event.target as HTMLElement | null, canvasFocused = target === hostRef.current || !!target?.closest(".canvas-element-button"); if (key === "Escape") { const shouldRefocus = !!ringBodyId || !!feedbackFindingId || !!agentForceId; setRopePicks([]); setForceStart(null); setLiveIssue(null); setEditorFor(null); setRingBodyId(null); setAgentForceId(null); setFeedbackFindingId(null); useSceneStore.getState().setFeedbackStep(0); useSceneStore.getState().setTool(null); useSceneStore.getState().select(null); if (shouldRefocus) { if (ringBodyId) document.querySelector<HTMLButtonElement>(`.canvas-element-button[data-body-id="${ringBodyId}"]`)?.focus({ preventScroll: true }); else hostRef.current?.focus({ preventScroll: true }); } } else if (mode === "exercise" && canvasFocused && (key === "Delete" || key === "Backspace") && selectedStudentForceId) { event.preventDefault(); useSceneStore.getState().removeStudentForce(selectedStudentForceId); } else if (mode === "build" && canvasFocused && (key === "Delete" || key === "Backspace") && selectionId) { event.preventDefault(); useSceneStore.getState().remove(selectionId); } else if (mode === "build" && canvasFocused && selectionId && ["ArrowLeft", "ArrowRight", "ArrowUp", "ArrowDown"].includes(key)) { event.preventDefault(); nudgeSelection(scene, selectionId, key); } else if (mode === "build" && canvasFocused && key === "Enter" && selectionId) setEditorFor(selectionId); }); window.addEventListener("keydown", onKey); return () => window.removeEventListener("keydown", onKey); }, [selectionId, selectedStudentForceId, scene, mode, ringBodyId, feedbackFindingId, agentForceId]);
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
  const chips = scrubberSpecs(scene, selectionId);
  const runCheck = async () => {
    const store = useSceneStore.getState();
    if (store.checkState === "checking" || !store.studentForces.length) return;
    const requestId = ++checkRequest.current, submittedForces = structuredClone(store.studentForces), submittedKey = JSON.stringify(submittedForces), submittedRevision = store.studentForcesRevision, submittedScene = scene;
    store.setFindings([]); store.setCheckState("checking"); setErrorLine(""); setUnsupportedCheck(false); setFeedbackFindingId(null); setReference(null);
    try {
      const result = await check(submittedScene, submittedForces), current = useSceneStore.getState();
      if (requestId !== checkRequest.current || current.studentForcesRevision !== submittedRevision || JSON.stringify(current.studentForces) !== submittedKey) return;
      setReference(result.reference); setUnsupportedCheck(!result.supported); if (!result.supported) setErrorLine(result.reason ?? "This scene cannot be evaluated."); current.setFindings(result.findings); logEvent("check", { studentForces: submittedForces.length, findingKinds: [...new Set(result.findings.map(({ kind }) => kind))] });
    } catch (error) {
      const current = useSceneStore.getState();
      if (requestId !== checkRequest.current || current.studentForcesRevision !== submittedRevision || JSON.stringify(current.studentForces) !== submittedKey) return;
      setErrorLine(error instanceof ApiError ? error.detail : error instanceof Error ? error.message : "Request failed"); useSceneStore.getState().setCheckState("error");
    }
  };
  const onStageDown = (event: Konva.KonvaEventObject<MouseEvent>) => { const point = worldPointer(); if (mode === "build" && tool && tool !== "rope" && tool !== "applied") { place(point); return; } if (event.target !== event.target.getStage()) { if (mode === "analyze") { const at = stageRef.current?.getPointerPosition(); setEditHint(at ? { x: at.x, y: at.y } : { x: 24, y: 24 }); if (editHintTimer.current) clearTimeout(editHintTimer.current); editHintTimer.current = setTimeout(() => setEditHint(null), 2500); } return; } setLiveIssue(null); useSceneStore.getState().select(null); if(mode==="exercise")useSceneStore.getState().selectStudentForce(null); };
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
        {mode === "build" && scene.appliedForces.map((force) => {const body=scene.bodies.find((item)=>item.id===force.bodyId),pose=body?bodyPose(scene,body):{x:0,y:0};return <ScaleInGroup key={force.id} x={pose.x} y={pose.y} active={enteringId===force.id}><AppliedForceElement force={force} scene={scene} tokens={tokens} selected={selectionId===force.id} draggable={mode==="build"} onSelect={()=>useSceneStore.getState().select(force.id)} onMove={(angleDeg,magnitude)=>useSceneStore.getState().update(force.id,{angleDeg,magnitude})} /></ScaleInGroup>;})}
        {(mode === "analyze"&&moving?analysisScene:scene).ropes.map((rope) => {const drawScene=mode === "analyze"&&moving?analysisScene:scene,path=ropePath(drawScene,rope),xs=path.filter((_,i)=>i%2===0),ys=path.filter((_,i)=>i%2===1),x=(Math.min(...xs)+Math.max(...xs))/2,y=(Math.min(...ys)+Math.max(...ys))/2;return <ScaleInGroup key={`rope-top-${rope.id}`} x={x} y={y} active={false}><RopeElement rope={rope} scene={drawScene} tokens={tokens} selected={selectionId===rope.id} invalid={mode==="build"&&issue?.elementId===rope.id} onHover={(hovered)=>setHoverId(hovered?rope.id:null)} onSelect={()=>useSceneStore.getState().select(rope.id)} /></ScaleInGroup>;})}
    {mode === "analyze" && playback.answer?.supported && playback.elapsed > 0 && <AnalyzeLayer scene={analysisScene} origin={scene} answer={playback.answer} elapsed={playback.elapsed} scale={transform.scale} reduced={playback.reduced} tokens={tokens} overlay={analyzeLayout.overlayWorld} />}
        {scene.surfaces.map((surface) => { const end=surfaceEnd(surface), covered=scene.pulleys.some((pulley)=>Math.hypot(pulley.x-end.x,pulley.y-end.y)<pulleyRadius(scene,pulley)+8), active=selectionId===surface.id||hoverId===surface.id; return <Circle key={`${surface.id}-handle`} x={end.x} y={end.y} radius={12} fill={tokens.accent} opacity={active&&!covered?.8:0} listening={!covered} hitStrokeWidth={32} draggable={mode==="build"&&!tool&&!covered} onMouseEnter={()=>setHoverId(surface.id)} onMouseLeave={()=>setHoverId(null)} onClick={()=>useSceneStore.getState().select(surface.id)} onTap={()=>useSceneStore.getState().select(surface.id)} onDragMove={(event)=>{const p=event.target.position(), dx=p.x-surface.x,dy=surface.y-p.y; const angle=Math.min(75,Math.max(0,Math.round(Math.atan2(dy,dx)*180/Math.PI))); useSceneStore.getState().update(surface.id,{angleDeg:angle,length:Math.max(100,Math.hypot(dx,dy))});}} onDragEnd={()=>{}} />; })}
        {preview && tool === "block" && <Rect x={preview.x-28} y={preview.y-28} width={56} height={56} cornerRadius={4} stroke={tokens.accent} strokeWidth={2} dash={[5,4]} listening={false} />}
        {preview && tool === "surface" && <Line points={[preview.x,preview.y,preview.x+420,preview.y]} stroke={tokens.accent} strokeWidth={3} dash={[5,4]} listening={false} />}
        {preview && tool === "pulley" && <Circle x={preview.x} y={preview.y} radius={20} stroke={tokens.accent} strokeWidth={2} dash={[5,4]} listening={false} />}
        {preview && tool === "applied" && <Arrow points={[preview.x,preview.y,preview.x+60,preview.y]} stroke={tokens["force-applied"]} fill={tokens["force-applied"]} strokeWidth={2} dash={[5,4]} listening={false} />}
        {tool === "rope" && ropePicks.length > 0 && <Line points={[...(ropePicks.length===1 ? (()=>{ const body=scene.bodies.find(({id})=>id===ropePicks[0].id); const p=body?bodyPose(scene,body):{x:0,y:0};return [p.x,p.y];})() : (()=>{ const pulley=scene.pulleys.find(({id})=>id===ropePicks[1]?.id); return pulley?[pulley.x,pulley.y]:[];})()), ...(preview?[preview.x,preview.y]:[])]} stroke={tokens.accent} strokeWidth={2} dash={[5,4]} listening={false} />}
        {forceStart && preview && (()=>{const angle=-Math.atan2(preview.y-forceStart.y,preview.x-forceStart.x)*180/Math.PI,start=forceEdgePoint(forceStart,angle,forceStart.rotationDeg);return <Line points={[start.x,start.y,preview.x,preview.y]} stroke={tokens["force-applied"]} strokeWidth={3} pointerAtBeginning={false} pointerAtEnding listening={false} />;})()}
        {mode === "exercise" && <ExerciseCanvasLayer scene={scene} tokens={tokens} transform={transform} agentForceId={agentForceId} reference={reference} feedbackFindingId={feedbackFindingId} feedbackStep={feedbackStep} findings={findings} selectedStudentForceId={selectedStudentForceId} onSelectForce={(forceId) => { hostRef.current?.focus({ preventScroll: true }); useSceneStore.getState().selectStudentForce(forceId); setAgentForceId(forceId); }} onAngleChange={(forceId, angleDeg) => useSceneStore.getState().updateStudentForce(forceId, { angleDeg })} />}
        <Rect x={gravityAt.x} y={gravityAt.y} width={184 / transform.scale} height={44 / transform.scale} fill="transparent" onClick={() => useSceneStore.getState().select("__gravity")} onTap={() => useSceneStore.getState().select("__gravity")} />
        <Text x={gravityAt.x + 12 / transform.scale} y={gravityAt.y + 16 / transform.scale} text={`g ${scene.g.toFixed(1)} m/s²`} fontFamily="Geist Mono Variable" fontSize={13 / transform.scale} fill={tokens.muted} listening={false} />
      </>} >{children}</SceneDrawing></Group></Layer>
    </KonvaStage>}
    {selectionId === "__gravity" && mode === "build" && <Scrubber kind="g" value={scene.g} editable={mode === "build"} open={editorFor === "__gravity"} onCommit={() => setEditorFor(null)} style={{ left: 18, bottom: 52 }} />}
    {mode === "build" && chips.map((chip,index)=> <Scrubber key={chip.kind} kind={chip.kind} id={chip.id ?? undefined} value={chip.value} editable={mode === "build"} open={editorFor===selectionId&&index===0} onCommit={() => setEditorFor(null)} style={{ left: Math.min(Math.max(8,screenSelected.x+38),Math.max(8,size.width-128)), top: screenSelected.y-22+index*48 }} />)}
    {scene.pulleys.filter((item)=>item.id===selectionId||item.id===hoverId).map((pulley)=>{const point=transform.worldToScreen(pulley.x+pulleyRadius(scene,pulley)+5,pulley.y-pulleyRadius(scene,pulley));return <span key={`ideal-${pulley.id}`} title="Frictionless" aria-label="Frictionless" className="pointer-events-auto absolute z-20 rounded-[6px] border border-hairline bg-panel px-1.5 font-mono text-[12px] tabular-nums text-muted" style={{left:point.x,top:point.y}}>μ 0</span>;})}
    {scene.ropes.filter((item)=>item.id===selectionId||item.id===hoverId).map((rope)=>{const path=ropePath(scene,rope), index=Math.max(0,Math.floor(path.length/4)), point=transform.worldToScreen(path[index]??0,path[index+1]??0);return <span key={`ideal-${rope.id}`} title="Massless" aria-label="Massless" className="pointer-events-auto absolute z-20 rounded-[6px] border border-hairline bg-panel px-1.5 font-mono text-[12px] tabular-nums text-muted" style={{left:point.x,top:point.y}}>m 0 kg</span>;})}
    {mode === "exercise" && <ExerciseLayer scene={scene} transform={transform} size={size} ringBodyId={ringBodyId} setRingBodyId={setRingBodyId} agentForceId={agentForceId} setAgentForceId={setAgentForceId} feedbackFindingId={feedbackFindingId} setFeedbackFindingId={setFeedbackFindingId} errorLine={errorLine} unsupportedCheck={unsupportedCheck} runCheck={runCheck} />}
    {mode === "analyze" && playback.answer?.supported && playback.elapsed >= barStart && <NetPullBar drive={playback.answer.drive} friction={playback.answer.maxStaticFriction} regime={playback.answer.regime} progress={playback.reduced ? 1 : easeOutExpo((playback.elapsed - barStart) / (timing?.bar ?? 1))} hint={playback.answer.hint} hintVisible={playback.reduced || playback.elapsed >= barStart + (timing?.bar ?? 0)} style={{ left: analyzeLayout.left, top: analyzeLayout.top }} tokens={{ friction: tokens["force-friction"], applied: tokens["force-applied"], ink: tokens.ink }} onMeasured={onOverlayMeasured} />}
    {mode !== "analyze" && <div role="group" aria-label="History" className="absolute left-4 top-4 z-30 flex rounded-[8px] border border-hairline bg-panel shadow-sm"><button type="button" aria-label="Undo" title="Undo" disabled={!undoCount} onClick={() => undo(mode)} className="flex h-11 w-11 items-center justify-center rounded-[8px] text-ink transition-[color,background-color,transform] duration-120 hover:bg-paper active:-translate-y-px disabled:opacity-40 focus-visible:outline focus-visible:outline-2 focus-visible:outline-accent"><ArrowUUpLeft size={22} /></button><button type="button" aria-label="Redo" title="Redo" disabled={!redoCount} onClick={() => redo(mode)} className="flex h-11 w-11 items-center justify-center rounded-[8px] text-ink transition-[color,background-color,transform] duration-120 hover:bg-paper active:-translate-y-px disabled:opacity-40 focus-visible:outline focus-visible:outline-2 focus-visible:outline-accent"><ArrowUUpRight size={22} /></button></div>}
    {mode === "analyze" && editHint && <Feedback issue={{ code: "locked", message: "Switch to build to change the scene." }} style={{ left: Math.min(size.width - 300, editHint.x + 16), top: editHint.y - 18 }} />}
    {mode === "analyze" && (playback.status === "error" || playback.status === "unsupported") && <Feedback issue={{ code: playback.status, message: playback.status === "error" ? playback.error : playback.answer?.reason ?? "Unsupported" }} pointer="up" style={{ left: analyzeLayout.left, top: analyzeLayout.top }} />}
    <Feedback issue={mode === "build" ? visibleIssue : null} style={{ left: screenAnchor.x+24, top: screenAnchor.y-56 }} />
    {mode === "analyze" && <div className="absolute bottom-6 left-1/2 z-30 -translate-x-1/2"><AnalyzeAction playback={playback} /></div>}
    <div role="status" aria-live="polite" aria-label="Analysis result" className="sr-only">{mode === "analyze" && playback.answer?.supported && playback.status === "done" ? analyzeLiveText(playback.answer) : ""}</div>
    <div className="sr-only">{[...scene.bodies.map((item)=>({id:item.id,label:`Block ${item.label}`})),...scene.surfaces.map((item)=>({id:item.id,label:"Surface"})),...scene.pulleys.map((item)=>({id:item.id,label:"Pulley"})),...scene.ropes.map((item)=>({id:item.id,label:"Rope"})),...scene.appliedForces.map((item)=>({id:item.id,label:"Applied force"})),{id:"__gravity",label:"Gravity"}].map((item)=><button key={item.id} data-body-id={scene.bodies.some(({id})=>id===item.id)?item.id:undefined} className="canvas-element-button" aria-label={item.label} onFocus={()=>useSceneStore.getState().select(item.id)} onClick={()=>{ if (mode==="exercise" && scene.bodies.some((body)=>body.id===item.id)) setRingBodyId(item.id); else useSceneStore.getState().select(item.id); }} />)}{mode==="exercise"&&studentForces.map((force)=><button key={force.id} className="canvas-element-button" aria-label={forceNames[force.type]} onFocus={()=>useSceneStore.getState().selectStudentForce(force.id)} onClick={()=>useSceneStore.getState().selectStudentForce(force.id)}/>)}</div>
  </div>;
}
