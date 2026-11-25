import { roundTime } from "./timeline";

export type PlaybackStatus = "idle" | "loading" | "playing" | "paused" | "done" | "error" | "unsupported";
/** The answer's clock: `elapsed` ms since the arrows began, and whether the motion is running, held by a scrub, or over. */
export type Clock = { status: "playing" | "paused" | "done"; elapsed: number };

/** A scrub holds the clock at `t` seconds into the motion, whatever it was doing. */
export const seekClock = (motionStart: number, t: number): Clock => ({ status: "paused", elapsed: motionStart + roundTime(Math.max(0, t)) * 1000 });

/** One frame of a running clock; at `endMs` the run is over and rests at its end, even if the layout later changes the run's length. */
export const tickClock = (elapsed: number, endMs: number): Clock => elapsed >= endMs ? { status: "done", elapsed: Infinity } : { status: "playing", elapsed };

/** A running clock stopped where it is (reduced motion switched on mid-run): held at its rounded t, at least t = 0. */
export const holdClock = (elapsed: number, motionStart: number): Clock => seekClock(motionStart, Math.max(0, (elapsed - motionStart) / 1000));

/** Under reduced motion Play steps time to the next of the eight equal-time instants (the motion dots), without animating. */
export function nextInstant(t: number, travel: number) {
  for (let step = 1; step <= 8; step++) { const at = roundTime(step / 8 * travel); if (at > t + 1e-9) return at; }
  return travel;
}

/**
 * What the primary action does now. While the answer runs it is Pause (holding the instant, as a scrub does). Held before the end, it is Play: it plays on from there, or under reduced motion
 * steps to the next equal-time instant. At the end it replays from the start.
 */
export function primaryAction({ status, t, travel }: { status: PlaybackStatus; t: number; travel: number; reduced?: boolean }) {
  if (status === "error") return "retry" as const;
  if (status === "loading") return "busy" as const;
  // A running answer can always be stopped where it is.
  if (status === "playing") return "pause" as const;
  if (status === "unsupported") return "blocked" as const;
  if (status === "paused" && t < travel) return "play" as const;
  if (status === "paused" || status === "done") return "replay" as const;
  return "analyze" as const;
}
