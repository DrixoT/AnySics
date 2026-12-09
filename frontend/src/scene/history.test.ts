import { beforeEach, describe, expect, it, vi } from "vitest";
import { presets } from "./presets";
import { useSceneStore } from "./store";
import { beginGesture, cancelGesture, endGesture, redo, undo, useHistory } from "./history";
import { pendingEvents } from "../events";
import { handleCanvasKey } from "../canvas/keyboard";

beforeEach(() => {
  cancelGesture();
  useSceneStore.getState().setMode("build");
  useSceneStore.getState().loadScene(presets[0]);
  useHistory.setState({ build: [], exercise: [], buildFuture: [], exerciseFuture: [] });
});

describe("gesture history", () => {
  it("makes a long drag one undo step and one edit event", () => {
    vi.useFakeTimers();
    const body = useSceneStore.getState().scene.bodies[0], events = pendingEvents();
    beginGesture();
    useSceneStore.getState().update(body.id, { s: .2 });
    vi.advanceTimersByTime(5000);
    useSceneStore.getState().update(body.id, { s: .8 });
    expect(pendingEvents()).toBe(events);
    expect(useHistory.getState().gesture).toBe(true);
    endGesture();
    expect(useHistory.getState().build).toHaveLength(1);
    expect(useHistory.getState().exercise).toHaveLength(0);
    expect(pendingEvents()).toBe(events + 1);
    undo("build");
    expect(useSceneStore.getState().scene.bodies[0].s).toBe(body.s);
    redo("build");
    expect(useSceneStore.getState().scene.bodies[0].s).toBe(.8);
    vi.useRealTimers();
  });

  it("keeps consecutive gestures and discrete clicks separate", () => {
    const body = useSceneStore.getState().scene.bodies[0];
    for (const mass of [3, 4]) {
      beginGesture(); useSceneStore.getState().update(body.id, { mass }); endGesture();
    }
    useSceneStore.getState().setGravity(10);
    expect(useHistory.getState().build).toHaveLength(3);
    undo("build"); undo("build");
    expect(useSceneStore.getState().scene.bodies[0].mass).toBe(3);
  });

  it("Escape restores the pre-gesture scene without an edit or undo step", () => {
    const before = useSceneStore.getState().scene, events = pendingEvents();
    beginGesture();
    useSceneStore.getState().update(before.surfaces[0].id, { angleDeg: 55 });
    const preventDefault = vi.fn(), action = vi.fn();
    handleCanvasKey({ key: "Escape", preventDefault } as unknown as KeyboardEvent, action);
    expect(preventDefault).toHaveBeenCalledOnce();
    expect(action).toHaveBeenCalledWith("Escape");
    expect(useSceneStore.getState().scene).toBe(before);
    expect(useHistory.getState().gesture).toBe(false);
    expect(useHistory.getState().build).toHaveLength(0);
    expect(pendingEvents()).toBe(events);
  });

  it("ends a gesture on mode change and ignores empty gestures", () => {
    beginGesture(); endGesture();
    expect(useHistory.getState().build).toHaveLength(0);
    beginGesture();
    useSceneStore.getState().setGravity(12);
    useSceneStore.getState().setMode("exercise");
    expect(useHistory.getState().gesture).toBe(false);
    expect(useHistory.getState().build).toHaveLength(1);
    undo("build");
    expect(useSceneStore.getState().scene.g).toBe(presets[0].g);
  });

  it("keeps exercise history separate and clears redo on a new edit", () => {
    const body = useSceneStore.getState().scene.bodies[0];
    useSceneStore.getState().addStudentForce({ id: "f1", bodyId: body.id, type: "gravity", exertedBy: "earth", angleDeg: 270 });
    undo("exercise");
    expect(useSceneStore.getState().studentForces).toEqual([]);
    redo("exercise");
    expect(useSceneStore.getState().studentForces).toHaveLength(1);
    useSceneStore.getState().update(body.id, { mass: 3 });
    undo("build");
    useSceneStore.getState().update(body.id, { mass: 4 });
    expect(useHistory.getState().buildFuture).toEqual([]);
    expect(useSceneStore.getState().studentForces).toHaveLength(1);
  });
});

describe("exercise arrow aiming", () => {
  it("records one undo step for a whole aiming drag", () => {
    useSceneStore.getState().loadScene(structuredClone(presets[2]));
    useSceneStore.getState().addStudentForce({ id: "aim", bodyId: "b1", type: "gravity", exertedBy: "", angleDeg: 45 });
    const before = useHistory.getState().exercise.length;
    beginGesture();
    for (const angleDeg of [30, 0, -45, -90]) useSceneStore.getState().updateStudentForce("aim", { angleDeg });
    endGesture();
    expect(useHistory.getState().exercise.length).toBe(before + 1);
    undo("exercise");
    expect(useSceneStore.getState().studentForces.find(({ id }) => id === "aim")?.angleDeg).toBe(45);
  });
  it("undoes and redoes an axes choice as one Exercise step", () => {
    useSceneStore.getState().loadScene(structuredClone(presets[2]));
    useSceneStore.getState().setStudentAxis("b1", 30);
    expect(useHistory.getState().exercise).toHaveLength(1);
    undo("exercise");
    expect(useSceneStore.getState().studentAxes).toEqual({});
    redo("exercise");
    expect(useSceneStore.getState().studentAxes).toEqual({ b1: 30 });
  });
  it("preserves check feedback and force revision when axes history is undone, redone or cancelled", () => {
    useSceneStore.getState().loadScene(structuredClone(presets[2]));
    const finding = { kind: "extra" as const, bodyId: "b1", forceType: "gravity" as const, studentForceId: null, expectedAngleDeg: null, expectedMagnitude: null, question: "q", explanation: "e" };
    useSceneStore.getState().setFindings([finding]);
    const checked = useSceneStore.getState(), findings = checked.findings, checkState = checked.checkState, revision = checked.studentForcesRevision;
    const assertCheck = () => {
      const state = useSceneStore.getState();
      expect(state.findings).toBe(findings);
      expect(state.checkState).toBe(checkState);
      expect(state.studentForcesRevision).toBe(revision);
    };
    checked.setStudentAxis("b1", 30);
    undo("exercise");
    assertCheck();
    redo("exercise");
    assertCheck();
    beginGesture();
    useSceneStore.getState().setStudentAxis("b1", 15);
    cancelGesture();
    assertCheck();
  });
  it("records a rotation drag as one step and cancels back to its starting axes", () => {
    useSceneStore.getState().loadScene(structuredClone(presets[2]));
    beginGesture();
    for (const angle of [10, 20, 30, 40]) useSceneStore.getState().setStudentAxis("b1", angle);
    endGesture();
    expect(useHistory.getState().exercise).toHaveLength(1);
    undo("exercise");
    expect(useSceneStore.getState().studentAxes).toEqual({});
    beginGesture();
    useSceneStore.getState().setStudentAxis("b1", 15);
    useSceneStore.getState().setStudentAxis("b1", 25);
    cancelGesture();
    expect(useSceneStore.getState().studentAxes).toEqual({});
    expect(useHistory.getState().exercise).toHaveLength(0);
  });
});
