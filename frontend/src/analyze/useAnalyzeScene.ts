import { useCallback, useMemo, useRef, useState } from "react";
import type { Mode } from "../scene/store";
import type { Body, Scene } from "../scene/types";
import { bodyPose, sceneBounds, slopeUnit, surfaceEnd } from "../scene/geometry";
import type { StageTransform } from "../canvas/camera";
import { useAnalyzePlayback } from "./Playback";
import { beats } from "./beats";
import { displacementAt, ropeDisplacements } from "./displacement";
import { analyzeEndBounds, arrowBelowByBody, endSceneForAnswer, layoutAnalyzeLabels, overlayPlacement } from "./labels";

/** Analyze playback plus the moving copy of the scene and where its answer overlay sits. */
export function useAnalyzeScene({ scene, mode, transform, size }: { scene: Scene; mode: Mode; transform: StageTransform; size: { width: number; height: number } }) {
  const playback = useAnalyzePlayback(scene, mode);
  const [overlaySize, setOverlaySize] = useState({ width: 360, height: 104 });
  const [editHint, setEditHint] = useState<{ x: number; y: number } | null>(null), editHintTimer = useRef<ReturnType<typeof setTimeout> | null>(null);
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
  const gaugeLayout = useMemo(() => {
    const body = scene.bodies.find(({ id }) => id === playback.answer?.motion[0]?.bodyId) ?? scene.bodies[0];
    if (!body) return analyzeLayout;
    const lowest = scene.surfaces.length ? Math.max(...scene.surfaces.flatMap((item) => [item.y, surfaceEnd(item).y])) + 18 : bodyPose(scene, body).y + 46;
    const anchor = transform.worldToScreen(bodyPose(scene, body).x, lowest);
    return { ...analyzeLayout, left: Math.max(8, Math.min(size.width - 248, anchor.x - 120)), top: Math.min(size.height - 100, anchor.y) };
  }, [scene, playback.answer, analyzeLayout, transform, size]);
  const onOverlayMeasured = useCallback((measured: { width: number; height: number }) => {
    setOverlaySize((current) => current.width === measured.width && current.height === measured.height ? current : measured);
  }, []);
  /** Pressing the scene in analyze shows "Switch to build" by the pointer for 2.5 s. */
  const showEditHint = (at: { x: number; y: number } | null | undefined) => {
    setEditHint(at ? { x: at.x, y: at.y } : { x: 24, y: 24 });
    if (editHintTimer.current) clearTimeout(editHintTimer.current);
    editHintTimer.current = setTimeout(() => setEditHint(null), 2500);
  };
  return { playback, timing, barStart, moving, analysisScene, analyzeLayout, gaugeLayout, onOverlayMeasured, editHint, showEditHint, scene, transform };
}

export type AnalyzeScene = ReturnType<typeof useAnalyzeScene>;
