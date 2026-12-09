import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { keyboardAngle, useExerciseState } from "./useExerciseState";
import { check, ApiError } from "../analyze/api";
import type { Analysis, Finding } from "../analyze/api";
import { useSceneStore } from "../scene/store";


describe("keyboard aiming", () => {
  it("rotates by 5 degrees or 1 degree with Shift without snapping", () => {
    expect(keyboardAngle(43.5, "ArrowLeft", false)).toBe(48.5);
    expect(keyboardAngle(43.5, "ArrowRight", false)).toBe(38.5);
    expect(keyboardAngle(43.5, "ArrowLeft", true)).toBe(44.5);
    expect(keyboardAngle(43.5, "ArrowRight", true)).toBe(42.5);
  });
  it("wraps at zero and ignores keys that do not aim", () => {
    expect(keyboardAngle(358, "ArrowLeft", false)).toBe(3);
    expect(keyboardAngle(2, "ArrowRight", false)).toBe(357);
    expect(keyboardAngle(45, "ArrowDown", false)).toBeNull();
  });
});


// Exercise the hook's request and subscription paths without a browser or a DOM test dependency.
const { setters, cleanups } = vi.hoisted(() => ({ setters: [] as ReturnType<typeof vi.fn>[], cleanups: [] as (() => void)[] }));
vi.mock("react", async (original) => ({
  ...await original<typeof import("react")>(),
  useState: (value: unknown) => { const setter = vi.fn(); setters.push(setter); return [value, setter]; },
  useRef: (current: unknown) => ({ current }),
  useEffect: (effect: () => void | (() => void)) => { const cleanup = effect(); if (cleanup) cleanups.push(cleanup); },
}));
vi.mock("../scene/store", async (original) => {
  const actual = await original<typeof import("../scene/store")>();
  return { ...actual, useSceneStore: Object.assign((selector: (state: ReturnType<typeof actual.useSceneStore.getState>) => unknown) => selector(actual.useSceneStore.getState()), actual.useSceneStore) };
});
vi.mock("../analyze/api", async (original) => ({ ...await original<typeof import("../analyze/api")>(), check: vi.fn() }));

const initialScene = useSceneStore.getState().scene;
const finding: Finding = { bodyId: "A", kind: "wrong_agent", forceType: "gravity", studentForceId: "force", expectedAngleDeg: null, expectedMagnitude: null, question: "What exerts this force?", explanation: "Earth exerts gravity." };
const reference: Analysis = { supported: true, forces: [], drive: 0, maxStaticFriction: 0, regime: "static", acceleration: 0, motion: [], hint: "" };
const reply = { supported: true, reason: null, reference, findings: [finding] };
function mountExercise() {
  return useExerciseState({ scene: useSceneStore.getState().scene, mode: "exercise", hostRef: { current: null } });
}

beforeEach(() => {
  vi.mocked(check).mockReset(); setters.length = 0;
  useSceneStore.setState({ scene: initialScene, studentForces: [{ id: "force", bodyId: "A", type: "gravity", angleDeg: 270, exertedBy: "earth" }], studentForcesRevision: 0, findings: [], feedbackStep: 0, selectedStudentForceId: "force", checkState: "idle", liveCheck: null });
});
afterEach(() => { cleanups.splice(0).forEach((cleanup) => cleanup()); });

describe("after a check", () => {
  it("judges an edit at once: a fixed arrow loses its flag, the check and its answer stay, and the advice follows", async () => {
    const answer: Analysis = { ...reference, forces: [{ bodyId: "A", type: "gravity", magnitude: 9.8, angleDeg: 270, exertedBy: "earth", regime: null }] };
    const turned: Finding = { ...finding, kind: "misdirected", expectedAngleDeg: 270 };
    useSceneStore.setState({ studentForces: [{ id: "force", bodyId: "A", type: "gravity", angleDeg: 200, exertedBy: "earth" }], exerciseStep: "forces", liveCheck: null });
    vi.mocked(check).mockResolvedValue({ ...reply, reference: answer, findings: [turned], advice: "Check the weight first.", judge: "solver" });
    await mountExercise().runCheck();
    expect(useSceneStore.getState().findings).toEqual([turned]);
    useSceneStore.getState().updateStudentForce("force", { angleDeg: 270 });
    expect([useSceneStore.getState().checkState, useSceneStore.getState().findings, useSceneStore.getState().liveCheck?.unjudged]).toEqual(["done", [], []]);
    expect(setters[6]).toHaveBeenLastCalledWith("Every arrow is right: the right forces, each the right way. Go on to Sizes to give each one its size in newtons.");
    expect(setters[2]).toHaveBeenLastCalledWith(answer);
    expect(setters[7]).toHaveBeenLastCalledWith("solver");
    // Turned away again, it waits for the next check.
    useSceneStore.getState().updateStudentForce("force", { angleDeg: 230 });
    expect(useSceneStore.getState().liveCheck?.unjudged).toEqual(["force"]);
    expect(setters[6]).toHaveBeenLastCalledWith("Check again to judge what you changed.");
  });
});

describe("check request lifecycle", () => {
  it("retains flags during re-check and accepts the current reply", async () => {
    useSceneStore.setState({ findings: [finding], checkState: "done" });
    let resolve!: (value: typeof reply) => void;
    vi.mocked(check).mockReturnValue(new Promise((done) => { resolve = done; }));
    const exercise = mountExercise(), request = exercise.runCheck();
    expect(useSceneStore.getState().findings).toEqual([finding]);
    expect(useSceneStore.getState().checkState).toBe("checking");
    resolve(reply); await request;
    expect(useSceneStore.getState().checkState).toBe("done");
    expect(setters[2]).toHaveBeenLastCalledWith(reference);
  });

  for (const fails of [false, true]) it(`discards a stale scene's ${fails ? "failure" : "reply"} and allows another check`, async () => {
    let resolve!: (value: typeof reply) => void, reject!: (error: Error) => void;
    vi.mocked(check).mockReturnValue(new Promise((done, fail) => { resolve = done; reject = fail; }));
    const request = mountExercise().runCheck();
    useSceneStore.setState({ scene: { ...initialScene, g: initialScene.g + 1 } });
    if (fails) reject(new Error("Old request failed")); else resolve(reply);
    await request;
    expect(useSceneStore.getState().findings).toEqual([]);
    expect(useSceneStore.getState().checkState).toBe("idle");
    expect(setters[2]).toHaveBeenLastCalledWith(null);
    expect(setters[4]).not.toHaveBeenCalledWith("Old request failed");
  });

  it("clears local reference, active feedback, and steps when the store invalidates findings", () => {
    mountExercise();
    useSceneStore.setState({ findings: [finding], checkState: "done", feedbackStep: 3 });
    useSceneStore.setState({ findings: [], checkState: "idle" });
    expect(setters[2]).toHaveBeenLastCalledWith(null);
    expect(setters[3]).toHaveBeenLastCalledWith(null);
    expect(useSceneStore.getState().feedbackStep).toBe(0);
  });

  it("uses friendly failure text and switches to retry", async () => {
    vi.mocked(check).mockRejectedValue(new ApiError(500, "internal server detail"));
    await mountExercise().runCheck();
    expect(setters[4]).toHaveBeenLastCalledWith("Couldn't reach the checker. Try again.");
    expect(useSceneStore.getState().checkState).toBe("error");
  });

  for (const reason of [null, "The rope needs a pulley."]) it(`uses the unsupported reason or fallback: ${reason}`, async () => {
    vi.mocked(check).mockResolvedValue({ ...reply, supported: false, reason, findings: [] });
    await mountExercise().runCheck();
    expect(setters[4]).toHaveBeenLastCalledWith(reason ?? "This setup is outside what AnySics solves.");
    expect(setters[5]).toHaveBeenLastCalledWith(true);
  });

  it("routes focused keyboard aiming to the store and leaves other controls alone", () => {
    const exercise = mountExercise(), event = { preventDefault: vi.fn(), shiftKey: false } as unknown as KeyboardEvent;
    exercise.onKey(event, "ArrowRight", false);
    expect(useSceneStore.getState().studentForces[0].angleDeg).toBe(270);
    exercise.onKey(event, "ArrowRight", true);
    expect(useSceneStore.getState().studentForces[0].angleDeg).toBe(265);
    exercise.onKey({ ...event, shiftKey: true } as KeyboardEvent, "ArrowLeft", true);
    expect(useSceneStore.getState().studentForces[0].angleDeg).toBe(266);
    expect(event.preventDefault).toHaveBeenCalledTimes(2);
  });
});
