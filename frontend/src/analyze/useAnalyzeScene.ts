import { useCallback, useMemo, useRef, useState } from "react";
import type { Mode } from "../scene/store";
import type { Scene } from "../scene/types";
import { bodyPose, surfaceEnd } from "../scene/geometry";
import type { StageTransform } from "../canvas/camera";
import { useAnalyzePlayback } from "./Playback";
import { beats } from "./beats";
import { aiForceSegments, bodyBox, endSceneForAnswer, gaugePlacement, sceneAt, surfaceBox, type LabelRect } from "./labels";

/** Analyze playback plus the moving copy of the scene and where its gauge and hint sit. */
export function useAnalyzeScene({ scene, mode, transform, size }: { scene: Scene; mode: Mode; transform: StageTransform; size: { width: number; height: number } }) {
  const playback = useAnalyzePlayback(scene, mode);
  const [hintSize, setHintSize] = useState({ width: 320, height: 60 });
  const [editHint, setEditHint] = useState<{ x: number; y: number } | null>(null), editHintTimer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const timing = playback.answer ? beats(playback.answer) : null;
  const barStart = timing?.barStart ?? 0, movementStart = timing?.motionStart ?? 0;
  const moving = playback.status === "playing" || playback.status === "done";
  const motionProgress = playback.reduced || !timing?.motion ? 0 : Math.max(0, Math.min(1, (playback.elapsed - movementStart) / timing.motion));
  const analysisScene = useMemo(() => playback.answer && motionProgress ? sceneAt(scene, playback.answer, motionProgress, transform.scale) : scene, [scene, playback.answer, motionProgress, transform.scale]);
  const analyzeLayout = useMemo(() => {
    const answer = playback.answer, body = scene.bodies.find(({ id }) => id === answer?.motion[0]?.bodyId) ?? scene.bodies[0];
    const lowest = scene.surfaces.length ? Math.max(...scene.surfaces.flatMap((item) => [item.y, surfaceEnd(item).y])) + 18 : body ? bodyPose(scene, body).y + 46 : 0;
    const anchor = body ? transform.worldToScreen(bodyPose(scene, body).x, lowest) : { x: size.width / 2, y: size.height / 2 };
    const toScreen = (rect: LabelRect) => ({ ...transform.worldToScreen(rect.x, rect.y), width: rect.width * transform.scale, height: rect.height * transform.scale });
    const toWorld = (rect: LabelRect) => ({ ...transform.screenToWorld(rect.x, rect.y), width: rect.width / transform.scale, height: rect.height / transform.scale });
    // The hint avoids surfaces with their hatching, and bodies and arrows at the start and end of the motion (not labels: they avoid the hint).
    const avoid = answer ? [...scene.surfaces.map(surfaceBox), ...[scene, endSceneForAnswer(scene, answer, transform.scale)].flatMap((item) => [
      ...item.bodies.map((each) => bodyBox(item, each)),
      ...aiForceSegments(item, answer, transform.scale).map(({ start, end }) => ({ x: Math.min(start.x, end.x), y: Math.min(start.y, end.y), width: Math.abs(end.x - start.x), height: Math.abs(end.y - start.y) })),
    ])].map(toScreen) : [];
    const placement = gaugePlacement({ anchor, canvas: size, hint: hintSize, avoid });
    return { ...placement, overlayWorld: [placement.gauge, ...(answer?.hint ? [placement.hint] : [])].map(toWorld) };
  }, [scene, playback.answer, transform, size, hintSize]);
  const onHintMeasured = useCallback((measured: { width: number; height: number }) => {
    setHintSize((current) => current.width === measured.width && current.height === measured.height ? current : measured);
  }, []);
  /** Pressing the scene in analyze shows "Switch to build" by the pointer for 2.5 s. */
  const showEditHint = (at: { x: number; y: number } | null | undefined) => {
    setEditHint(at ? { x: at.x, y: at.y } : { x: 24, y: 24 });
    if (editHintTimer.current) clearTimeout(editHintTimer.current);
    editHintTimer.current = setTimeout(() => setEditHint(null), 2500);
  };
  return { playback, timing, barStart, moving, analysisScene, analyzeLayout, onHintMeasured, editHint, showEditHint, scene, transform };
}

export type AnalyzeScene = ReturnType<typeof useAnalyzeScene>;
