import { describe, expect, it } from "vitest";
import { bodyPose } from "./geometry";
import { presets } from "./presets";
import { restoreScene, useSceneStore, validScene } from "./store";

describe("scene store", () => {
  it("clears the armed tool and selection on every mode change", () => {
    useSceneStore.getState().setTool("block");
    useSceneStore.getState().select("body-1");
    useSceneStore.getState().setMode("exercise");
    useSceneStore.getState().setMode("build");
    expect(useSceneStore.getState().tool).toBeNull();
    expect(useSceneStore.getState().selectionId).toBeNull();
  });
  it("keeps a saved scene with fixable issues and rejects a broken one", () => {
    const fixable = { ...presets[0], bodies: [{ ...presets[0].bodies[0], mass: -1 }] };
    expect(restoreScene(JSON.stringify(fixable))).toEqual(fixable);
    const broken = { ...presets[0], bodies: [{ id: "b1" }] };
    expect(validScene(broken)).toBe(false);
    expect(restoreScene(JSON.stringify(broken))).toEqual(presets[2]);
    expect(validScene({ version: 2, g: 9.8, surfaces: [{}], bodies: [], pulleys: [], ropes: [], appliedForces: [], springs: [] })).toBe(false);
    // Numbers the canvas divides by or measures from: a surface with no length, a spring with a negative natural length.
    const spring = structuredClone(presets[6]);
    expect(validScene(spring)).toBe(true);
    expect(validScene({ ...spring, surfaces: [{ ...spring.surfaces[0], length: 0 }] })).toBe(false);
    expect(validScene({ ...spring, springs: [{ ...spring.springs[0], rest: -1 }] })).toBe(false);
  });
  it("opens a scene saved before springs unchanged, as version 2 with no springs", () => {
    const { springs, version, ...old } = structuredClone(presets[0]);
    expect([version, springs]).toEqual([2, []]);
    const saved = JSON.stringify({ ...old, version: 1 });
    expect(restoreScene(saved)).toEqual({ ...old, version: 2, springs: [], tethers: [] });
    expect(restoreScene(JSON.stringify({ ...old, version: 1, springs: [{ id: "k" }] }))).toEqual(presets[2]);
  });

  it("removes a body's ropes and applied forces with it", () => {
    const scene = structuredClone(presets[3]);
    scene.appliedForces.push({ id: "f", bodyId: scene.bodies[0].id, magnitude: 10, angleDeg: 0 });
    useSceneStore.getState().loadScene(scene);
    useSceneStore.getState().remove(scene.bodies[0].id);
    const current = useSceneStore.getState().scene;
    expect(current.bodies).toHaveLength(1);
    expect(current.ropes).toHaveLength(0);
    expect(current.appliedForces).toHaveLength(0);
  });

  it("clears only findings attached to the edited student arrow", () => {
    const scene = structuredClone(presets[5]);
    useSceneStore.getState().loadScene(scene);
    useSceneStore.getState().addStudentForce({ id: "student-a", bodyId: scene.bodies[0].id, type: "gravity", exertedBy: "earth", angleDeg: 270 });
    useSceneStore.getState().addStudentForce({ id: "student-b", bodyId: scene.bodies[0].id, type: "normal", exertedBy: "surface", angleDeg: 90 });
    const bodyId = scene.bodies[0].id;
    useSceneStore.getState().setFindings([
      { kind: "misdirected", bodyId, forceType: "gravity", studentForceId: "student-a", expectedAngleDeg: 270, expectedMagnitude: null, question: "q1", explanation: "e1" },
      { kind: "wrong_agent", bodyId, forceType: "normal", studentForceId: "student-b", expectedAngleDeg: 90, expectedMagnitude: null, question: "q2", explanation: "e2" },
      { kind: "missing", bodyId, forceType: "friction", studentForceId: null, expectedAngleDeg: 0, expectedMagnitude: null, question: "q3", explanation: "e3" },
    ]);
    useSceneStore.getState().updateStudentForce("student-a", { angleDeg: 260 });
    expect(useSceneStore.getState().findings.map(({ studentForceId }) => studentForceId)).toEqual(["student-b", null]);
  });

  it("judges every edit after a check at once, until a change of step, origin or scene sets the check aside", () => {
    const scene = structuredClone(presets[1]), bodyId = scene.bodies[0].id;
    useSceneStore.getState().loadScene(scene);
    const store = () => useSceneStore.getState(), current = store().scene;
    const weight = { id: "w", bodyId, type: "gravity" as const, exertedBy: "", angleDeg: 200 };
    store().addStudentForce(weight);
    const flag = { kind: "misdirected" as const, bodyId, forceType: "gravity" as const, studentForceId: "w", expectedAngleDeg: 270, expectedMagnitude: null, question: "q", explanation: "e" };
    const reference = { supported: true, forces: [{ bodyId, type: "gravity" as const, magnitude: 19.6, angleDeg: 270, exertedBy: "earth", regime: null }], drive: 0, maxStaticFriction: 0, regime: "static" as const, acceleration: 0, motion: [], hint: "" };
    store().setFindings([flag], { scene: current, step: "forces", reference, judge: "solver", sizes: false, frame: null, forces: [weight], findings: [flag], advice: "a" });
    // Fixed, its flag goes and the check stands, with a mark for it.
    store().updateStudentForce("w", { angleDeg: 270 });
    expect([store().checkState, store().findings, store().liveCheck?.unjudged]).toEqual(["done", [], []]);
    // Turned the wrong way again it waits for the next check; undone back to as checked, its flag returns.
    store().updateStudentForce("w", { angleDeg: 100 });
    expect([store().checkState, store().findings, store().liveCheck?.unjudged]).toEqual(["done", [], ["w"]]);
    store().applyExerciseSnapshot({ forces: [weight], frame: {} });
    expect([store().checkState, store().findings, store().liveCheck?.unjudged]).toEqual(["done", [flag], []]);
    // A new arrow of a kind the answer lacks waits too; taking it out leaves the check as it was.
    store().addStudentForce({ id: "t", bodyId, type: "tension", exertedBy: "", angleDeg: 0 });
    expect(store().liveCheck?.unjudged).toEqual(["t"]);
    store().removeStudentForce("t");
    expect([store().checkState, store().findings, store().liveCheck?.unjudged]).toEqual(["done", [flag], []]);
    // Moving the origin, changing step or the scene sets it aside.
    store().setStudentFrame({ origin: { bodyId, at: { x: 0, y: 20 } } });
    expect([store().checkState, store().findings, store().liveCheck]).toEqual(["idle", [], null]);
    store().updateStudentForce("w", { angleDeg: 270 });
    expect([store().checkState, store().liveCheck]).toEqual(["idle", null]);
  });

  it("clears student forces when a preset is loaded", () => {
    const scene = structuredClone(presets[5]);
    useSceneStore.getState().loadScene(scene);
    useSceneStore.getState().addStudentForce({ id: "student-a", bodyId: scene.bodies[0].id, type: "gravity", exertedBy: "earth", angleDeg: 270 });
    useSceneStore.getState().setFindings([{ kind: "extra", bodyId: scene.bodies[0].id, forceType: "gravity", studentForceId: "student-a", expectedAngleDeg: null, expectedMagnitude: null, question: "q", explanation: "e" }]);
    useSceneStore.getState().loadScene(presets[0]);
    expect(useSceneStore.getState().studentForces).toEqual([]);
    expect(useSceneStore.getState().findings).toEqual([]);
  });
});

describe("scene edit/result contract", () => {
  const changes = [
    ["add", () => useSceneStore.getState().add("pulley", { id: "new-pulley", x: 10, y: 20 })],
    ["body update", () => useSceneStore.getState().update(presets[2].bodies[0].id, { mass: 7 })],
    ["surface update", () => useSceneStore.getState().update(presets[2].surfaces[0].id, { muS: .9 })],
    ["gravity", () => useSceneStore.getState().setGravity(12)],
    ["remove surface", () => useSceneStore.getState().remove(presets[2].surfaces[0].id)],
    ["snapshot", () => useSceneStore.getState().applySceneSnapshot({ ...presets[2], g: 14 })],
  ] as const;
  it.each(changes)("%s clears results and keeps student arrows", (_, change) => {
    const store = useSceneStore.getState();
    store.loadScene(presets[2]);
    store.addStudentForce({ id: "student-a", bodyId: presets[2].bodies[0].id, type: "gravity", exertedBy: "earth", angleDeg: 270 });
    store.setFindings([{ kind: "extra", bodyId: presets[2].bodies[0].id, forceType: "gravity", studentForceId: "student-a", expectedAngleDeg: null, expectedMagnitude: null, question: "q", explanation: "e" }]);
    store.setFeedbackStep(2);
    const before = useSceneStore.getState();
    change();
    const after = useSceneStore.getState();
    expect(after.studentForces).toBe(before.studentForces);
    expect(after.studentForcesRevision).toBeGreaterThan(before.studentForcesRevision);
    expect(after.findings).toEqual([]);
    expect(after.checkState).toBe("idle");
    expect(after.feedbackStep).toBe(0);
  });

  it.each(["remove", "snapshot"] as const)("%s prunes only arrows on removed bodies", (action) => {
    const store = useSceneStore.getState(), scene = presets[2];
    store.loadScene(scene);
    for (const body of scene.bodies) store.addStudentForce({ id: `f-${body.id}`, bodyId: body.id, type: "gravity", exertedBy: "earth", angleDeg: 270 });
    if (action === "remove") store.remove(scene.bodies[0].id);
    else store.applySceneSnapshot({ ...scene, bodies: [scene.bodies[1]], ropes: [] });
    expect(useSceneStore.getState().studentForces.map((force) => force.bodyId)).toEqual([scene.bodies[1].id]);
  });

  it("keeps hanging blocks on the same side while a pulley moves past their old x", () => {
    const scene = presets[3];
    useSceneStore.getState().loadScene(scene);
    const before = scene.bodies.map((body) => bodyPose(scene, body));
    useSceneStore.getState().update(scene.pulleys[0].id, { x: scene.pulleys[0].x + 150 });
    const current = useSceneStore.getState().scene;
    current.bodies.forEach((body, index) => expect(bodyPose(current, body).x).toBeCloseTo(before[index].x + 150));
  });
});


it("does not resurrect arrows on a removed body from exercise history", () => {
  const store = useSceneStore.getState(), scene = presets[0];
  store.loadScene(scene);
  store.remove(scene.bodies[0].id);
  store.applyForcesSnapshot([{ id: "removed", bodyId: scene.bodies[0].id, type: "gravity", exertedBy: "earth", angleDeg: 270 }]);
  expect(useSceneStore.getState().studentForces).toEqual([]);
});
