import { useCallback, useEffect, useRef, useState } from "react";
import { ArrowClockwise, ArrowCounterClockwise, Play } from "@phosphor-icons/react";
import { analyze, friendlyError } from "./api";
import type { Analysis } from "./api";
import { start } from "./animate";
import { beats } from "./beats";
import { primaryAction, seekClock, tickClock, type PlaybackStatus } from "./clock";
import { logEvent } from "../events";
import type { Scene } from "../scene/types";
import type { Mode } from "../scene/store";

export type PlaybackState = {
  answer: Analysis | null;
  status: PlaybackStatus;
  elapsed: number;
  reduced: boolean;
  error: string;
  /** Length of the run being played, in ms (arrows, gauge and motion), for the button's progress ring. */
  runMs: number;
  run: () => void;
  replay: () => void;
  /** Pause and show the answer at `t` seconds into its motion (scrubbing; never a scene edit). */
  seek: (t: number) => void;
  /** Play the motion on from `t` seconds to the end of a `travel`-second run, in real time (the arrows and gauge stay drawn). */
  resume: (t: number, travel: number) => void;
};

/** `travelFor` gives the seconds an answer's bodies move in the current layout; the motion beat lasts that long. */
export function useAnalyzePlayback(scene: Scene, mode: Mode, travelFor: (answer: Analysis) => number = () => 2): PlaybackState {
  const [answer, setAnswer] = useState<Analysis | null>(null), [status, setStatus] = useState<PlaybackState["status"]>("idle"), [elapsed, setElapsed] = useState(0), [error, setError] = useState(""), [runMs, setRunMs] = useState(0);
  const cancel = useRef<(() => void) | null>(null), sceneRef = useRef(scene), runId = useRef(0), travelRef = useRef(travelFor);
  travelRef.current = travelFor;
  const [reduced, setReduced] = useState(() => typeof window !== "undefined" && window.matchMedia("(prefers-reduced-motion: reduce)").matches);
  useEffect(() => { const media = window.matchMedia("(prefers-reduced-motion: reduce)"), update = () => setReduced(media.matches); update(); media.addEventListener("change", update); return () => media.removeEventListener("change", update); }, []);
  const clear = useCallback(() => {
    runId.current++;
    cancel.current?.(); cancel.current = null;
    setAnswer(null); setStatus("idle"); setElapsed(0); setError(""); setRunMs(0);
  }, []);
  useEffect(() => {
    if (sceneRef.current !== scene) { sceneRef.current = scene; clear(); }
  }, [scene, clear]);
  useEffect(() => { if (mode !== "analyze") clear(); }, [mode, clear]);
  useEffect(() => () => { runId.current++; cancel.current?.(); }, []);

  const play = useCallback((result: Analysis) => {
    cancel.current?.(); cancel.current = null; setElapsed(0);
    if (!result.supported) { setStatus("unsupported"); return; }
    setStatus("playing");
    const timing = beats(result, travelRef.current(result)), duration = timing.motionStart + timing.motion;
    setRunMs(duration);
    // Reduced motion: no autoplay; the answer rests at t = 0 with its end ghost, and the student scrubs time.
    if (reduced) { setElapsed(timing.motionStart); setStatus("done"); return; }
    cancel.current = start(duration, (time) => {
      const clock = tickClock(time, duration);
      setElapsed(clock.elapsed);
      if (clock.status === "done") { cancel.current = null; setStatus("done"); }
    });
  }, [reduced]);
  const run = useCallback(async () => {
    if (status === "loading") return;
    cancel.current?.(); cancel.current = null; runId.current++;
    const id = runId.current; setAnswer(null); setElapsed(0); setError(""); setStatus("loading");
    try {
      const result = await analyze(scene);
      if (id !== runId.current || mode !== "analyze") return;
      logEvent("analyze", { regime: result.answer.regime, acceleration: result.answer.acceleration });
      setAnswer(result.answer); play(result.answer);
    } catch (cause) {
      if (id !== runId.current) return;
      setError(friendlyError(cause, "analyze")); setStatus("error");
    }
  }, [mode, play, scene, status]);
  const replay = useCallback(() => { if (answer?.supported) play(answer); }, [answer, play]);
  // The caller clamps `t` to the current run; the motion beat starts at the same time whatever the run's length.
  const seek = useCallback((t: number) => {
    if (!answer?.supported) return;
    cancel.current?.(); cancel.current = null;
    const clock = seekClock(beats(answer).motionStart, t);
    setElapsed(clock.elapsed); setStatus(clock.status);
  }, [answer]);
  const resume = useCallback((t: number, travel: number) => {
    if (!answer?.supported) return;
    cancel.current?.(); cancel.current = null;
    const timing = beats(answer, travel), from = seekClock(timing.motionStart, t).elapsed, endMs = timing.motionStart + timing.motion;
    if (from >= endMs) return;
    setRunMs(endMs); setStatus("playing");
    cancel.current = start(endMs - from, (time) => {
      const clock = tickClock(from + time, endMs);
      setElapsed(clock.elapsed);
      if (clock.status === "done") { cancel.current = null; setStatus("done"); }
    });
  }, [answer]);
  return { answer, status, elapsed, reduced, error, runMs, run, replay, seek, resume };
}

/** The primary action: Analyze, Play on from a held `t`, Replay at the end, or Retry; `t` and `travel` are the answer's clock. */
export function AnalyzeAction({ playback, t = 0, travel = 0 }: { playback: PlaybackState; t?: number; travel?: number }) {
  const action = primaryAction({ status: playback.status, t, travel, reduced: playback.reduced });
  const loading = playback.status === "loading";
  const animating = playback.status === "playing";
  const replaying = action === "replay", resuming = action === "play";
  const retry = action === "retry";
  // Unsupported: the same scene gives the same answer, so the action rests until the scene changes (which resets to idle).
  const blocked = playback.status === "unsupported";
  // While the answer plays, a thin Cobalt ring traces its progress around the resting button (none under reduced motion).
  const timing = animating && playback.runMs > 0, progress = timing ? Math.min(1, playback.elapsed / playback.runMs) : 0;
  return <span className="relative block">
  <button type="button" aria-disabled={loading || animating || blocked} aria-busy={loading || animating} aria-label={retry ? "Retry" : replaying ? "Replay" : resuming ? "Play" : "Analyze"} title={retry ? "Retry" : replaying ? "Replay" : resuming ? "Play" : "Analyze"} className={`relative flex h-14 w-14 items-center justify-center rounded-[8px] bg-accent text-on-accent shadow-sm transition-transform duration-150 focus-visible:outline focus-visible:outline-2 focus-visible:outline-accent active:-translate-y-px aria-disabled:cursor-wait ${blocked || animating ? "opacity-40 active:translate-y-0" : ""} ${blocked ? "cursor-not-allowed!" : ""}`} onClick={(event) => { if (loading || animating || blocked) { event.preventDefault(); return; } if (resuming) playback.resume(t, travel); else (retry ? playback.run : replaying ? playback.replay : playback.run)(); }}>
    <span className={loading ? "opacity-0" : ""}>{retry ? <ArrowClockwise size={26} weight="regular" /> : replaying ? <ArrowCounterClockwise size={26} weight="regular" /> : <Play size={26} weight="fill" />}</span>
    {loading && <span role="status" aria-label="Analyzing" className="absolute inset-0 animate-pulse rounded-[8px] bg-hairline" />}
  </button>
  {timing && !playback.reduced && <svg aria-hidden="true" className="pointer-events-none absolute -inset-1 h-16 w-16" viewBox="0 0 64 64"><rect x="1" y="1" width="62" height="62" rx="11" fill="none" stroke="var(--accent)" strokeWidth="2" pathLength={1} strokeDasharray={1} strokeDashoffset={1 - progress} /></svg>}
  </span>;
}
