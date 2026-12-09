import { useEffect, useLayoutEffect, useRef, useState } from "react";
import type { ReactNode } from "react";
import type { Scene } from "../scene/types";
import { Group, Layer, Stage as KonvaStage } from "react-konva";
import Konva from "konva";
import { useSceneStore } from "../scene/store";
import { useThemeTokens } from "../theme";
import { cancelGesture, redo, undo } from "../scene/history";
import { handleCanvasKey } from "./keyboard";
import { useCameraView, useStageCamera, zoomCameraView } from "./camera";
import { SceneDrawing } from "./SceneDrawing";
import { BuildLayer } from "./BuildLayer";
import { BuildFeedback, BuildScrubbers, CanvasElementButtons, SpringAnnouncer } from "./BuildOverlay";
import { useBuildState } from "./useBuildState";
import { HistoryControls } from "./HistoryControls";
import { ExerciseCanvasLayer, ExerciseLayer } from "../exercise/ExerciseLayer";
import { useExerciseState } from "../exercise/useExerciseState";
import { ExerciseSteps } from "../exercise/ExerciseSteps";
import { ACTION_BAND } from "../analyze/timeline";
import { AnalyzeLayer } from "../analyze/AnalyzeLayer";
import { AnalyzeControls, AnalyzeFeedback, AnalyzeNetPull } from "../analyze/AnalyzeOverlay";
import { useAnalyzeScene } from "../analyze/useAnalyzeScene";
import { FreeBodyHint, FreeBodyPanel } from "../analyze/FreeBodyPanel";
import { useFreeBody } from "../analyze/freeBody";
import { BODY_SIZE, bodyPose, isCar, isRound } from "../scene/geometry";
import { DescribeBox } from "../describe/DescribeBox";
import { DescribeNotes } from "../describe/DescribeNotes";
import { SketchLayer } from "../describe/SketchLayer";
import { useDescribe } from "../describe/describe";
import { useFingerDraws } from "../describe/sketchPage";
import { mediumOf } from "../scene/fluids";

export function Stage({ children }: { children?: ReactNode }) {
  const hostRef = useRef<HTMLDivElement>(null), stageRef = useRef<Konva.Stage>(null);
  const scene = useSceneStore((state) => state.scene), mode = useSceneStore((state) => state.mode);
  // Sketch makes the board the page: the scene steps back and only the ink and Sketch's bar take input.
  const sketching = useDescribe((state) => state.sketching) && mode === "build";
  const tokens = useThemeTokens();
  const [size, setSize] = useState({ width: 0, height: 0 });
  const transform = useStageCamera(scene, size, mode === "analyze" ? ACTION_BAND : 0);
  const analyze = useAnalyzeScene({ scene, mode, transform, size });
  const exercise = useExerciseState({ scene, mode, hostRef });
  const touches = useRef(new Map<number, { x: number; y: number; target: EventTarget | null }>());
  const pendingHint = useRef<{ x: number; y: number } | null>(null);
  const build = useBuildState({
    scene, mode, transform, hostRef, stageRef,
    // In Analyze a block with an answer opens its free-body view; anything else tapped says the scene is edited in Build.
    onBodyClick: mode === "exercise" ? exercise.openRingOnBody : mode === "analyze" ? (body) => { if (analyze.playback.answer?.supported) useFreeBody.getState().open(body.id); } : undefined,
    onElementDown: mode === "analyze" ? () => {
      if (touches.current.size > 1) return;
      const pointer = stageRef.current?.getPointerPosition();
      if (pointer && analyze.playback.answer?.supported && blockUnder(analyze.analysisScene, transform.screenToWorld(pointer.x, pointer.y))) return;
      pendingHint.current = pointer ?? { x: 24, y: 24 };
    } : undefined,
  });
  const inspect = (bodyId: string) => { if (analyze.playback.answer?.supported) useFreeBody.getState().open(bodyId); };
  const { playback } = analyze;

  // Keep canvas pixels in sync with pointer conversion and view-transition snapshots.
  useLayoutEffect(() => { stageRef.current?.draw(); }, [transform, tokens]);
  useEffect(() => { const node = hostRef.current; if (!node) return; const observer = new ResizeObserver(([entry]) => setSize({ width: entry.contentRect.width, height: entry.contentRect.height })); observer.observe(node); return () => observer.disconnect(); }, []);
  // Leaving Build closes Sketch (the drawing stays for the next time) and ends a fade still under way.
  useEffect(() => {
    if (mode !== "analyze") pendingHint.current = null;
    if (mode === "build") return;
    const { sketching, inkFading, setSketching } = useDescribe.getState();
    if (sketching) setSketching(false); else if (inkFading) useDescribe.setState({ inkFading: false });
  }, [mode]);
  useEffect(() => {
    const onKey = (event: KeyboardEvent) => !useDescribe.getState().sketching && handleCanvasKey(event, (key) => {
      if ((event.metaKey || event.ctrlKey) && (key.toLowerCase() === "z" || key.toLowerCase() === "y")) {
        if (mode !== "analyze") { event.preventDefault(); if (event.shiftKey || key.toLowerCase() === "y") redo(mode); else undo(mode); }
        return;
      }
      const target = event.target as HTMLElement | null, canvasFocused = target === hostRef.current || !!target?.closest(".canvas-element-button");
      if (key === "Escape") {
        useFreeBody.getState().close();
        build.escape();
        const restoreFocus = exercise.escape();
        useSceneStore.getState().setTool(null);
        useSceneStore.getState().select(null);
        restoreFocus();
      } else if (mode === "exercise") exercise.onKey(event, key, canvasFocused);
      else if (mode === "build") build.onKey(event, key, canvasFocused);
    });
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [mode, build, exercise]);

  // Moving the board: a drag on empty board or a non-draggable shape pans it even with a tool armed, two fingers pan and
  // pinch it without editing the scene, and a trackpad or wheel scrolls it (pinching or Ctrl zooms). In Sketch the pencil
  // and mouse draw, so only fingers move the board (one finger too unless Finger is on), and not while the pencil is down.
  // Gestures start only on the board itself (never HTML overlays), and only touch pointers join multi-touch pinch.
  type Gesture = { kind: "maybe" | "pan"; id: number; x: number; y: number } | { kind: "pinch"; x: number; y: number; distance: number } | { kind: "hold" };
  const pen = useRef<number | null>(null);
  const gesture = useRef<Gesture | null>(null);
  const actionsRef = useRef({ build, sketching });
  actionsRef.current = { build, sketching };
  useEffect(() => { if (!sketching) pen.current = null; }, [sketching]);

  const local = (event: { clientX: number; clientY: number }) => { const box = hostRef.current!.getBoundingClientRect(); return { x: event.clientX - box.left, y: event.clientY - box.top }; };
  const onBoard = (target: EventTarget | null) => target instanceof Node && (!!stageRef.current?.content.contains(target) || target instanceof HTMLCanvasElement && target.getAttribute("aria-label") === "Drawing area");
  const blocksPan = (node: Konva.Node | null) => { for (let cur: Konva.Node | null = node; cur; cur = cur.getParent()) if (cur.draggable() || cur.name() === "push-target") return true; return false; };
  const pinchOf = () => { const [a, b] = [...touches.current.values()]; return { x: (a.x + b.x) / 2, y: (a.y + b.y) / 2, distance: Math.hypot(a.x - b.x, a.y - b.y) }; };
  const cancelClicks = (stage: Konva.Stage | null) => { stage?._pointerStates.forEach((state) => { state.clickStartShape = undefined; }); };
  const pruneTouches = () => {
    let dropped = false;
    for (const [id, entry] of touches.current) {
      if (entry.target instanceof Node && !entry.target.isConnected) {
        touches.current.delete(id);
        dropped = true;
        if ((gesture.current?.kind === "maybe" || gesture.current?.kind === "pan") && gesture.current.id === id) gesture.current = null;
      }
    }
    if (dropped && (gesture.current?.kind === "pinch" || gesture.current?.kind === "hold")) {
      if (touches.current.size === 2) gesture.current = { kind: "pinch", ...pinchOf() };
      else if (touches.current.size === 1) { const [[id, pos]] = touches.current; gesture.current = { kind: "pan", id, x: pos.x, y: pos.y }; }
      else if (!touches.current.size) gesture.current = null;
    }
  };
  const cancelPinchEdits = (stage: Konva.Stage | null) => {
    const { build: currentBuild } = actionsRef.current;
    currentBuild.cancelPlace(); currentBuild.setForceStart(null); pendingHint.current = null; cancelClicks(stage);
    if (!stage) return;
    let dragged = false;
    // Remove both ready and active Konva drags without firing dragend so a pinch never commits a partial move.
    for (const [key, elem] of [...Konva.DD._dragElements]) {
      if (elem.node.getStage() !== stage) continue;
      Konva.DD._dragElements.delete(key);
      if (elem.dragStatus === "dragging") { dragged = true; elem.node.setAbsolutePosition({ x: elem.startPointerPos.x - elem.offset.x, y: elem.startPointerPos.y - elem.offset.y }); }
    }
    if (dragged) { cancelGesture(); currentBuild.setDraggedBodyId(null); stage.container().style.cursor = currentBuild.tool ? "crosshair" : "default"; stage.batchDraw(); }
  };
  const onPointerDown = (event: React.PointerEvent) => {
    pruneTouches();
    if (sketching && event.pointerType !== "touch") { if (event.pointerType === "pen") { pen.current = event.pointerId; touches.current.clear(); gesture.current = null; } return; }
    if (sketching && pen.current !== null) return;
    if (!onBoard(event.target)) return;
    const point = local(event), stage = stageRef.current;
    if (event.pointerType !== "touch") {
      if (event.button !== 0 || touches.current.size > 0) return;
      if (stage && !blocksPan(stage.getIntersection(point))) gesture.current = { kind: "maybe", id: event.pointerId, ...point };
      return;
    }
    touches.current.set(event.pointerId, { ...point, target: event.target });
    if (touches.current.size === 1) {
      const canPan = sketching ? !useFingerDraws.getState().on : !!stage && !blocksPan(stage.getIntersection(point));
      gesture.current = canPan ? { kind: "maybe", id: event.pointerId, ...point } : null;
    } else if (touches.current.size === 2) {
      cancelPinchEdits(stage);
      gesture.current = { kind: "pinch", ...pinchOf() };
    } else {
      gesture.current = { kind: "hold" };
    }
  };
  const onStageUp = () => {
    if (pendingHint.current) { analyze.showEditHint(pendingHint.current); pendingHint.current = null; }
    build.onStageUp();
  };
  useEffect(() => {
    const node = hostRef.current;
    if (!node) return;
    const onMove = (event: PointerEvent) => {
      pruneTouches();
      const tracked = event.pointerType === "touch" && touches.current.has(event.pointerId), now = gesture.current;
      const isSingle = !!now && (now.kind === "maybe" || now.kind === "pan") && now.id === event.pointerId;
      if (!tracked && !isSingle) return;
      if (!tracked && event.pointerType === "mouse" && event.buttons === 0) { gesture.current = null; return; }
      const point = local(event);
      // Update each touch's position before any early return so later 1->2 or 3->2 re-anchors never jump to stale points.
      if (tracked) touches.current.set(event.pointerId, { ...point, target: touches.current.get(event.pointerId)!.target });
      if (!now || now.kind === "hold") return;
      const view = useCameraView.getState();
      if (now.kind === "pinch") {
        if (!tracked || touches.current.size !== 2) return;
        const next = pinchOf();
        useCameraView.setState({ x: view.x + next.x - now.x, y: view.y + next.y - now.y });
        if (now.distance > 0 && next.distance > 0) zoomCameraView(next.distance / now.distance, next.x, next.y);
        gesture.current = { kind: "pinch", ...next };
      } else if (isSingle) {
        if (now.kind === "maybe" && Math.hypot(point.x - now.x, point.y - now.y) < 6) return;
        if (now.kind === "maybe") {
          try { node.setPointerCapture(event.pointerId); } catch { /* synthetic event */ }
          actionsRef.current.build.cancelPlace(); pendingHint.current = null; cancelClicks(stageRef.current);
        }
        useCameraView.setState({ x: view.x + point.x - now.x, y: view.y + point.y - now.y });
        gesture.current = { kind: "pan", id: event.pointerId, ...point };
      }
    };
    const onEnd = (event: PointerEvent) => {
      if (pen.current === event.pointerId) pen.current = null;
      if (event.type === "pointercancel") pendingHint.current = null;
      if (event.pointerType !== "touch") {
        if ((gesture.current?.kind === "maybe" || gesture.current?.kind === "pan") && gesture.current.id === event.pointerId) gesture.current = null;
        return;
      }
      pruneTouches();
      if (!touches.current.delete(event.pointerId)) return;
      if (!touches.current.size) gesture.current = null;
      else if (touches.current.size === 1) { const [[id, pos]] = touches.current; gesture.current = { kind: "pan", id, x: pos.x, y: pos.y }; }
      else if (touches.current.size === 2) gesture.current = { kind: "pinch", ...pinchOf() };
      else gesture.current = { kind: "hold" };
    };
    // Stop Konva from seeing multi-touch touchstart so a second finger landing on a block never arms a drag or tap.
    const onTouchStartCapture = (event: TouchEvent) => {
      const stage = stageRef.current;
      if (!stage || !(event.target instanceof Node) || !stage.content.contains(event.target)) return;
      const boardTouches = Array.from(event.touches).filter((touch) => touch.target instanceof Node && stage.content.contains(touch.target)).length;
      if (boardTouches < 2 && touches.current.size < 2) return;
      event.stopPropagation();
      if (event.cancelable) event.preventDefault();
    };
    const onWheel = (event: WheelEvent) => {
      if (!onBoard(event.target)) return;
      event.preventDefault();
      const box = node.getBoundingClientRect();
      if (event.ctrlKey) zoomCameraView(Math.exp(-event.deltaY * 0.01), event.clientX - box.left, event.clientY - box.top);
      else { const view = useCameraView.getState(); useCameraView.setState({ x: view.x - event.deltaX, y: view.y - event.deltaY }); }
    };
    // Safari's own pinch would zoom the whole page.
    const stop = (event: Event) => event.preventDefault();
    window.addEventListener("pointermove", onMove, true);
    window.addEventListener("pointerup", onEnd, true);
    window.addEventListener("pointercancel", onEnd, true);
    node.addEventListener("touchstart", onTouchStartCapture, { capture: true, passive: false });
    node.addEventListener("wheel", onWheel, { passive: false });
    node.addEventListener("gesturestart", stop);
    return () => {
      window.removeEventListener("pointermove", onMove, true);
      window.removeEventListener("pointerup", onEnd, true);
      window.removeEventListener("pointercancel", onEnd, true);
      node.removeEventListener("touchstart", onTouchStartCapture, true);
      node.removeEventListener("wheel", onWheel);
      node.removeEventListener("gesturestart", stop);
    };
  }, []);

  return <div ref={hostRef} tabIndex={0} role="region" aria-label="Canvas" className="absolute inset-0 overflow-hidden" onDragOver={build.onDragOver} onDragLeave={build.clearPreview} onDrop={build.onDrop} onPointerDown={onPointerDown} >
    {/* The fluid the scene is in washes the board under the drawing. */}
    <div aria-hidden="true" className="fluid-tint" data-medium={mediumOf(scene)} />
    {size.width > 0 && <KonvaStage ref={stageRef} width={size.width} height={size.height} onMouseDown={build.onStageDown} onMouseUp={onStageUp} onTouchStart={build.onStageDown as never} onTouchEnd={onStageUp} onMouseMove={build.onMove} onMouseLeave={build.clearPreview} style={{ position: "absolute", inset: 0, cursor: build.tool ? "crosshair" : "default", opacity: sketching ? 0.25 : 1, transition: "opacity var(--dur-ui) var(--ease-out-expo)" }}>
      <Layer><Group x={transform.offsetX} y={transform.offsetY} scaleX={transform.scale} scaleY={transform.scale}><SceneDrawing scene={scene} tokens={tokens} selectionId={build.selectionId} onSelect={(elementId) => useSceneStore.getState().select(elementId)} renderElements={() => <BuildLayer
        build={build} scene={scene} motionScene={mode === "analyze" && analyze.moving ? analyze.analysisScene : scene} mode={mode} tokens={tokens} transform={transform} size={size}
        // The spring's x readout: an open force ring hides it, and in Analyze it shows until the Analyze layer mounts and
        // places its own (the same condition as `analyzeLayer` below), so no frame shows two values or none.
        springReadout={mode === "build" || mode === "exercise" && !exercise.ringBodyId || mode === "analyze" && !(playback.answer?.supported && playback.elapsed > 0)}
        analyzePush={playback.answer?.supported && playback.elapsed > 0 ? false : playback.status === "unsupported" ? "pulse" : "show"}
        analyzeLayer={mode === "analyze" && playback.answer?.supported && playback.elapsed > 0 && <AnalyzeLayer scene={analyze.analysisScene} origin={scene} answer={playback.answer} elapsed={playback.elapsed} time={analyze.t} travel={analyze.travel} scale={transform.scale} reduced={playback.reduced} tokens={tokens} overlay={analyze.analyzeLayout.overlayWorld} />}
        exerciseLayer={mode === "exercise" && <ExerciseCanvasLayer scene={scene} tokens={tokens} transform={transform} agentForceId={exercise.agentForceId} reference={exercise.reference} feedbackFindingId={exercise.feedbackFindingId} feedbackStep={exercise.feedbackStep} findings={exercise.findings} selectedStudentForceId={exercise.selectedStudentForceId} onSelectForce={exercise.selectForce} onAngleChange={(forceId, angleDeg) => useSceneStore.getState().updateStudentForce(forceId, { angleDeg })} onBodyClick={exercise.openRingOnBody} />}
      />} >{children}</SceneDrawing></Group></Layer>
    </KonvaStage>}
    <div key={mode} className="mode-overlays pointer-events-none absolute inset-0">
    {!sketching && <BuildScrubbers build={build} scene={scene} mode={mode} transform={transform} size={size} />}
    {mode === "exercise" && <ExerciseLayer scene={scene} reference={exercise.reference} transform={transform} size={size} ringBodyId={exercise.ringBodyId} setRingBodyId={exercise.setRingBodyId} agentForceId={exercise.agentForceId} setAgentForceId={exercise.setAgentForceId} feedbackFindingId={exercise.feedbackFindingId} setFeedbackFindingId={exercise.setFeedbackFindingId} errorLine={exercise.errorLine} unsupportedCheck={exercise.unsupportedCheck} advice={exercise.advice} aiJudged={exercise.judge === "ai"} runCheck={exercise.runCheck} />}
    <AnalyzeNetPull analyze={analyze} mode={mode} tokens={tokens} />
    {mode !== "analyze" && !sketching && <HistoryControls mode={mode} />}
    {mode === "exercise" && <ExerciseSteps />}
    <AnalyzeFeedback analyze={analyze} mode={mode} size={size} />
    <BuildFeedback build={build} mode={mode} size={size} />
    <AnalyzeControls analyze={analyze} mode={mode} />
    {mode === "analyze" && <FreeBodyPanel scene={scene} answer={playback.answer} t={analyze.t} />}
    <FreeBodyHint show={mode === "analyze" && !!playback.answer?.supported && (playback.status === "done" || playback.status === "paused")} noun={scene.bodies.some((body) => isRound(body) || isCar(body)) ? "body" : "block"} />
    {!sketching && <CanvasElementButtons scene={scene} mode={mode} studentForces={exercise.studentForces} openRing={exercise.setRingBodyId} build={build} onInspect={inspect} />}
    {mode === "build" && <SpringAnnouncer scene={scene} />}
    {mode === "build" && !sketching && <DescribeNotes scene={scene} />}
    {mode === "build" && <DescribeBox />}
    {mode === "build" && <SketchLayer transform={transform} size={size} />}
    </div>
  </div>;
}

/** Whether a world point falls on a block (its square plus a little slack), as the scene is drawn now. */
function blockUnder(scene: Scene, point: { x: number; y: number }) {
  return scene.bodies.some((body) => {
    const pose = bodyPose(scene, body), angle = -pose.rotationDeg * Math.PI / 180, dx = point.x - pose.x, dy = point.y - pose.y;
    const x = dx * Math.cos(angle) - dy * Math.sin(angle), y = dx * Math.sin(angle) + dy * Math.cos(angle);
    return Math.abs(x) <= BODY_SIZE / 2 + 6 && Math.abs(y) <= BODY_SIZE / 2 + 6;
  });
}
