import { useCallback, useEffect, useRef, useState } from "react";
import type { DragEvent, RefObject } from "react";
import Konva from "konva";
import { useSceneStore } from "../scene/store";
import type { Mode } from "../scene/store";
import type { AppliedForce, Body, Pulley, Scene } from "../scene/types";
import { bodyPose, pulleyRadius, sceneBounds } from "../scene/geometry";
import { validate } from "../scene/validate";
import { scrubberSpecs } from "./Scrubber";
import { nudgeSelection } from "./keyboard";
import { createPlacement } from "./placement";
import { buildRope, nextRopePicks, repositionHangingBodies, type RopePick } from "./ropeBuilder";
import type { StageTransform } from "./camera";

type Issue = { code: string; message: string; elementId?: string };

function id(prefix: string) { return `${prefix}-${crypto.randomUUID().slice(0, 8)}`; }
function SceneIds(scene: Scene) { return [...scene.surfaces, ...scene.bodies, ...scene.pulleys, ...scene.ropes, ...scene.appliedForces].map(({ id: elementId }) => elementId); }
function poseCenter(scene: Scene, elementId: string | null) {
  const body = scene.bodies.find((item) => item.id === elementId); if (body) return bodyPose(scene, body);
  const surface = scene.surfaces.find((item) => item.id === elementId); if (surface) return { x: surface.x + 80, y: surface.y - 40 };
  const pulley = scene.pulleys.find((item) => item.id === elementId); if (pulley) return pulley;
  const force = scene.appliedForces.find((item) => item.id === elementId); if (force) { const body = scene.bodies.find((item) => item.id === force.bodyId); if (body) return bodyPose(scene, body); }
  const rope = scene.ropes.find((item) => item.id === elementId); if (rope) { const pulley = scene.pulleys.find((item) => item.id === rope.pulleyId); if (pulley) return { x: pulley.x + pulleyRadius(scene, pulley), y: pulley.y }; }
  const bounds = sceneBounds(scene);
  return { x: (bounds.minX + bounds.maxX) / 2, y: bounds.minY };
}

/**
 * Build-mode state and actions shared by BuildLayer (Konva) and BuildOverlay (DOM).
 * `onBodyClick` replaces the build click on a body (exercise opens the force ring);
 * `onElementDown` runs when an element, not the empty stage, is pressed (analyze shows its edit hint).
 */
export function useBuildState({ scene, mode, transform, hostRef, stageRef, onBodyClick, onElementDown }: {
  scene: Scene; mode: Mode; transform: StageTransform; hostRef: RefObject<HTMLDivElement | null>; stageRef: RefObject<Konva.Stage | null>;
  onBodyClick?: (body: Body) => void; onElementDown?: () => void;
}) {
  const tool = useSceneStore((state) => state.tool), selectionId = useSceneStore((state) => state.selectionId);
  const [preview, setPreview] = useState<{ x: number; y: number } | null>(null);
  const [ropePicks, setRopePicks] = useState<RopePick[]>([]);
  const [forceStart, setForceStart] = useState<{ bodyId: string; x: number; y: number; rotationDeg: number } | null>(null);
  const [liveIssue, setLiveIssue] = useState<Issue | null>(null);
  const [hoverId, setHoverId] = useState<string | null>(null);
  const [editorFor, setEditorFor] = useState<string | null>(null);
  const [enteringId, setEnteringId] = useState<string | null>(null);
  const previousScene = useRef(scene), enteringTimer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const lastValidatedScene = useRef(scene);

  useEffect(() => {
    const before = new Set(SceneIds(previousScene.current)), added = SceneIds(scene).find((elementId) => !before.has(elementId));
    previousScene.current = scene;
    if (!added) return;
    if (enteringTimer.current) clearTimeout(enteringTimer.current);
    setEnteringId(added);
    enteringTimer.current = setTimeout(() => setEnteringId(null), 180);
    return () => { if (enteringTimer.current) clearTimeout(enteringTimer.current); };
  }, [scene]);

  const worldPointer = useCallback(() => { const pos = stageRef.current?.getPointerPosition(); return pos ? transform.screenToWorld(pos.x, pos.y) : { x: 0, y: 0 }; }, [transform, stageRef]);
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
    if (onBodyClick) { onBodyClick(body); return; }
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
    if (!result) { if (activeTool === "block") setLiveIssue(validate({ ...scene, bodies: [...scene.bodies, {} as Body] })[0]); return; }
    store.add(result.kind, result.element);
  };

  const issues = validate(scene), issue = liveIssue ?? issues[0] ?? null;
  const anchor = issue ? (issue.elementId ? poseCenter(scene, issue.elementId) : { x: 550, y: 56 }) : poseCenter(scene, selectionId);
  const selectedPose = poseCenter(scene, selectionId);
  const screenAnchor = transform.worldToScreen(anchor.x, anchor.y), screenSelected = transform.worldToScreen(selectedPose.x, selectedPose.y);
  const chips = scrubberSpecs(scene, selectionId);

  const onStageDown = (event: Konva.KonvaEventObject<MouseEvent>) => {
    const point = worldPointer();
    if (mode === "build" && tool && tool !== "rope" && tool !== "applied") { place(point); return; }
    if (event.target !== event.target.getStage()) { onElementDown?.(); return; }
    setLiveIssue(null);
    useSceneStore.getState().select(null);
    if (mode === "exercise") useSceneStore.getState().selectStudentForce(null);
  };
  const onStageUp = () => {
    if (!forceStart) return;
    const point = worldPointer(), dx = point.x - forceStart.x, dy = point.y - forceStart.y, dragged = Math.hypot(dx, dy) >= 5;
    const force: AppliedForce = { id: id("f"), bodyId: forceStart.bodyId, magnitude: dragged ? Math.min(1000, Math.max(1, Math.hypot(dx, dy) / 6)) : 10, angleDeg: dragged ? -Math.atan2(dy, dx) * 180 / Math.PI : 0 };
    useSceneStore.getState().add("appliedForce", force);
    setForceStart(null);
  };
  const onMove = () => { const point = worldPointer(); if (tool) setPreview(point); };
  const clearPreview = () => setPreview(null);

  // Tools dragged in from the glyph rail.
  const onDragOver = (event: DragEvent<HTMLDivElement>) => {
    if (mode !== "build") return;
    event.preventDefault();
    const rect = hostRef.current!.getBoundingClientRect();
    setPreview(transform.screenToWorld(event.clientX - rect.left, event.clientY - rect.top));
  };
  const onDrop = (event: DragEvent<HTMLDivElement>) => {
    if (mode !== "build") return;
    event.preventDefault();
    const kind = event.dataTransfer.getData("application/anysics-tool");
    if (kind) {
      useSceneStore.getState().setTool(kind as "block" | "surface" | "pulley" | "rope" | "applied");
      const rect = hostRef.current!.getBoundingClientRect();
      place(transform.screenToWorld(event.clientX - rect.left, event.clientY - rect.top));
      setPreview(null);
    }
    useSceneStore.getState().setTool(null);
  };

  /** Escape: drop every half-finished build gesture. */
  const escape = () => { setRopePicks([]); setForceStart(null); setLiveIssue(null); setEditorFor(null); };
  const onKey = (event: KeyboardEvent, key: string, canvasFocused: boolean) => {
    if (canvasFocused && (key === "Delete" || key === "Backspace") && selectionId) { event.preventDefault(); useSceneStore.getState().remove(selectionId); }
    else if (canvasFocused && selectionId && ["ArrowLeft", "ArrowRight", "ArrowUp", "ArrowDown"].includes(key)) { event.preventDefault(); nudgeSelection(scene, selectionId, key); }
    else if (canvasFocused && key === "Enter" && selectionId) setEditorFor(selectionId);
  };

  useEffect(() => {
    if (scene !== lastValidatedScene.current) {
      lastValidatedScene.current = scene;
      if (liveIssue && !validate(scene).some((item) => item.code === liveIssue.code && item.elementId === liveIssue.elementId)) setLiveIssue(null);
    }
  }, [scene, liveIssue]);

  return {
    tool, selectionId, preview, ropePicks, forceStart, setForceStart, hoverId, setHoverId, editorFor, setEditorFor, enteringId,
    issue, screenAnchor, screenSelected, chips, clickBody, clickPulley, onStageDown, onStageUp, onMove, clearPreview, onDragOver, onDrop, escape, onKey,
  };
}

export type BuildState = ReturnType<typeof useBuildState>;
