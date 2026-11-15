import { describe, expect, it } from "vitest";
import { primaryAction, seekClock, tickClock } from "./clock";

const motionStart = 980, travel = 1.28, endMs = motionStart + travel * 1000;
const action = (clock: { status: Parameters<typeof primaryAction>[0]["status"]; elapsed: number }, reduced = false) =>
  primaryAction({ status: clock.status, t: Math.max(0, Math.min(travel, (clock.elapsed - motionStart) / 1000)), travel, reduced });

describe("the answer's clock and the primary action", () => {
  it("seek mid-run → Play → plays on from t in real time → reaches the end → Replay", () => {
    const held = seekClock(motionStart, 0.5);
    expect(held).toEqual({ status: "paused", elapsed: 1480 });
    expect(action(held)).toBe("play");
    // Play resumes from the held elapsed; 300 ms of frames later t is 0.80 s.
    const running = tickClock(held.elapsed + 300, endMs);
    expect(running).toEqual({ status: "playing", elapsed: 1780 });
    expect(action(running)).toBe("busy");
    const over = tickClock(held.elapsed + 780, endMs);
    expect(over.status).toBe("done");
    expect(action(over)).toBe("replay");
  });

  it("a seek while playing pauses, and the button offers Play", () => {
    const playing = tickClock(motionStart + 400, endMs), held = seekClock(motionStart, 0.9);
    expect(playing.status).toBe("playing");
    expect(held.status).toBe("paused");
    expect(action(held)).toBe("play");
  });

  it("held at t = 0 plays the motion from the start; held at the end replays", () => {
    expect(action(seekClock(motionStart, 0))).toBe("play");
    expect(action(seekClock(motionStart, travel))).toBe("replay");
  });

  it("under reduced motion a held clock always offers Replay (back to t = 0), never Play", () => {
    expect(action(seekClock(motionStart, 0.5), true)).toBe("replay");
  });

  it("keeps the other states", () => {
    for (const [status, expected] of [["idle", "analyze"], ["loading", "busy"], ["error", "retry"], ["unsupported", "blocked"]] as const) expect(primaryAction({ status, t: 0, travel, reduced: false })).toBe(expected);
  });
});
