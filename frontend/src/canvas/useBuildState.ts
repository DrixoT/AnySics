import { useCallback, useEffect, useRef, useState } from "react";
import type { RefObject } from "react";
import Konva from "konva";
import { useSceneStore } from "../scene/store";
import type { Mode } from "../scene/store";
import type { AppliedForce, Body, Pulley, Scene } from "../scene/types";
import { beginGesture, cancelGesture, endGesture } from "../scene/history";
import { bodyPose, elementBounds, inAir, nearestSurface, pulleyRadius, sceneBounds, snapTarget, postClamp, springGeometry, stackTarget, tetherGeometry, touchSnap } from "../scene/geometry";
import { issue as makeIssue, validate } from "../scene/validate";
import { scrubberSpecs } from "./Scrubber";
import { nudgeSelection } from "./keyboard";
import { airAngle, canPush, canSpring, createPlacement, createSpring, toolIssue } from "./placement";
import { buildRope, nextRopePicks, repositionHangingBodies, type RopePick } from "./ropeBuilder";
import { createTether, tetherIssue } from "./tether";
import type { StageTransform } from "./camera";
import { newId } from "../scene/id";

type Issue = { code: string; message: string; elementId?: string };

const id = newId;
function SceneIds(scene: Scene) { return [...scene.surfaces, ...scene.bodies, ...scene.pulleys, ...scene.ropes, ...scene.appliedForces, ...scene.springs, ...scene.tethers, ...scene.pieces ?? []].map(({ id: elementId }) => elementId); }
function poseCenter(scene: Scene, elementId: string | null) {
  const body = scene.bodies.find((item) => item.id === elementId); if (body) return bodyPose(scene, body);
  // A row of dominoes or a wall of bricks: the middle of its top, where its line points.
  const pieces = scene.pieces?.find((item) => item.id === elementId), box = pieces && elementBounds(scene, pieces.id); if (box) return { x: (box.minX + box.maxX) / 2, y: box.minY };
  const surface = scene.surfaces.find((item) => item.id === elementId); if (surface) return { x: surface.x + 80, y: surface.y - 40 };
  const pulley = scene.pulleys.find((item) => item.id === elementId); if (pulley) return pulley;
  const force = scene.appliedForces.find((item) => item.id === elementId); if (force) { const body = scene.bodies.find((item) => item.id === force.bodyId); if (body) return bodyPose(scene, body); }
  const rope = scene.ropes.find((item) => item.id === elementId); if (rope) { const pulley = scene.pulleys.find((item) => item.id === rope.pulleyId); if (pulley) return { x: pulley.x + pulleyRadius(scene, pulley), y: pulley.y }; }
  const spring = scene.springs.find((item) => item.id === elementId), layout = spring && springGeometry(scene, spring); if (layout) return { x: (layout.post.x + layout.face.x) / 2, y: (layout.post.y + layout.face.y) / 2 };
  const tether = scene.tethers.find((item) => item.id === elementId), tied = tether && tetherGeometry(scene, tether); if (tied) return { x: (tied.post.x + tied.face.x) / 2, y: (tied.post.y + tied.face.y) / 2 };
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
  const [pointerPreview, setPreview] = useState<{ x: number; y: number } | null>(null);
  const railDrag = useSceneStore((state) => state.railDrag);
  const [draggedBodyId, setDraggedBodyId] = useState<string | null>(null);
  const [ropePicks, setRopePicks] = useState<RopePick[]>([]);
  const [forceStart, setForceStart] = useState<{ bodyId: string; x: number; y: number; rotationDeg: number } | null>(null);
  const [liveIssue, setLiveIssue] = useState<Issue | null>(null);
  const [hoverId, setHoverId] = useState<string | null>(null);
  const [editorFor, setEditorFor] = useState<string | null>(null);
  const [enteringId, setEnteringId] = useState<string | null>(null);
  const previousScene = useRef(scene), enteringTimer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const lastValidatedScene = useRef(scene);
  const pendingPlace = useRef<{ x: number; y: number } | null>(null);

  useEffect(() => {
    const before = new Set(SceneIds(previousScene.current)), added = SceneIds(scene).find((elementId) => !before.has(elementId));
    previousScene.current = scene;
    if (!added) return;
    if (enteringTimer.current) clearTimeout(enteringTimer.current);
    setEnteringId(added);
    enteringTimer.current = setTimeout(() => setEnteringId(null), 180);
  }, [scene]);
  useEffect(() => () => { if (enteringTimer.current) clearTimeout(enteringTimer.current); endGesture(); }, []);

  const worldPointer = useCallback(() => { const pos = stageRef.current?.getPointerPosition(); return pos ? transform.screenToWorld(pos.x, pos.y) : { x: 0, y: 0 }; }, [transform, stageRef]);
  const acceptRopePick = (picked: RopePick) => {
    const result = nextRopePicks(ropePicks, picked);
    setRopePicks(result.picks);
    if (result.issue) { setLiveIssue(result.issue); return; }
    if (result.tie) {
      // The same block twice: a rope from it to a post at its surface's end, or to a hook above it.
      const store = useSceneStore.getState(), body = store.scene.bodies.find(({ id }) => id === result.tie), tether = body && createTether(store.scene, body);
      if (!tether) { setLiveIssue(body ? tetherIssue(store.scene, body) : makeIssue("tether_unknown_ref")); return; }
      store.add("tether", tether); setLiveIssue(null); return;
    }
    if (result.rope) {
      const checked = buildRope(scene, result.rope);
      if (checked.issue) { setLiveIssue(checked.issue); return; }
      beginGesture();
      useSceneStore.getState().add("rope", result.rope);
      for (const body of repositionHangingBodies(scene, result.rope)) useSceneStore.getState().update(body.id, { x: body.x, y: body.y });
      endGesture();
      setLiveIssue(null);
    }
  };
  const clickBody = (body: Body) => {
    if (onBodyClick) { onBodyClick(body); return; }
    if (tool === "rope") { acceptRopePick({ kind: "body", id: body.id }); return; }
    if (tool === "spring") {
      const store = useSceneStore.getState(), spring = canSpring(store.scene, body) && createSpring(store.scene, body);
      if (!spring) { setLiveIssue(toolIssue(store.scene, "spring") ?? makeIssue("spring_unknown_ref")); return; }
      store.add("spring", spring); setLiveIssue(null); return;
    }
    if (tool === "applied") return;
    useSceneStore.getState().select(body.id);
  };
  /**
   * A block's hidden button with a pick tool armed: what a pointer click does (a spring or a rope pick), and for the
   * push the same 10 N at 0° a tap without a drag gives; a block it cannot take says why on the status line.
   */
  const pickBody = (body: Body) => {
    if (tool !== "applied") { clickBody(body); return; }
    const store = useSceneStore.getState();
    if (!canPush(store.scene, body)) { setLiveIssue(toolIssue(store.scene, "applied") ?? makeIssue("unknown_surface")); return; }
    store.add("appliedForce", { id: id("f"), bodyId: body.id, magnitude: 10, angleDeg: inAir(body) ? 90 : 0 }); setLiveIssue(null);
  };
  const clickPulley = (pulley: Pulley) => {
    if (tool === "rope") { acceptRopePick({ kind: "pulley", id: pulley.id }); return; }
    if (tool) return;
    useSceneStore.getState().select(pulley.id);
  };
  const place = (point: { x: number; y: number }) => {
    const store = useSceneStore.getState(), activeTool = store.tool;
    if (!activeTool) { store.select(null); return; }
    const result = createPlacement(store.scene, activeTool, point);
    if (!result) {
      // toolIssue's line already says why, except for dominoes or bricks dropped away from a surface that holds them.
      if (activeTool === "dominoes" || activeTool === "bricks") setLiveIssue(toolIssue(store.scene, activeTool) ?? makeIssue("pieces_unknown_ref"));
      return;
    }
    // A pendulum is its ball and its rope, placed together as one undo step; its rope is then selected.
    if (result.kind === "pendulum") store.addAll([{ kind: "body", element: result.body }, { kind: "tether", element: result.tether }]);
    else store.add(result.kind, result.element);
  };

  const clientPoint = (x: number, y: number) => {
    const rect = hostRef.current?.getBoundingClientRect();
    return rect && x >= rect.left && x <= rect.right && y >= rect.top && y <= rect.bottom ? transform.screenToWorld(x - rect.left, y - rect.top) : null;
  };
  const preview = railDrag ? clientPoint(railDrag.x, railDrag.y) : pointerPreview;
  // The active tool's "why not" line wins over scene issues: it explains the dimmed targets or the Signal ghost.
  const blocked = mode === "build" && tool ? toolIssue(scene, tool, ropePicks) : null;
  const issues = validate(scene), issue = liveIssue ?? blocked ?? issues[0] ?? null;
  const anchor = issue ? (issue.elementId ? poseCenter(scene, issue.elementId) : preview ?? { x: 550, y: 56 }) : poseCenter(scene, selectionId);
  const selectedPose = poseCenter(scene, selectionId);
  const screenAnchor = transform.worldToScreen(anchor.x, anchor.y), screenSelected = transform.worldToScreen(selectedPose.x, selectedPose.y);
  const chips = scrubberSpecs(scene, selectionId);

  const cancelPlace = () => { pendingPlace.current = null; };
  const onStageDown = (event: Konva.KonvaEventObject<MouseEvent>) => {
    if ("touches" in event.evt && (event.evt as unknown as TouchEvent).touches.length > 1) { pendingPlace.current = null; return; }
    const point = worldPointer();
    if (mode === "build" && tool && tool !== "rope" && tool !== "spring" && tool !== "applied") { pendingPlace.current = point; return; }
    pendingPlace.current = null;
    if (event.target !== event.target.getStage()) { onElementDown?.(); return; }
    setLiveIssue(null);
    useSceneStore.getState().select(null);
    if (mode === "exercise") useSceneStore.getState().selectStudentForce(null);
  };
  const onStageUp = () => {
    if (pendingPlace.current) { const point = pendingPlace.current; pendingPlace.current = null; place(point); return; }
    if (!forceStart) return;
    const point = worldPointer(), dx = point.x - forceStart.x, dy = point.y - forceStart.y, dragged = Math.hypot(dx, dy) >= 5;
    const pushed = useSceneStore.getState().scene.bodies.find((item) => item.id === forceStart.bodyId), aimed = dragged ? -Math.atan2(dy, dx) * 180 / Math.PI : 0;
    const force: AppliedForce = { id: id("f"), bodyId: forceStart.bodyId, magnitude: dragged ? Math.min(1000, Math.max(1, Math.hypot(dx, dy) / 6)) : 10, angleDeg: pushed && inAir(pushed) ? airAngle(dragged ? aimed : 90) : aimed };
    useSceneStore.getState().add("appliedForce", force);
    setForceStart(null);
  };
  const onMove = () => { const point = worldPointer(); if (tool) setPreview(point); };
  const clearPreview = () => setPreview(null);

  // Kept for Stage's existing props; pointer events handle placement.
  const onDragOver = () => {};
  const onDrop = () => {};
  const stopDragging = () => { stageRef.current?.find((node: Konva.Node) => node.isDragging()).forEach((node) => node.stopDrag()); };
  const escape = () => {
    cancelPlace(); cancelGesture(); stopDragging();
    useSceneStore.getState().setRailDrag(null);
    setDraggedBodyId(null); setPreview(null); setRopePicks([]); setForceStart(null); setLiveIssue(null); setEditorFor(null);
  };
  useEffect(() => {
    const up = (event: PointerEvent) => {
      const store = useSceneStore.getState(), drag = store.railDrag;
      if (!drag || drag.pointerId !== event.pointerId) return;
      const point = clientPoint(event.clientX, event.clientY);
      // An invalid drop places nothing; the line already said why while dragging.
      if (point && store.mode === "build" && !toolIssue(store.scene, drag.tool)) place(point);
      store.setRailDrag(null); store.setTool(null); setPreview(null); endGesture();
    };
    const cancel = () => { cancelPlace(); endGesture(); stopDragging(); useSceneStore.getState().setRailDrag(null); useSceneStore.getState().setTool(null); setDraggedBodyId(null); setForceStart(null); setPreview(null); };
    window.addEventListener("pointerup", up);
    window.addEventListener("pointercancel", cancel);
    return () => { window.removeEventListener("pointerup", up); window.removeEventListener("pointercancel", cancel); };
  }, [transform, mode]);
  useEffect(() => {
    cancelPlace();
    if (mode !== "build") { endGesture(); stopDragging(); setDraggedBodyId(null); setForceStart(null); setPreview(null); }
    setRopePicks([]);
  }, [mode, tool]);
  const moveBody = (body: Body, x: number, y: number) => {
    const store = useSceneStore.getState();
    const surface = store.scene.surfaces.find((surface) => surface.id === body.surfaceId);
    const snap = surface && nearestSurface({ ...store.scene, surfaces: [surface] }, { x, y });
    // A block lifted off the block under it travels free until it is dropped.
    store.update(body.id, snap ? { s: postClamp(store.scene, body, snap.s) } : current(body.id)?.onBodyId ? { onBodyId: null, x, y } : { x, y });
  };
  const current = (bodyId: string) => useSceneStore.getState().scene.bodies.find((item) => item.id === bodyId);
  const finishBodyDrag = (body: Body, x: number, y: number) => {
    moveBody(body, x, y);
    const store = useSceneStore.getState(), now = current(body.id) ?? body;
    if (now.surfaceId) {
      // Dropped beside a block on its surface: it settles touching it.
      store.update(body.id, { s: postClamp(store.scene, now, touchSnap(store.scene, now.surfaceId, now.s, body.id)) });
    } else {
      // A block on a rope or a spring stays off other blocks' tops (a stacked block holds neither), and one hanging from a
      // hook (a pendulum's ball) stays in the air.
      const held = store.scene.ropes.some((rope) => rope.fromBodyId === body.id || rope.toBodyId === body.id) || [...store.scene.springs, ...store.scene.tethers].some((item) => item.bodyId === body.id);
      const hooked = [...store.scene.springs, ...store.scene.tethers].some((item) => item.bodyId === body.id && item.end === "hook");
      const stack = held ? null : stackTarget(store.scene, { x, y }, body.id), snap = !stack && !hooked && snapTarget(store.scene, { x, y });
      if (stack) store.update(body.id, { onBodyId: stack.baseId, s: 0, muS: now.muS ?? .4, muK: now.muK ?? .3 });
      else if (snap) store.update(body.id, { surfaceId: snap.surfaceId, s: touchSnap(store.scene, snap.surfaceId, snap.s, body.id) });
    }
    setDraggedBodyId(null);
  };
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
    pickBody, tool, selectionId, preview, draggedBodyId, setDraggedBodyId, moveBody, finishBodyDrag, ropePicks, forceStart, setForceStart, hoverId, setHoverId, editorFor, setEditorFor, enteringId,
    issue, blocked, screenAnchor, screenSelected, chips, clickBody, clickPulley, onStageDown, onStageUp, cancelPlace, onMove, clearPreview, onDragOver, onDrop, escape, onKey,
  };
}

export type BuildState = ReturnType<typeof useBuildState>;
