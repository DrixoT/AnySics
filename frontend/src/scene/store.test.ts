import { describe, expect, it } from "vitest";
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
    expect(validScene({ version: 1, g: 9.8, surfaces: [{}], bodies: [], pulleys: [], ropes: [], appliedForces: [] })).toBe(false);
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
