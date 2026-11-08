import type { Mode } from "../scene/store";
import type { ThemeTokens } from "../theme";
import { Feedback } from "../canvas/Feedback";
import { AnalyzeAction } from "./Playback";
import { NetPullBar } from "./NetPullBar";
import { easeOutExpo } from "./animate";
import { analyzeLiveText } from "./AnalyzeLayer";
import type { AnalyzeScene } from "./useAnalyzeScene";
import { bodyPose } from "../scene/geometry";
import "./analyze.css";

/** The net-pull bar, placed beside the answer once its beat starts. */
export function AnalyzeNetPull({ analyze, mode, tokens }: { analyze: AnalyzeScene; mode: Mode; tokens: ThemeTokens }) {
  const { playback, timing, barStart, gaugeLayout, onOverlayMeasured } = analyze;
  if (!(mode === "analyze" && playback.answer?.supported && playback.elapsed >= barStart)) return null;
  return <NetPullBar drive={playback.answer.drive} friction={playback.answer.maxStaticFriction} regime={playback.answer.regime} progress={playback.reduced ? 1 : easeOutExpo((playback.elapsed - barStart) / (timing?.bar ?? 1))} hint={playback.answer.hint} hintVisible={playback.reduced || playback.elapsed >= barStart + (timing?.bar ?? 0)} style={{ left: gaugeLayout.left, top: gaugeLayout.top }} tokens={{ friction: tokens["force-friction"], applied: tokens["force-applied"], ink: tokens.ink }} onMeasured={onOverlayMeasured} />;
}

/** The "Switch to build" hint after pressing the scene, and the error or unsupported line. */
export function AnalyzeFeedback({ analyze, mode, size }: { analyze: AnalyzeScene; mode: Mode; size: { width: number; height: number } }) {
  const { playback, editHint, scene, transform } = analyze;
  return <>
    {mode === "analyze" && playback.status === "loading" && scene.bodies.map((body) => { const pose = bodyPose(scene, body), point = transform.worldToScreen(pose.x, pose.y); return <span key={body.id} aria-hidden="true" className="analyze-pending-diamond" style={{ left: point.x - 4, top: point.y - 4, background: "var(--accent)" }} />; })}
    {mode === "analyze" && editHint && <Feedback issue={{ code: "locked", message: "Switch to build to change the scene." }} style={{ left: Math.min(size.width - 300, editHint.x + 16), top: editHint.y - 18 }} />}
    {mode === "analyze" && (playback.status === "error" || playback.status === "unsupported") && <Feedback issue={{ code: playback.status, message: playback.status === "error" ? playback.error : playback.answer?.reason ?? "This setup is outside what AnySics solves." }} pointer="up" style={{ left: "50%", top: size.height - 112, transform: "translateX(-50%)" }} />}
  </>;
}

/** The Analyze button slot and the screen-reader announcement of the finished answer. */
export function AnalyzeControls({ analyze, mode }: { analyze: AnalyzeScene; mode: Mode }) {
  const { playback } = analyze;
  return <>
    {mode === "analyze" && <div className="absolute bottom-6 left-1/2 z-30 -translate-x-1/2"><AnalyzeAction playback={playback} /></div>}
    <div role="status" aria-live="polite" aria-label="Analysis result" className="sr-only">{mode === "analyze" && playback.answer?.supported && playback.status === "done" ? analyzeLiveText(playback.answer) : ""}</div>
  </>;
}
