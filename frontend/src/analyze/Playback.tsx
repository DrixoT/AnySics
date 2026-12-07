import { useCallback, useEffect, useRef, useState } from "react";
import { ArrowClockwise, ArrowCounterClockwise, Pause, Play } from "@phosphor-icons/react";
import { ApiError, analyze, friendlyError } from "./api";
import { useKeyAccess } from "../app/keyAccess";
import type { Analysis } from "./api";
import { start } from "./animate";
import { beats } from "./beats";
import { holdClock, nextInstant, primaryAction, seekClock, tickClock, type PlaybackStatus } from "./clock";
import { logEvent } from "../events";
import type { Scene } from "../scene/types";
import type { Mode } from "../scene/store";
import { playable } from "./physics";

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
  /** Play the motion on from `t` seconds to the end of the run, in real time (the arrows and gauge stay drawn). */
  resume: (t: number) => void;
  /** Hold a running answer at the instant shown, exactly as a scrub would. */
  pause: () => void;
};

/** `travelFor` gives the seconds an answer's bodies move in the current layout; the motion beat lasts that long. */
export function useAnalyzePlayback(scene: Scene, mode: Mode, travelFor: (answer: Analysis) => number = () => 2): PlaybackState {
  const [answer, setAnswer] = useState<Analysis | null>(null), [status, setStatus] = useState<PlaybackState["status"]>("idle"), [elapsed, setElapsed] = useState(0), [error, setError] = useState(""), [runMs, setRunMs] = useState(0);
  const cancel = useRef<(() => void) | null>(null), sceneRef = useRef(scene), runId = useRef(0), travelRef = useRef(travelFor);
  travelRef.current = travelFor;
  const [reduced, setReduced] = useState(() => typeof window !== "undefined" && window.matchMedia("(prefers-reduced-motion: reduce)").matches);
  const answerRef = useRef(answer);
  answerRef.current = answer;
  // Reduced motion switched on mid-run stops the animation and holds the answer at its current rounded t.
  useEffect(() => {
    const media = window.matchMedia("(prefers-reduced-motion: reduce)");
    const update = () => {
      setReduced(media.matches);
      const current = answerRef.current;
      if (!media.matches || !cancel.current || !current) return;
      cancel.current(); cancel.current = null;
      const motionStart = beats(current).motionStart;
      setElapsed((elapsed) => holdClock(elapsed, motionStart).elapsed); setStatus("paused");
    };
    update(); media.addEventListener("change", update); return () => media.removeEventListener("change", update);
  }, []);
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

  /** Where the run ends now, in ms: read on every frame, since a resize can change the run's length mid-play. */
  const endOf = (result: Analysis) => { const travel = travelRef.current(result), timing = beats(result, travel, travel > 0); return timing.motionStart + timing.motion; };
  /** Run the clock from `from` ms until the current end; the animation is open-ended and stops when the clock is done. */
  const runFrom = (result: Analysis, from: number) => {
    setStatus("playing"); setRunMs(endOf(result));
    cancel.current = start(Infinity, (time) => {
      const end = endOf(result), clock = tickClock(from + time, end);
      setRunMs(end); setElapsed(clock.elapsed);
      if (clock.status === "done") { cancel.current?.(); cancel.current = null; setStatus("done"); }
    });
  };
  const play = useCallback((result: Analysis) => {
    cancel.current?.(); cancel.current = null; setElapsed(0);
    if (!result.supported) { setStatus("unsupported"); return; }
    // Reduced motion, read now rather than when the request began: no autoplay; the answer rests at t = 0 with its end
    // ghost, held, so the primary action offers Play (one equal-time step at a time) and the student can scrub.
    if (window.matchMedia("(prefers-reduced-motion: reduce)").matches) { setRunMs(endOf(result)); setElapsed(beats(result).motionStart); setStatus("paused"); return; }
    runFrom(result, 0);
  }, []);
  const run = useCallback(async () => {
    if (status === "loading") return;
    cancel.current?.(); cancel.current = null; runId.current++;
    const id = runId.current; setAnswer(null); setElapsed(0); setError(""); setStatus("loading");
    try {
      const result = await analyze(scene);
      if (id !== runId.current || mode !== "analyze") return;
      logEvent("analyze", { regime: result.answer.regime, acceleration: result.answer.acceleration });
      const answer = playable(scene, result.answer);
      setAnswer(answer); play(answer);
    } catch (cause) {
      if (id !== runId.current) return;
      setError(friendlyError(cause, "analyze")); setStatus("error");
      // No key, or one Anthropic refused: ask for one, then run this Analyze again (dismissing leaves Retry).
      if (cause instanceof ApiError && cause.status === 401) useKeyAccess.getState().ask(() => runRef.current(), cause.detail);
    }
  }, [mode, play, scene, status]);
  const runRef = useRef(run);
  runRef.current = run;
  const replay = useCallback(() => { if (answer?.supported) play(answer); }, [answer, play]);
  // The caller clamps `t` to the current run; the motion beat starts at the same time whatever the run's length.
  const seek = useCallback((t: number) => {
    if (!answer?.supported) return;
    cancel.current?.(); cancel.current = null;
    const clock = seekClock(beats(answer).motionStart, t);
    setElapsed(clock.elapsed); setStatus(clock.status);
  }, [answer]);
  const resume = useCallback((t: number) => {
    if (!answer?.supported) return;
    cancel.current?.(); cancel.current = null;
    if (reduced) { const clock = seekClock(beats(answer).motionStart, nextInstant(t, travelRef.current(answer))); setElapsed(clock.elapsed); setStatus(clock.status); return; }
    const from = seekClock(beats(answer).motionStart, t).elapsed;
    if (from < endOf(answer)) runFrom(answer, from);
  }, [answer, reduced]);
  const pause = useCallback(() => {
    if (!answer?.supported || status !== "playing") return;
    cancel.current?.(); cancel.current = null;
    const motionStart = beats(answer).motionStart;
    setElapsed((elapsed) => holdClock(elapsed, motionStart).elapsed); setStatus("paused");
  }, [answer, status]);
  return { answer, status, elapsed, reduced, error, runMs, run, replay, seek, resume, pause };
}

/** The primary action: Analyze, Play on from a held `t`, Replay at the end, or Retry; `t` and `travel` are the answer's clock. */
export function AnalyzeAction({ playback, t = 0, travel = 0 }: { playback: PlaybackState; t?: number; travel?: number }) {
  const action = primaryAction({ status: playback.status, t, travel, reduced: playback.reduced });
  const loading = playback.status === "loading";
  const animating = playback.status === "playing";
  const replaying = action === "replay", resuming = action === "play", pausing = action === "pause";
  const retry = action === "retry";
  // Unsupported: the same scene gives the same answer, so the action rests until the scene changes (which resets to idle).
  const blocked = playback.status === "unsupported";
  // While the answer plays, a thin Cobalt ring traces its progress around the resting button (none under reduced motion).
  const timing = animating && playback.runMs > 0, progress = timing ? Math.min(1, playback.elapsed / playback.runMs) : 0;
  return <span className="relative block">
  <button type="button" aria-disabled={loading || blocked} aria-busy={loading} aria-label={retry ? "Retry" : replaying ? "Replay" : resuming ? "Play" : pausing ? "Pause" : "Analyze"} title={retry ? "Retry" : replaying ? "Replay" : resuming ? "Play" : pausing ? "Pause" : "Analyze"} className={`relative flex h-14 w-14 items-center justify-center rounded-[8px] bg-accent text-on-accent shadow-sm transition-transform duration-150 focus-visible:outline focus-visible:outline-2 focus-visible:outline-accent active:-translate-y-px aria-disabled:cursor-wait ${blocked ? "opacity-40 active:translate-y-0" : ""} ${blocked ? "cursor-not-allowed!" : ""}`} onClick={(event) => { if (loading || blocked) { event.preventDefault(); return; } if (pausing) playback.pause(); else if (resuming) playback.resume(t); else (retry ? playback.run : replaying ? playback.replay : playback.run)(); }}>
    <span className={loading ? "opacity-0" : ""}>{retry ? <ArrowClockwise size={26} weight="regular" /> : pausing ? <Pause size={26} weight="fill" /> : replaying ? <ArrowCounterClockwise size={26} weight="regular" /> : <Play size={26} weight="fill" />}</span>
    {loading && <span role="status" aria-label="Analyzing" className="absolute inset-0 animate-pulse rounded-[8px] bg-hairline" />}
  </button>
  {timing && !playback.reduced && <svg aria-hidden="true" className="pointer-events-none absolute -inset-1 h-16 w-16" viewBox="0 0 64 64"><rect x="1" y="1" width="62" height="62" rx="11" fill="none" stroke="var(--accent)" strokeWidth="2" pathLength={1} strokeDasharray={1} strokeDashoffset={1 - progress} /></svg>}
  </span>;
}
