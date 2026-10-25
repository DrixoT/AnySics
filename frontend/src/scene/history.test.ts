import { describe, expect, it, vi } from "vitest";
import { presets } from "./presets";
import { useSceneStore } from "./store";
import { undo, useHistory } from "./history";

describe("undo", () => {
  it("reverts build edits one gesture at a time and leaves exercise history alone", () => {
    vi.useFakeTimers();
    useSceneStore.getState().loadScene(presets[0]);
    vi.advanceTimersByTime(1000);
    const body = useSceneStore.getState().scene.bodies[0];
    useSceneStore.getState().update(body.id, { mass: 3 });
    useSceneStore.getState().update(body.id, { mass: 4 });
    vi.advanceTimersByTime(1000);
    useSceneStore.getState().update(body.id, { mass: 9 });
    undo("build");
    expect(useSceneStore.getState().scene.bodies[0].mass).toBe(4);
    undo("build");
    expect(useSceneStore.getState().scene.bodies[0].mass).toBe(body.mass);
    expect(useHistory.getState().exercise.every((forces) => Array.isArray(forces))).toBe(true);
    vi.useRealTimers();
  });

  it("removes the last student force", () => {
    vi.useFakeTimers();
    vi.advanceTimersByTime(1000);
    const body = useSceneStore.getState().scene.bodies[0];
    useSceneStore.getState().addStudentForce({ id: "f1", bodyId: body.id, type: "gravity", exertedBy: "", angleDeg: 45 });
    undo("exercise");
    expect(useSceneStore.getState().studentForces).toEqual([]);
    vi.useRealTimers();
  });
});

describe("redo", () => {
  it("re-applies undone steps and is cleared by a new edit", async () => {
    const { redo } = await import("./history");
    vi.useFakeTimers();
    vi.advanceTimersByTime(1000);
    const body = useSceneStore.getState().scene.bodies[0], start = body.mass;
    useSceneStore.getState().update(body.id, { mass: start + 1 });
    undo("build");
    expect(useSceneStore.getState().scene.bodies[0].mass).toBe(start);
    redo("build");
    expect(useSceneStore.getState().scene.bodies[0].mass).toBe(start + 1);
    undo("build");
    vi.advanceTimersByTime(1000);
    useSceneStore.getState().update(body.id, { mass: start + 5 });
    expect(useHistory.getState().buildFuture).toEqual([]);
    vi.useRealTimers();
  });
});
