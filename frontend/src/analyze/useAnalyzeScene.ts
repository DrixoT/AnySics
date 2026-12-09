import { useCallback, useMemo, useRef, useState } from "react";
import type { Mode } from "../scene/store";
import type { Scene } from "../scene/types";
import { bodyPose, ropePath, surfaceEnd } from "../scene/geometry";
import type { StageTransform } from "../canvas/camera";
import { useAnalyzePlayback } from "./Playback";
import { beats, overlaps } from "./beats";
import { aiForceSegments, bodyBox, endSceneForAnswer, gaugePlacement, groundBoxes, labelsNow, piecesBox, sceneAt, springBox, surfaceBox, tetherBox, type LabelRect } from "./labels";
import { answerAt, firstTurn, springRun, springSceneAt } from "./oscillation";
import { fluidRunOf } from "./drag";
import { RUN_STEPS, physicsRun, physicsSceneAt } from "./physics";
import { actionBand, graphPlacement, progressAt, roundTime, trackPlacement, travelTime, union } from "./timeline";
import type { Analysis } from "./api";

/** Analyze playback plus the moving copy of the scene and where its gauge, hint, time track and graphs sit. */
export function useAnalyzeScene({ scene, mode, transform, size }: { scene: Scene; mode: Mode; transform: StageTransform; size: { width: number; height: number } }) {
  // The run's length follows the live layout (the camera's scale and the playfield floor move with the window), so after
  // a resize the end of the track is still where the bodies stop. The playfield floor is set by Stage before this runs.
  // Run length and layout follow the camera's settled frame, not each frame of an ease.
  const settled = transform.target ?? transform;
  const playback = useAnalyzePlayback(scene, mode, (answer: Analysis) => travelTime(scene, answer, settled.scale));
  const [hintSize, setHintSize] = useState({ width: 320, height: 60 });
  const [editHint, setEditHint] = useState<{ x: number; y: number } | null>(null), editHintTimer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const travel = useMemo(() => playback.answer ? travelTime(scene, playback.answer, settled.scale) : 0, [scene, playback.answer, settled, size]);
  const timing = playback.answer ? beats(playback.answer, travel, travel > 0) : null;
  /** Equal-time steps of the motion dots, the time track's ticks and the graph's dots: finer for a run the physics engine plays. */
  const steps = playback.answer && physicsRun(scene) ? RUN_STEPS : 8;
  const barStart = timing?.barStart ?? 0, movementStart = timing?.motionStart ?? 0;
  const moving = playback.status === "playing" || playback.status === "paused" || playback.status === "done";
  /** Seconds into the motion: the one clock the bodies, the thumb and both graph cursors read. */
  // Held or finished, the frame is drawn at the shown, rounded t, so thumb, readouts, bodies and cursor all agree; only a
  // running playback moves the bodies between hundredths.
  const raw = Math.max(0, Math.min(travel, (playback.elapsed - movementStart) / 1000)), t = playback.status === "playing" ? raw : roundTime(raw);
  const analysisScene = useMemo(() => playback.answer && t ? sceneAt(scene, playback.answer, progressAt(t), settled.scale) : scene, [scene, playback.answer, t, settled.scale]);
  const analyzeLayout = useMemo(() => {
    const answer = playback.answer, body = scene.bodies.find(({ id }) => id === answer?.motion[0]?.bodyId) ?? scene.bodies[0];
    const lowest = scene.surfaces.length ? Math.max(...scene.surfaces.flatMap((item) => [item.y, surfaceEnd(item).y])) + 18 : body ? bodyPose(scene, body).y + 46 : 0;
    const anchor = body ? settled.worldToScreen(bodyPose(scene, body).x, lowest) : { x: size.width / 2, y: size.height / 2 };
    const toScreen = (rect: LabelRect) => ({ ...settled.worldToScreen(rect.x, rect.y), width: rect.width * settled.scale, height: rect.height * settled.scale });
    const toWorld = (rect: LabelRect) => ({ ...settled.screenToWorld(rect.x, rect.y), width: rect.width / settled.scale, height: rect.height / settled.scale });
    // An arrow's box is padded by half its head, so a vertical or horizontal one still has area.
    const pad = 6 / settled.scale, lineBox = ({ x1, y1, x2, y2 }: { x1: number; y1: number; x2: number; y2: number }) => ({ x: Math.min(x1, x2) - pad, y: Math.min(y1, y2) - pad, width: Math.abs(x2 - x1) + 2 * pad, height: Math.abs(y2 - y1) + 2 * pad });
    const endScene = answer ? endSceneForAnswer(scene, answer, settled.scale) : scene;
    // A spring swings past its end pose: its widest reach is the first turning point, so that frame is swept too.
    const run = answer && springRun(scene, answer), turnScene = run ? springSceneAt(scene, run, firstTurn(run)) : null;
    // A spring run redraws its arrows and labels at every t, so it is sampled at its start, first turn and 24 steps; a
    // run in a fluid too (its drag grows), at its start and 24 steps.
    const fluid = answer && !run ? fluidRunOf(scene, answer) : null;
    const samples = run ? [0, firstTurn(run), ...Array.from({ length: 24 }, (_, index) => run.duration * (index + 1) / 24)].map((time) => ({ time, frame: springSceneAt(scene, run, time) }))
      : fluid && answer ? Array.from({ length: 25 }, (_, index) => travel * index / 24).map((time) => ({ time, frame: sceneAt(scene, answer, progressAt(time), settled.scale) })) : [];
    // A run the physics engine plays goes where it goes (up a ramp, over a gap, back and forth), so it is swept over 24 steps.
    const physics = answer ? physicsRun(scene) : null, physicsFrames = physics ? Array.from({ length: 24 }, (_, index) => physicsSceneAt(scene, physics, physics.duration * (index + 1) / 24)) : [];
    const sweep = (box: (frame: Scene) => LabelRect) => [scene, ...(turnScene ? [turnScene] : []), ...physicsFrames, endScene].map(box).reduce(union);
    // Everything that slides is kept out as the box it sweeps from t = 0 to the end of the run (one box for a static answer).
    const swept = answer ? [
      // A seesaw's plank turns about its pivot.
      ...scene.surfaces.map((_, index) => sweep((frame) => surfaceBox(frame.surfaces[index]))),
      ...scene.surfaces.flatMap((surface) => groundBoxes(scene, surface)),
      // Dominoes and bricks as they stand and wherever they are knocked to.
      ...(scene.pieces ?? []).flatMap((_, index) => piecesBox(scene, scene.pieces![index]) ? [sweep((frame) => piecesBox(frame, frame.pieces![index]) ?? piecesBox(scene, scene.pieces![index])!)] : []),
      ...scene.pulleys.map((pulley) => ({ x: pulley.x - 40, y: pulley.y - 40, width: 80, height: 80 })),
      ...scene.bodies.map((_, index) => sweep((frame) => bodyBox(frame, frame.bodies[index]))),
      // The coil stretches and squeezes with the block.
      ...scene.springs.flatMap((spring) => springBox(scene, spring) ? [sweep((frame) => springBox(frame, spring)!)] : []),
      // A rope to a post shortens (and sags) as its block comes toward the post.
      ...scene.tethers.flatMap((tether, index) => tetherBox(scene, tether) ? [sweep((frame) => tetherBox(frame, frame.tethers[index]) ?? tetherBox(scene, tether)!)] : []),
      ...(() => {
        if (samples.length) return samples.flatMap(({ time, frame }) => aiForceSegments(frame, answerAt(scene, answer, time), settled.scale).map((item) => lineBox({ x1: item.start.x, y1: item.start.y, x2: item.end.x, y2: item.end.y })));
        // A physics run's arrows stay where the scene was let go.
        const frames = (physics ? [scene] : [scene, endScene]).map((frame) => aiForceSegments(frame, answer, settled.scale));
        return frames[0].map((_, index) => frames.map((segments) => lineBox({ x1: segments[index].start.x, y1: segments[index].start.y, x2: segments[index].end.x, y2: segments[index].end.y })).reduce(union));
      })(),
      ...scene.ropes.flatMap((rope) => {
        const from = ropePath(scene, rope), to = ropePath(endScene, rope), boxes: LabelRect[] = [];
        for (let index = 0; index + 3 < from.length; index += 2) boxes.push(union(lineBox({ x1: from[index], y1: from[index + 1], x2: from[index + 2], y2: from[index + 3] }), lineBox({ x1: to[index], y1: to[index + 1], x2: to[index + 2], y2: to[index + 3] })));
        return boxes;
      }),
    ].map(toScreen) : [];
    // The action band holds the primary button and, for an answer that moves, the time track; nothing else enters it.
    const timed = answer && travel > 0 ? answer : null, band = actionBand(size);
    const track = timed ? trackPlacement({ canvas: size }) : null;
    // Labels keep clear of the gauge, its hint and the band, and 8px inside the canvas edges.
    const far = 5000, edges = [{ x: -far, y: -far, width: far + 8, height: size.height + 2 * far }, { x: size.width - 8, y: -far, width: far, height: size.height + 2 * far }, { x: -far, y: -far, width: size.width + 2 * far, height: far + 8 }, { x: -far, y: band.y, width: size.width + 2 * far, height: far }];
    const layout = (placed: ReturnType<typeof gaugePlacement>) => {
      const gaugeKeepOut = { x: placed.gauge.x - 16, y: placed.gauge.y - 16, width: placed.gauge.width + 32, height: placed.gauge.height + 32 };
      const overlay = [gaugeKeepOut, ...(answer?.hint ? [placed.hint] : []), ...edges].map(toWorld);
      // Each label as the box it sweeps from t = 0 to the end, since labels ride along with their body.
      const boxes = answer ? (() => {
        if (samples.length) return samples.flatMap(({ time, frame }) => labelsNow(frame, scene, answer, settled.scale, overlay, time).flatMap((label) => [label as LabelRect, ...[label.marker, label.vector].flatMap((line) => line ? [lineBox(line)] : [])])).map(toScreen);
        const frames = [scene, endScene].map((frame) => labelsNow(frame, scene, answer, settled.scale, overlay));
        // Each label, `a` marker and `v` lane as the box it sweeps from the first frame to the last.
        const across = (pick: (labels: (typeof frames)[number], index: number) => LabelRect | null) => (index: number) => { const boxes = frames.map((labels) => pick(labels, index)); return boxes.every(Boolean) ? [(boxes as LabelRect[]).reduce(union)] : []; };
        const label = across((labels, index) => labels[index]), marker = across((labels, index) => labels[index].marker ? lineBox(labels[index].marker!) : null), vector = across((labels, index) => labels[index].vector ? lineBox(labels[index].vector!) : null);
        return frames[0].flatMap((_, index) => [...label(index), ...marker(index), ...vector(index)]).map(toScreen);
      })() : [];
      return { placed, overlay, boxes };
    };
    // The gauge goes where the run never reaches; labels then keep clear of it. If a label still had to sweep across
    // it (it rides with its body), place the gauge again around the labels too.
    let { placed: placement, overlay: overlayWorld, boxes: labelBoxes } = layout(gaugePlacement({ anchor, canvas: size, hint: hintSize, avoid: swept, reserve: band.height }));
    const crossed = (rect: LabelRect) => labelBoxes.some((item) => overlaps(rect, item));
    if (crossed(placement.gauge) || (answer?.hint && crossed(placement.hint))) ({ placed: placement, overlay: overlayWorld, boxes: labelBoxes } = layout(gaugePlacement({ anchor, canvas: size, hint: hintSize, avoid: [...swept, ...labelBoxes], reserve: band.height })));
    const graphs = timed ? graphPlacement({ canvas: size, avoid: [...swept, ...labelBoxes, band, placement.gauge, ...(answer?.hint ? [placement.hint] : [])] }) : null;
    return { ...placement, track, graphs, overlayWorld };
  }, [scene, playback.answer, travel, settled, size, hintSize]);
  const onHintMeasured = useCallback((measured: { width: number; height: number }) => {
    setHintSize((current) => current.width === measured.width && current.height === measured.height ? current : measured);
  }, []);
  /** Pressing the scene in analyze shows "Switch to build" by the pointer for 2.5 s. */
  const showEditHint = (at: { x: number; y: number } | null | undefined) => {
    setEditHint(at ? { x: at.x, y: at.y } : { x: 24, y: 24 });
    if (editHintTimer.current) clearTimeout(editHintTimer.current);
    editHintTimer.current = setTimeout(() => setEditHint(null), 2500);
  };
  return { playback, timing, barStart, moving, t, travel, steps, analysisScene, analyzeLayout, onHintMeasured, editHint, showEditHint, scene, transform };
}

export type AnalyzeScene = ReturnType<typeof useAnalyzeScene>;
