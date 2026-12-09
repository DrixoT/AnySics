import { describe, expect, it } from "vitest";
import type { Analysis } from "../analyze/api";
import { fmt } from "../analyze/freeBody";
import { presets } from "../scene/presets";
import type { Scene } from "../scene/types";
import { axisChoices } from "./axes";
import { frameAxes } from "./frame";
import { solutionOf, type Solution } from "./solution";

// The solver's answers (backend `solve`) for the preset scenes, keyed by preset number.
const references: Record<string, Analysis> = {
  "01": {"supported":true,"reason":null,"forces":[{"bodyId":"b1","type":"gravity","magnitude":19.6,"angleDeg":270.0,"exertedBy":"earth","regime":null},{"bodyId":"b1","type":"normal","magnitude":19.6,"angleDeg":90.0,"exertedBy":"s1","regime":null},{"bodyId":"b1","type":"friction","magnitude":7.84,"angleDeg":180.0,"exertedBy":"s1","regime":"kinetic"},{"bodyId":"b1","type":"applied","magnitude":15.0,"angleDeg":0.0,"exertedBy":"hand","regime":null}],"drive":15.0,"maxStaticFriction":9.8,"regime":"moving","acceleration":3.58,"tension":null,"motion":[{"bodyId":"b1","directionDeg":0.0,"acceleration":null}],"hint":""},
  "02": {"supported":true,"reason":null,"forces":[{"bodyId":"b1","type":"gravity","magnitude":19.6,"angleDeg":270.0,"exertedBy":"earth","regime":null},{"bodyId":"b1","type":"normal","magnitude":16.9741,"angleDeg":120.0,"exertedBy":"s1","regime":null},{"bodyId":"b1","type":"friction","magnitude":3.3948,"angleDeg":30.0,"exertedBy":"s1","regime":"kinetic"}],"drive":-9.8,"maxStaticFriction":5.0922,"regime":"moving","acceleration":3.2026,"tension":null,"motion":[{"bodyId":"b1","directionDeg":210.0,"acceleration":null}],"hint":""},
  "03": {"supported":true,"reason":null,"forces":[{"bodyId":"b1","type":"gravity","magnitude":19.6,"angleDeg":270.0,"exertedBy":"earth","regime":null},{"bodyId":"b1","type":"normal","magnitude":16.9741,"angleDeg":120.0,"exertedBy":"s1","regime":null},{"bodyId":"b1","type":"friction","magnitude":5.0922,"angleDeg":210.0,"exertedBy":"s1","regime":"kinetic"},{"bodyId":"b1","type":"tension","magnitude":20.6953,"angleDeg":30.0,"exertedBy":"r1","regime":null},{"bodyId":"b2","type":"gravity","magnitude":29.4,"angleDeg":270.0,"exertedBy":"earth","regime":null},{"bodyId":"b2","type":"tension","magnitude":20.6953,"angleDeg":90.0,"exertedBy":"r1","regime":null}],"drive":19.6,"maxStaticFriction":6.7896,"regime":"moving","acceleration":2.9016,"tension":20.6953,"motion":[{"bodyId":"b1","directionDeg":30.0,"acceleration":null},{"bodyId":"b2","directionDeg":270.0,"acceleration":null}],"hint":""},
  "04": {"supported":true,"reason":null,"forces":[{"bodyId":"b1","type":"gravity","magnitude":19.6,"angleDeg":270.0,"exertedBy":"earth","regime":null},{"bodyId":"b1","type":"tension","magnitude":23.52,"angleDeg":90.0,"exertedBy":"r1","regime":null},{"bodyId":"b2","type":"gravity","magnitude":29.4,"angleDeg":270.0,"exertedBy":"earth","regime":null},{"bodyId":"b2","type":"tension","magnitude":23.52,"angleDeg":90.0,"exertedBy":"r1","regime":null}],"drive":9.8,"maxStaticFriction":0.0,"regime":"moving","acceleration":1.96,"tension":23.52,"motion":[{"bodyId":"b1","directionDeg":90.0,"acceleration":null},{"bodyId":"b2","directionDeg":270.0,"acceleration":null}],"hint":""},
  "05": {"supported":true,"reason":null,"forces":[{"bodyId":"b1","type":"gravity","magnitude":19.6,"angleDeg":270.0,"exertedBy":"earth","regime":null},{"bodyId":"b1","type":"normal","magnitude":16.9741,"angleDeg":120.0,"exertedBy":"s1","regime":null},{"bodyId":"b1","type":"friction","magnitude":7.84,"angleDeg":210.0,"exertedBy":"s1","regime":"static"},{"bodyId":"b1","type":"tension","magnitude":17.64,"angleDeg":30.0,"exertedBy":"r1","regime":null},{"bodyId":"b2","type":"gravity","magnitude":17.64,"angleDeg":270.0,"exertedBy":"earth","regime":null},{"bodyId":"b2","type":"tension","magnitude":17.64,"angleDeg":90.0,"exertedBy":"r1","regime":null}],"drive":7.84,"maxStaticFriction":8.487,"regime":"static","acceleration":0.0,"tension":17.64,"motion":[],"hint":""},
  "06": {"supported":true,"reason":null,"forces":[{"bodyId":"b1","type":"gravity","magnitude":49.0,"angleDeg":270.0,"exertedBy":"earth","regime":null},{"bodyId":"b1","type":"normal","magnitude":49.0,"angleDeg":90.0,"exertedBy":"s1","regime":null},{"bodyId":"b1","type":"friction","magnitude":20.0,"angleDeg":180.0,"exertedBy":"s1","regime":"static"},{"bodyId":"b1","type":"applied","magnitude":20.0,"angleDeg":0.0,"exertedBy":"hand","regime":null}],"drive":20.0,"maxStaticFriction":29.4,"regime":"static","acceleration":0.0,"tension":null,"motion":[],"hint":""},
  "18": {"supported":true,"reason":null,"forces":[{"bodyId":"b1","type":"gravity","magnitude":19.6,"angleDeg":270.0,"exertedBy":"earth","regime":null},{"bodyId":"b1","type":"normal","magnitude":18.418,"angleDeg":110.0,"exertedBy":"s1","regime":null},{"bodyId":"b1","type":"friction","magnitude":1.9153,"angleDeg":20.0,"exertedBy":"s1","regime":"static"},{"bodyId":"b2","type":"gravity","magnitude":19.6,"angleDeg":270.0,"exertedBy":"earth","regime":null},{"bodyId":"b2","type":"normal","magnitude":18.418,"angleDeg":110.0,"exertedBy":"s2","regime":null},{"bodyId":"b2","type":"friction","magnitude":2.2345,"angleDeg":20.0,"exertedBy":"s2","regime":"static"},{"bodyId":"b3","type":"gravity","magnitude":19.6,"angleDeg":270.0,"exertedBy":"earth","regime":null},{"bodyId":"b3","type":"normal","magnitude":18.418,"angleDeg":110.0,"exertedBy":"s3","regime":null},{"bodyId":"b3","type":"friction","magnitude":3.3518,"angleDeg":20.0,"exertedBy":"s3","regime":"static"}],"drive":0.0,"maxStaticFriction":0.0,"regime":"moving","acceleration":2.3941,"tension":null,"motion":[{"bodyId":"b1","directionDeg":200.0,"acceleration":2.3941},{"bodyId":"b2","directionDeg":200.0,"acceleration":2.2345},{"bodyId":"b3","directionDeg":200.0,"acceleration":1.6759}],"hint":""},
  "19": {"supported":true,"reason":null,"forces":[{"bodyId":"b1","type":"gravity","magnitude":19.6,"angleDeg":270.0,"exertedBy":"earth","regime":null},{"bodyId":"b1","type":"tension","magnitude":22.8667,"angleDeg":90.0,"exertedBy":"r1","regime":null},{"bodyId":"b2","type":"gravity","magnitude":29.4,"angleDeg":270.0,"exertedBy":"earth","regime":null},{"bodyId":"b2","type":"tension","magnitude":24.5,"angleDeg":90.0,"exertedBy":"r1","regime":null}],"drive":9.8,"maxStaticFriction":0.0,"regime":"moving","acceleration":1.6333,"tension":22.8667,"motion":[{"bodyId":"b1","directionDeg":90.0,"acceleration":1.6333},{"bodyId":"b2","directionDeg":270.0,"acceleration":1.6333}],"hint":""},
};
const scene = (key: string) => presets[Number(key) - 1];
const level = (key: string) => Object.fromEntries(scene(key).bodies.map(({ id }) => [id, 0]));
const slope = (key: string) => Object.fromEntries(scene(key).bodies.map((body) => [body.id, axisChoices(scene(key), body).at(-1)!.deg]));
const free = (key: string) => Object.fromEntries(scene(key).bodies.map(({ id }) => [id, 17]));
const diagonal = (key: string) => Object.fromEntries(scene(key).bodies.map(({ id }) => [id, 45]));
const number = (text: string) => Number(text.replace("−", "-"));
const lineCount = (solution: Solution) => solution.steps.reduce((total, { lines }) => total + lines.length, 0);

/** Every value a step gives (`N = … = 16.97 N`) is one of the solver's own numbers for that kind of unknown. */
function expectSolverNumbers(solution: Solution, reference: Analysis) {
  const kinds: Record<string, string[]> = {
    N: reference.forces.filter(({ type }) => type === "normal").map(({ magnitude }) => fmt(magnitude)),
    f: reference.forces.filter(({ type }) => type === "friction").map(({ magnitude }) => fmt(magnitude)),
    T: reference.forces.filter(({ type }) => type === "tension").map(({ magnitude }) => fmt(magnitude)),
    a: [fmt(reference.acceleration), ...reference.motion.flatMap(({ acceleration }) => acceleration == null ? [] : [fmt(acceleration)])],
  };
  let checked = 0;
  // Every division written in numbers computes as written.
  for (const line of solution.steps.flatMap(({ lines }) => lines)) for (const [, over, under, result] of line.matchAll(/(−?\d+\.\d+) \/ (\d+\.\d+) = (−?\d+\.\d\d)/g)) {
    expect(fmt(number(over) / number(under)), line).toBe(result);
  }
  for (const { lines } of solution.steps) {
    const match = lines.at(-1)!.match(/^([NfTa])[₀-₉]* = .* = (−?\d+\.\d\d) (N|m\/s²)$/);
    if (!match) continue;
    expect(kinds[match[1]], lines.at(-1)).toContain(match[2]);
    checked++;
  }
  expect(checked).toBeGreaterThan(0);
}

describe("worked solution", () => {
  it("writes preset 3 on slope axes the way a textbook would", () => {
    const solution = solutionOf(scene("03"), references["03"], { b1: 30, b2: 0 })!;
    expect(solution.derived).toBe(true);
    expect(solution.results.map(({ symbol, value }) => `${symbol} ${value}`)).toEqual(["a 2.90 m/s²", "T 20.70 N", "N 16.97 N", "f 5.09 N"]);
    const [a] = solution.bodies;
    expect(a.rows[0]).toEqual({ axis: "x", terms: "ΣFx = T − mg sin θ − f", rhs: "m·ax", sum: "20.70 − 9.80 − 5.09 = 5.80 N", product: "2.0 × 2.90 = 5.80 N", balanced: true });
    expect(a.rows[1]).toMatchObject({ terms: "ΣFy = N − mg cos θ", rhs: "0", sum: "16.97 − 16.97 = 0.00 N", balanced: true });
    expect(solution.steps.map(({ from, lines }) => [from, ...lines])).toEqual([
      ["ΣFy of block A", "N = m₁g cos θ = 16.97 N"],
      ["sliding friction", "f = μk·N = 0.30 × 16.97 = 5.09 N"],
      ["ΣFx of block A − ΣFy of block B, T cancels", "a = (m₂g − m₁g sin θ − f) / (m₁ + m₂) = 14.51 / 5.0 = 2.90 m/s²"],
      ["ΣFy of block B", "T = m₂g − m₂a = 29.40 − 8.70 = 20.70 N"],
    ]);
    expect(solution.steps[2].bodyIds).toEqual(["b1", "b2"]);
  });

  it("solves the Atwood machine by subtracting the two bodies' equations", () => {
    const solution = solutionOf(scene("04"), references["04"], level("04"))!;
    expect(solution.steps[0]).toMatchObject({ from: "ΣFy of block A − ΣFy of block B, T cancels", lines: ["a = (m₂g − m₁g) / (m₁ + m₂) = 9.80 / 5.0 = 1.96 m/s²"] });
  });

  it("checks that friction holding a block still stays within μs·N", () => {
    const solution = solutionOf(scene("06"), references["06"], level("06"))!;
    expect(solution.steps.at(-1)).toEqual({ from: "static friction", lines: ["f ≤ μs·N: 20.00 ≤ 29.40"], bodyIds: ["b1"] });
  });

  for (const key of ["01", "02", "03", "04", "05", "06"]) for (const [name, axes] of [["level", level], ["slope", slope], ["17°", free], ["45°", diagonal]] as const) {
    it(`derives preset ${key} on ${name} axes with the solver's numbers`, () => {
      const solution = solutionOf(scene(key), references[key], axes(key))!;
      expect(solution.derived).toBe(true);
      expect(solution.bodies.every(({ rows }) => rows.every(({ balanced }) => balanced))).toBe(true);
      expectSolverNumbers(solution, references[key]);
    });
  }

  for (const key of ["01", "02", "03", "04", "05", "06"]) it(`derives preset ${key} on the scene's one set of axes, where the app places them`, () => {
    const solution = solutionOf(scene(key), references[key], frameAxes(scene(key), {}))!;
    expect(solution.derived).toBe(true);
    expect(solution.bodies.every(({ rows }) => rows.every(({ balanced }) => balanced))).toBe(true);
    expectSolverNumbers(solution, references[key]);
  });

  it("is shorter on axes along the slope than on level or free axes", () => {
    for (const key of ["02", "03", "05"]) {
      const along = lineCount(solutionOf(scene(key), references[key], slope(key))!);
      expect(along).toBeLessThan(lineCount(solutionOf(scene(key), references[key], level(key))!));
      expect(along).toBeLessThan(lineCount(solutionOf(scene(key), references[key], free(key))!));
    }
  });

  it("derives nothing for a rolling body or a heavy pulley, but still balances their rows", () => {
    for (const key of ["18", "19"]) {
      const solution = solutionOf(scene(key), references[key], level(key))!;
      expect(solution).toMatchObject({ derived: false, steps: [] });
      expect(solution.bodies.length).toBeGreaterThan(0);
      expect(solution.bodies.every(({ rows }) => rows.every(({ balanced }) => balanced))).toBe(true);
    }
  });

  it("shows no steps when a step disagrees with the solver", () => {
    const rougher: Scene = { ...scene("01"), surfaces: scene("01").surfaces.map((surface) => ({ ...surface, muK: 0.5 })) };
    expect(solutionOf(rougher, references["01"], level("01"))).toMatchObject({ derived: false, steps: [] });
    expect(solutionOf(scene("01"), { ...references["01"], supported: false }, level("01"))).toBeNull();
  });
});
