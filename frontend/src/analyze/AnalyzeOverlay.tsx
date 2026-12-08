import { useEffect } from "react";
import type { Mode } from "../scene/store";
import type { ThemeTokens } from "../theme";
import { ActionFeedback, Feedback } from "../canvas/Feedback";
import { forceSymbol } from "../canvas/forces";
import { AnalyzeAction } from "./Playback";
import { NetPullBar } from "./NetPullBar";
import { TimeControls } from "./TimeControls";
import { easeOutExpo } from "./animate";
import { analyzeLiveText, closeForceChip, useForceChip } from "./AnalyzeLayer";
import { aiForceSegments, forceChipRect } from "./labels";
import { answerAt, springForcesAt, springGaugeAt, springRun } from "./oscillation";
import { motionAt, roundTime } from "./timeline";
import type { AnalyzeScene } from "./useAnalyzeScene";
import { bodyPose, signed } from "../scene/geometry";
import { weighsPull } from "./gauge";
import { physicsRun } from "./physics";
import "./analyze.css";

/** The net-pull gauge and its hint, placed by `gaugePlacement` once its beat starts. */
export function AnalyzeNetPull({ analyze, mode, tokens }: { analyze: AnalyzeScene; mode: Mode; tokens: ThemeTokens }) {
  const { playback, timing, barStart, analyzeLayout, onHintMeasured } = analyze;
  if (!(mode === "analyze" && playback.answer?.supported && playback.elapsed >= barStart)) return null;
  // `drive` is signed along the surface axis; the gauge compares its size with the friction limit. A spring run's gauge
  // and line are live: the pull at the shown t, and at the final rest the sentence on why the block stopped.
  const run = springRun(analyze.scene, playback.answer), live = run && springGaugeAt(run, playback.answer, analyze.t);
  // The bar weighs one pull against one friction limit. It stands down where that is not the story: a run the physics
  // engine plays, or nothing pulling with no friction to hold (bodies let fall): the hint stands alone.
  const bar = weighsPull(analyze.scene) && !physicsRun(analyze.scene) && (!!live || Math.abs(playback.answer.drive) > 1e-9 || playback.answer.maxStaticFriction > 1e-9);
  return <NetPullBar drive={live ? live.drive : Math.abs(playback.answer.drive)} full={live ? live.full : undefined} pulse={!live || analyze.t === 0} friction={playback.answer.maxStaticFriction} regime={live ? live.regime : playback.answer.regime} progress={playback.reduced ? 1 : easeOutExpo((playback.elapsed - barStart) / (timing?.bar ?? 1))} hint={live ? live.hint : playback.answer.hint} hintVisible={playback.reduced || playback.elapsed >= barStart + (timing?.bar ?? 0)} gauge={analyzeLayout.gauge} hintAt={analyzeLayout.hint} tokens={{ friction: tokens["force-friction"], ink: tokens.ink }} onHintMeasured={onHintMeasured} bar={bar} />;
}

const FORCE_NAMES = { gravity: "Gravity", normal: "Normal force", friction: "Friction", tension: "Tension", applied: "Applied force", spring: "Spring force", buoyancy: "Buoyancy", drag: "Drag", motion: "Motion", air: "Air resistance" } as const;

/** Details on demand: a value chip by an AI arrow's head, opened by hovering or tapping the arrow, or focusing its hidden button. */
function ForceValues({ analyze, size }: { analyze: AnalyzeScene; size: { width: number; height: number } }) {
  const { playback, analysisScene, transform, scene, analyzeLayout } = analyze, answer = playback.answer;
  const index = useForceChip((state) => state.index);
  useEffect(() => {
    const close = () => closeForceChip();
    window.addEventListener("pointerdown", close, true); // capture: runs before the arrow's own handler reopens it
    return () => { window.removeEventListener("pointerdown", close, true); close(); };
  }, [answer]);
  if (!answer?.supported || playback.elapsed <= 0) return null;
  // A spring run's arrows, and so their values, are the ones at the shown t; a physics run's stay where it was let go.
  const drawn = physicsRun(scene) ? scene : analysisScene;
  const segments = aiForceSegments(drawn, answerAt(scene, answer, analyze.t), transform.scale), several = new Set(answer.forces.map(({ bodyId }) => bodyId)).size > 1;
  const active = segments.find((item) => item.index === index);
  let chip = null;
  if (active) {
    const symbol = forceSymbol(active.force.type) ?? "", value = active.force.magnitude.toFixed(1), width = (symbol.length + value.length + 5) * 8 + 18, height = 28;
    const corner = transform.screenToWorld(8, 8), scale = transform.scale, canvas = { ...corner, width: (size.width - 16) / scale, height: (size.height - 16) / scale };
    const rect = forceChipRect(drawn, scene, answer, scale, analyzeLayout.overlayWorld, active.index, { width: width / scale, height: height / scale }, canvas, analyze.t);
    const at = rect ? transform.worldToScreen(rect.x, rect.y) : transform.worldToScreen(active.end.x, active.end.y);
    const left = Math.max(8, Math.min(size.width - width - 8, at.x)), top = Math.max(8, Math.min(size.height - height - 8, at.y));
    chip = <div key={active.index} aria-hidden="true" className="analyze-chip pointer-events-none absolute z-30 flex h-7 items-center gap-1 whitespace-nowrap rounded-[8px] border border-hairline bg-panel px-2 font-mono text-[13px] tabular-nums" style={{ left, top, minWidth: width }}>
      <span style={{ color: `var(--force-${active.force.type})` }}>{symbol}</span><span className="text-muted">=</span><span className="text-ink">{value}</span><span className="text-muted">N</span>
    </div>;
  }
  return <>
    {segments.map(({ index: forceIndex, force, body }) => <button key={forceIndex} type="button" className="sr-only" aria-label={`${FORCE_NAMES[force.type]}${several ? ` on ${body.label}` : ""} ${force.magnitude.toFixed(1)} N`} onFocus={() => useForceChip.setState({ index: forceIndex })} onBlur={() => closeForceChip(forceIndex)} />)}
    {chip}
  </>;
}

/** The "Switch to build" hint after pressing the scene, the error or unsupported line, and the force values. */
export function AnalyzeFeedback({ analyze, mode, size }: { analyze: AnalyzeScene; mode: Mode; size: { width: number; height: number } }) {
  const { playback, editHint, scene, transform } = analyze;
  return <>
    {mode === "analyze" && playback.status === "loading" && scene.bodies.map((body) => { const pose = bodyPose(scene, body), point = transform.worldToScreen(pose.x, pose.y); return <span key={body.id} aria-hidden="true" className="analyze-pending-diamond" style={{ left: point.x - 4, top: point.y - 4, background: "var(--accent)" }} />; })}
    {mode === "analyze" && editHint && <Feedback issue={{ code: "locked", message: "Switch to build to change the scene." }} anchor={{ x: editHint.x + 10, y: editHint.y }} canvas={size} />}
    {mode === "analyze" && (playback.status === "error" || playback.status === "unsupported") && <ActionFeedback issue={{ code: playback.status, message: playback.status === "error" ? playback.error : playback.answer?.reason ?? "This setup is outside what AnySics solves." }} />}
    {mode === "analyze" && <ForceValues analyze={analyze} size={size} />}
  </>;
}

/**
 * What the screen reader hears once the answer rests or is held: the AI's `a` (and `T`); for a spring run the state at
 * the shown instant, in the canvas's own words (`x = -0.02 m, v = 0.00 m/s, a = 0.00 m/s²`). The stop sentence at
 * rest is already the feedback line's, so it is not said twice.
 */
function resultText(analyze: AnalyzeScene) {
  const answer = analyze.playback.answer!, run = springRun(analyze.scene, answer);
  // A run the physics engine plays: where its lead body is along its way at the shown t, and how fast it goes.
  if (physicsRun(analyze.scene)) { const now = motionAt(analyze.scene, answer, roundTime(analyze.t)); return `t = ${roundTime(analyze.t).toFixed(2)} s, x = ${signed(now.x)} m, v = ${signed(now.v)} m/s`; }
  if (!run) return analyzeLiveText(answer, analyze.scene);
  const t = roundTime(analyze.t), now = motionAt(analyze.scene, answer, t), a = springForcesAt(run, answer, t).aStretch;
  return `x = ${signed(now.x)} m, v = ${signed(now.v)} m/s, a = ${signed(a)} m/s²`;
}

/** The Analyze button slot with the time track beside it, the linked graphs, and the screen-reader announcement of the finished answer. */
export function AnalyzeControls({ analyze, mode }: { analyze: AnalyzeScene; mode: Mode }) {
  const { playback } = analyze;
  return <>
    {mode === "analyze" && <div className="absolute bottom-6 left-1/2 z-30 -translate-x-1/2"><AnalyzeAction playback={playback} t={analyze.t} travel={analyze.travel} /></div>}
    {mode === "analyze" && <TimeControls analyze={analyze} />}
    <div role="status" aria-live="polite" aria-label="Analysis result" className="sr-only">{mode === "analyze" && playback.answer?.supported && (playback.status === "done" || playback.status === "paused") ? resultText(analyze) : ""}</div>
  </>;
}
