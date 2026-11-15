import { useCallback, useMemo, useRef, useState } from "react";
import type { Mode } from "../scene/store";
import type { Scene } from "../scene/types";
import { bodyPose, ropePath, surfaceEnd } from "../scene/geometry";
import type { StageTransform } from "../canvas/camera";
import { useAnalyzePlayback } from "./Playback";
import { beats } from "./beats";
import { aiForceSegments, bodyBox, endSceneForAnswer, gaugePlacement, labelsNow, sceneAt, surfaceBox, type LabelRect } from "./labels";
import { graphPlacement, progressAt, trackPlacement, union } from "./timeline";

/** Analyze playback plus the moving copy of the scene and where its gauge, hint, time track and graphs sit. */
export function useAnalyzeScene({ scene, mode, transform, size }: { scene: Scene; mode: Mode; transform: StageTransform; size: { width: number; height: number } }) {
  const playback = useAnalyzePlayback(scene, mode, transform.scale);
  const [hintSize, setHintSize] = useState({ width: 320, height: 60 });
  const [editHint, setEditHint] = useState<{ x: number; y: number } | null>(null), editHintTimer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const travel = playback.travel;
  const timing = playback.answer ? beats(playback.answer, travel) : null;
  const barStart = timing?.barStart ?? 0, movementStart = timing?.motionStart ?? 0;
  const moving = playback.status === "playing" || playback.status === "done";
  /** Seconds into the motion: the one clock the bodies, the thumb and both graph cursors read. */
  const t = Math.max(0, Math.min(travel, (playback.elapsed - movementStart) / 1000));
  const analysisScene = useMemo(() => playback.answer && t ? sceneAt(scene, playback.answer, progressAt(t), transform.scale) : scene, [scene, playback.answer, t, transform.scale]);
  const analyzeLayout = useMemo(() => {
    const answer = playback.answer, body = scene.bodies.find(({ id }) => id === answer?.motion[0]?.bodyId) ?? scene.bodies[0];
    const lowest = scene.surfaces.length ? Math.max(...scene.surfaces.flatMap((item) => [item.y, surfaceEnd(item).y])) + 18 : body ? bodyPose(scene, body).y + 46 : 0;
    const anchor = body ? transform.worldToScreen(bodyPose(scene, body).x, lowest) : { x: size.width / 2, y: size.height / 2 };
    const toScreen = (rect: LabelRect) => ({ ...transform.worldToScreen(rect.x, rect.y), width: rect.width * transform.scale, height: rect.height * transform.scale });
    const toWorld = (rect: LabelRect) => ({ ...transform.screenToWorld(rect.x, rect.y), width: rect.width / transform.scale, height: rect.height / transform.scale });
    // An arrow's box is padded by half its head, so a vertical or horizontal one still has area.
    const pad = 6 / transform.scale, lineBox = ({ x1, y1, x2, y2 }: { x1: number; y1: number; x2: number; y2: number }) => ({ x: Math.min(x1, x2) - pad, y: Math.min(y1, y2) - pad, width: Math.abs(x2 - x1) + 2 * pad, height: Math.abs(y2 - y1) + 2 * pad });
    const endScene = answer ? endSceneForAnswer(scene, answer, transform.scale) : scene;
    // The hint avoids surfaces with their hatching, and bodies and arrows at the start and end of the motion (not labels: they avoid the hint).
    const avoid = answer ? [...scene.surfaces.map(surfaceBox), ...[scene, endScene].flatMap((item) => [
      ...item.bodies.map((each) => bodyBox(item, each)),
      ...aiForceSegments(item, answer, transform.scale).map(({ start, end }) => lineBox({ x1: start.x, y1: start.y, x2: end.x, y2: end.y })),
    ])].map(toScreen) : [];
    // Time controls exist only for an answer that moves. Everything that slides is kept out as the box it sweeps from t = 0 to the end.
    const timed = answer && travel > 0 ? answer : null;
    const gravity = { x: 12, y: size.height - 53, width: 184, height: 44 };
    const swept = timed ? [
      ...scene.surfaces.map(surfaceBox),
      ...scene.pulleys.map((pulley) => ({ x: pulley.x - 40, y: pulley.y - 40, width: 80, height: 80 })),
      ...scene.bodies.map((each, index) => union(bodyBox(scene, each), bodyBox(endScene, endScene.bodies[index]))),
      ...(() => {
        const last = aiForceSegments(endScene, timed, transform.scale);
        return aiForceSegments(scene, timed, transform.scale).map((item, index) => union(lineBox({ x1: item.start.x, y1: item.start.y, x2: item.end.x, y2: item.end.y }), lineBox({ x1: last[index].start.x, y1: last[index].start.y, x2: last[index].end.x, y2: last[index].end.y })));
      })(),
      ...scene.ropes.flatMap((rope) => {
        const from = ropePath(scene, rope), to = ropePath(endScene, rope), boxes: LabelRect[] = [];
        for (let index = 0; index + 3 < from.length; index += 2) boxes.push(union(lineBox({ x1: from[index], y1: from[index + 1], x2: from[index + 2], y2: from[index + 3] }), lineBox({ x1: to[index], y1: to[index + 1], x2: to[index + 2], y2: to[index + 3] })));
        return boxes;
      }),
    ].map(toScreen) : [];
    const track = timed ? trackPlacement({ canvas: size, avoid: [...swept, gravity] }) : null;
    const placement = gaugePlacement({ anchor, canvas: size, hint: hintSize, avoid, track: track ?? undefined });
    // Labels also keep 8px inside the canvas edges.
    const far = 5000, edges = [{ x: -far, y: -far, width: far + 8, height: size.height + 2 * far }, { x: size.width - 8, y: -far, width: far, height: size.height + 2 * far }, { x: -far, y: -far, width: size.width + 2 * far, height: far + 8 }, { x: -far, y: size.height - 8, width: size.width + 2 * far, height: far }];
    const overlayWorld = [placement.gauge, ...(answer?.hint ? [placement.hint] : []), ...(track ? [track] : []), ...edges].map(toWorld);
    // The graphs go last: they keep clear of every label at both ends of the run, as well as everything above.
    const labelBoxes = timed ? (() => {
      const first = labelsNow(scene, scene, timed, transform.scale, overlayWorld), last = labelsNow(endScene, scene, timed, transform.scale, overlayWorld);
      return first.flatMap((label, index) => [union(label, last[index]), ...[label.marker, label.vector, last[index].marker, last[index].vector].flatMap((line) => line ? [lineBox(line)] : [])]).map(toScreen);
    })() : [];
    const action = { x: size.width / 2 - 28, y: size.height - 80, width: 56, height: 56 };
    const graphs = timed && track ? graphPlacement({ canvas: size, avoid: [...swept, ...labelBoxes, gravity, action, track, placement.gauge, ...(answer?.hint ? [placement.hint] : [])] }) : null;
    return { ...placement, track, graphs, overlayWorld };
  }, [scene, playback.answer, travel, transform, size, hintSize]);
  const onHintMeasured = useCallback((measured: { width: number; height: number }) => {
    setHintSize((current) => current.width === measured.width && current.height === measured.height ? current : measured);
  }, []);
  /** Pressing the scene in analyze shows "Switch to build" by the pointer for 2.5 s. */
  const showEditHint = (at: { x: number; y: number } | null | undefined) => {
    setEditHint(at ? { x: at.x, y: at.y } : { x: 24, y: 24 });
    if (editHintTimer.current) clearTimeout(editHintTimer.current);
    editHintTimer.current = setTimeout(() => setEditHint(null), 2500);
  };
  return { playback, timing, barStart, moving, t, travel, analysisScene, analyzeLayout, onHintMeasured, editHint, showEditHint, scene, transform };
}

export type AnalyzeScene = ReturnType<typeof useAnalyzeScene>;
