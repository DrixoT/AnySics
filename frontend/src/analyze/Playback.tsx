import { useCallback, useEffect, useRef, useState } from "react";
import { ArrowClockwise, ArrowCounterClockwise, Play } from "@phosphor-icons/react";
import { analyze, ApiError } from "./api";
import type { Analysis } from "./api";
import { start } from "./animate";
import type { Scene } from "../scene/types";
import type { Mode } from "../scene/store";

export type PlaybackState = {
  answer: Analysis | null;
  status: "idle" | "loading" | "playing" | "done" | "error" | "unsupported";
  elapsed: number;
  reduced: boolean;
  error: string;
  run: () => void;
  replay: () => void;
};

export function useAnalyzePlayback(scene: Scene, mode: Mode): PlaybackState {
  const [answer, setAnswer] = useState<Analysis | null>(null), [status, setStatus] = useState<PlaybackState["status"]>("idle"), [elapsed, setElapsed] = useState(0), [error, setError] = useState("");
  const cancel = useRef<(() => void) | null>(null), sceneRef = useRef(scene), runId = useRef(0);
  const reduced = typeof window !== "undefined" && window.matchMedia("(prefers-reduced-motion: reduce)").matches;
  const clear = useCallback(() => {
    runId.current++;
    cancel.current?.(); cancel.current = null;
    setAnswer(null); setStatus("idle"); setElapsed(0); setError("");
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
    if (reduced) { setElapsed(400 + 80 * Math.max(0, new Set(result.forces.map(({ bodyId }) => bodyId)).size - 1) + 500 + 2000); setStatus("done"); return; }
    const bodyCount = Math.max(1, new Set(result.forces.map(({ bodyId }) => bodyId)).size);
    const arrowsMs = 400 + 80 * (bodyCount - 1), barMs = 500, movementMs = result.motion.length ? 2000 : 0, duration = arrowsMs + barMs + movementMs;
    cancel.current = start(duration, (t01) => {
      const linear = t01 >= 1 ? 1 : -Math.log2(1 - t01) / 10;
      const time = linear * duration;
      setElapsed(time);
      if (time >= duration) { cancel.current = null; setStatus("done"); }
    });
  }, [reduced]);
  const run = useCallback(async () => {
    if (status === "loading") return;
    cancel.current?.(); cancel.current = null; runId.current++;
    const id = runId.current; setAnswer(null); setElapsed(0); setError(""); setStatus("loading");
    try {
      const result = await analyze(scene);
      if (id !== runId.current || mode !== "analyze") return;
      setAnswer(result.answer); play(result.answer);
    } catch (cause) {
      if (id !== runId.current) return;
      setError(cause instanceof ApiError ? cause.detail : cause instanceof Error ? cause.message : "Request failed"); setStatus("error");
    }
  }, [mode, play, scene, status]);
  const replay = useCallback(() => { if (answer?.supported) play(answer); }, [answer, play]);
  return { answer, status, elapsed, reduced, error, run, replay };
}

export function AnalyzeAction({ playback }: { playback: PlaybackState }) {
  if (playback.status === "loading") return <div aria-label="Analyze" className="h-14 w-14 animate-pulse rounded-[8px] bg-hairline" />;
  const replaying = playback.status === "done" || playback.status === "playing";
  const retry = playback.status === "error";
  return <button type="button" aria-label={retry ? "Retry" : replaying ? "Replay" : "Analyze"} title={retry ? "Retry" : replaying ? "Replay" : "Analyze"} className="flex h-14 w-14 items-center justify-center rounded-[8px] bg-accent text-on-accent shadow-sm focus-visible:outline focus-visible:outline-2 focus-visible:outline-accent active:-translate-y-px" onClick={retry ? playback.run : replaying ? playback.replay : playback.run}>
    {retry ? <ArrowClockwise size={26} weight="regular" /> : replaying ? <ArrowCounterClockwise size={26} weight="regular" /> : <Play size={26} weight="fill" />}
  </button>;
}
