import { useCallback, useEffect, useRef, useState } from "react";
import { ArrowClockwise, ArrowCounterClockwise, Play } from "@phosphor-icons/react";
import { analyze, friendlyError } from "./api";
import type { Analysis } from "./api";
import { start } from "./animate";
import { beats } from "./beats";
import { roundTime, travelTime } from "./timeline";
import { logEvent } from "../events";
import type { Scene } from "../scene/types";
import type { Mode } from "../scene/store";

export type PlaybackState = {
  answer: Analysis | null;
  status: "idle" | "loading" | "playing" | "done" | "error" | "unsupported";
  elapsed: number;
  reduced: boolean;
  error: string;
  /** Seconds the answer's bodies move (the time track's range); 0 when nothing moves. */
  travel: number;
  run: () => void;
  replay: () => void;
  /** Pause and show the answer at `t` seconds into its motion (scrubbing; never a scene edit). */
  seek: (t: number) => void;
};

export function useAnalyzePlayback(scene: Scene, mode: Mode, scale = 1): PlaybackState {
  const [answer, setAnswer] = useState<Analysis | null>(null), [status, setStatus] = useState<PlaybackState["status"]>("idle"), [elapsed, setElapsed] = useState(0), [error, setError] = useState(""), [travel, setTravel] = useState(0);
  const cancel = useRef<(() => void) | null>(null), sceneRef = useRef(scene), runId = useRef(0);
  const [reduced, setReduced] = useState(() => typeof window !== "undefined" && window.matchMedia("(prefers-reduced-motion: reduce)").matches);
  useEffect(() => { const media = window.matchMedia("(prefers-reduced-motion: reduce)"), update = () => setReduced(media.matches); update(); media.addEventListener("change", update); return () => media.removeEventListener("change", update); }, []);
  const clear = useCallback(() => {
    runId.current++;
    cancel.current?.(); cancel.current = null;
    setAnswer(null); setStatus("idle"); setElapsed(0); setError(""); setTravel(0);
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
    const seconds = travelTime(scene, result, scale), timing = beats(result, seconds), duration = timing.motionStart + timing.motion;
    setTravel(seconds);
    // Reduced motion: no autoplay; the answer rests at t = 0 with its end ghost, and the student scrubs time.
    if (reduced) { setElapsed(timing.motionStart); setStatus("done"); return; }
    cancel.current = start(duration, (time) => {
      setElapsed(time);
      if (time >= duration) { cancel.current = null; setStatus("done"); }
    });
  }, [reduced, scene, scale]);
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
  const seek = useCallback((t: number) => {
    if (!answer?.supported || travel <= 0) return;
    cancel.current?.(); cancel.current = null;
    setElapsed(beats(answer, travel).motionStart + roundTime(Math.max(0, Math.min(travel, t))) * 1000); setStatus("done");
  }, [answer, travel]);
  return { answer, status, elapsed, reduced, error, travel, run, replay, seek };
}

export function AnalyzeAction({ playback }: { playback: PlaybackState }) {
  const loading = playback.status === "loading";
  const animating = playback.status === "playing";
  const replaying = playback.status === "done";
  const retry = playback.status === "error";
  // Unsupported: the same scene gives the same answer, so the action rests until the scene changes (which resets to idle).
  const blocked = playback.status === "unsupported";
  // While the answer plays, a thin Cobalt ring traces its progress around the resting button (none under reduced motion).
  const timing = animating && playback.answer ? beats(playback.answer, playback.travel) : null, progress = timing ? Math.min(1, playback.elapsed / (timing.motionStart + timing.motion)) : 0;
  return <span className="relative block">
  <button type="button" aria-disabled={loading || animating || blocked} aria-busy={loading || animating} aria-label={retry ? "Retry" : replaying ? "Replay" : "Analyze"} title={retry ? "Retry" : replaying ? "Replay" : "Analyze"} className={`relative flex h-14 w-14 items-center justify-center rounded-[8px] bg-accent text-on-accent shadow-sm transition-transform duration-150 focus-visible:outline focus-visible:outline-2 focus-visible:outline-accent active:-translate-y-px aria-disabled:cursor-wait ${blocked || animating ? "opacity-40 active:translate-y-0" : ""} ${blocked ? "cursor-not-allowed!" : ""}`} onClick={(event) => { if (loading || animating || blocked) { event.preventDefault(); return; } (retry ? playback.run : replaying ? playback.replay : playback.run)(); }}>
    <span className={loading ? "opacity-0" : ""}>{retry ? <ArrowClockwise size={26} weight="regular" /> : replaying ? <ArrowCounterClockwise size={26} weight="regular" /> : <Play size={26} weight="fill" />}</span>
    {loading && <span role="status" aria-label="Analyzing" className="absolute inset-0 animate-pulse rounded-[8px] bg-hairline" />}
  </button>
  {timing && !playback.reduced && <svg aria-hidden="true" className="pointer-events-none absolute -inset-1 h-16 w-16" viewBox="0 0 64 64"><rect x="1" y="1" width="62" height="62" rx="11" fill="none" stroke="var(--accent)" strokeWidth="2" pathLength={1} strokeDasharray={1} strokeDashoffset={1 - progress} /></svg>}
  </span>;
}
