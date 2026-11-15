import { roundTime } from "./timeline";

export type PlaybackStatus = "idle" | "loading" | "playing" | "paused" | "done" | "error" | "unsupported";
/** The answer's clock: `elapsed` ms since the arrows began, and whether the motion is running, held by a scrub, or over. */
export type Clock = { status: "playing" | "paused" | "done"; elapsed: number };

/** A scrub holds the clock at `t` seconds into the motion, whatever it was doing. */
export const seekClock = (motionStart: number, t: number): Clock => ({ status: "paused", elapsed: motionStart + roundTime(Math.max(0, t)) * 1000 });

/** One frame of a running clock; at `endMs` the run is over and rests at its end, even if the layout later changes the run's length. */
export const tickClock = (elapsed: number, endMs: number): Clock => elapsed >= endMs ? { status: "done", elapsed: Infinity } : { status: "playing", elapsed };

/**
 * What the primary action does now. Held part way through the motion, it plays on from there; at the end, or under
 * reduced motion (where nothing animates), it replays from the start.
 */
export function primaryAction({ status, t, travel, reduced }: { status: PlaybackStatus; t: number; travel: number; reduced: boolean }) {
  if (status === "error") return "retry" as const;
  if (status === "loading" || status === "playing") return "busy" as const;
  if (status === "unsupported") return "blocked" as const;
  if (status === "paused" && !reduced && t < travel) return "play" as const;
  if (status === "paused" || status === "done") return "replay" as const;
  return "analyze" as const;
}
