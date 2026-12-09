import { describe, expect, it } from "vitest";
import { PENDULUM_REACH, constrainBodyDrag, joinSurface, piecePoses, surfaceEnd } from "../scene/geometry";
import { useSceneStore } from "../scene/store";
import type { Body, Pieces, Scene, Surface } from "../scene/types";
import { piecesSpan, swingOf, validate } from "../scene/validate";
import { canMove, canSpring, carSpring, createPlacement, createSpring, mostPieces, piecesSpot, placePieces, shapeable, toolIssue } from "./placement";
import { scrubberSpecs, writeValue } from "./Scrubber";

const floor: Surface = { id: "s1", x: 0, y: 400, length: 600, angleDeg: 0, muS: .5, muK: .4 };
const empty = (surfaces: Surface[] = [floor]): Scene => ({ version: 2, g: 9.8, surfaces, bodies: [], pulleys: [], ropes: [], appliedForces: [], springs: [], tethers: [], pieces: [] });
const block = (id: string, s: number, extra: Partial<Body> = {}): Body => ({ id, label: "A", mass: 2, surfaceId: "s1", s, x: 0, y: 0, ...extra });
/** The store's scene after `edit` runs on `scene`. */
function edited(scene: Scene, edit: () => void) { useSceneStore.getState().loadScene(scene); edit(); return useSceneStore.getState().scene; }

describe("the car", () => {
  it("drives at 5 m/s along its surface, or to the right in the air, and never stacks or changes shape", () => {
    const placed = createPlacement(empty(), "car", { x: 300, y: 380 });
    expect(placed).toMatchObject({ kind: "body", element: { shape: "car", mass: 1000, surfaceId: "s1", vx: 5, vy: 0 } });
    const slope = { ...floor, angleDeg: 30 }, up = createPlacement(empty([slope]), "car", { x: 260, y: 400 - 150 - 20 })!;
    expect(up.kind === "body" && up.element.vx).toBeCloseTo(5 * Math.cos(Math.PI / 6));
    expect(up.kind === "body" && up.element.vy).toBeCloseTo(5 * Math.sin(Math.PI / 6));
    expect(createPlacement(empty(), "car", { x: 300, y: 100 })).toMatchObject({ element: { surfaceId: null, vx: 5, vy: 0 } });
    // Dropped on a block's top, it lands beside it on the surface instead.
    const under = { ...empty(), bodies: [block("b1", .5)] }, onTop = createPlacement(under, "car", { x: 300, y: 400 - 56 - 10 })!;
    expect(onTop.kind === "body" && onTop.element.onBodyId).toBeFalsy();
    const car = onTop.kind === "body" ? onTop.element : block("x", 0);
    expect(shapeable({ ...under, bodies: [...under.bodies, car] }, car)).toBe(false);
    expect(validate({ ...under, bodies: [...under.bodies, car] })).toEqual([]);
  });
  it("pulls a spring tied to a post along its surface and keeps its speed, but never hangs from one", () => {
    const car: Body = { ...block("b1", .5), mass: 1000, shape: "car", vx: 5, vy: 0 }, scene = { ...empty(), bodies: [car] };
    expect(canSpring(scene, car)).toBe(true);
    // Stiff for its mass, so it swings in a few seconds over a few metres: 2 N/m for each kilogram, at most 2000 N/m.
    const spring = createSpring(scene, car)!;
    expect(spring).toMatchObject({ bodyId: "b1", end: 0, k: 2000 });
    expect([carSpring(3), carSpring(300), carSpring(5000)]).toEqual([10, 600, 2000]);
    expect(createSpring({ ...empty(), bodies: [block("b2", .5)] }, block("b2", .5))!.k).toBe(10);
    const pulling = { ...scene, springs: [spring] };
    expect(validate(pulling)).toEqual([]);
    expect(canMove(pulling, car)).toBe(true);
    expect(scrubberSpecs(pulling, "b1").map(({ kind }) => kind)).toEqual(["mass", "speed"]);
    // In the air it takes no spring, and one hung on it anyway is flagged.
    const flying = { ...car, surfaceId: null, x: 300, y: 100 };
    expect(canSpring({ ...empty(), bodies: [flying] }, flying)).toBe(false);
    const hung = { ...empty(), bodies: [{ ...flying, vx: 0 }], springs: [{ id: "k1", bodyId: "b1", end: "hook" as const, k: 20, rest: 1.5, hookY: 20 }] };
    expect(validate(hung).map(({ code }) => code)).toEqual(["car_alone"]);
    // A block hanging from a spring starts at rest.
    const bob: Body = { ...block("b1", 0), surfaceId: null, x: 300, y: 200, vy: -2 }, swinging = { ...empty(), bodies: [bob], springs: [{ id: "k1", bodyId: "b1", end: "hook" as const, k: 20, rest: 1.5, hookY: 100 }] };
    expect(validate(swinging).map(({ code }) => code)).toEqual(["speed_tied"]);
    expect(canMove(swinging, bob)).toBe(false);
  });
  it("is a body, so a scene with four has no room for it", () => {
    const full = { ...empty(), bodies: [.1, .3, .5, .7].map((s, index) => block(`b${index}`, s)) };
    expect(toolIssue(full, "car")?.code).toBe("too_many_bodies");
    expect(toolIssue(full, "pendulum")?.code).toBe("too_many_bodies");
    expect(createPlacement(full, "car", { x: 300, y: 300 })).toBeNull();
  });
});

describe("the pendulum", () => {
  it("hangs its ball 3 m from a hook on a stand, pulled out 30° to the right", () => {
    const placed = createPlacement(empty([]), "pendulum", { x: 500, y: 300 })!;
    expect(placed.kind).toBe("pendulum");
    if (placed.kind !== "pendulum") return;
    expect(placed.body).toMatchObject({ x: 500, y: 300, shape: "ball", mass: 1, surfaceId: null });
    expect(placed.tether).toMatchObject({ bodyId: placed.body.id, end: "hook", stand: true });
    const scene = { ...empty([]), bodies: [placed.body], tethers: [placed.tether] };
    expect(swingOf(scene, placed.tether)).toBeCloseTo(30);
    expect(Math.hypot(500 - placed.tether.hookX!, 300 - placed.tether.hookY!)).toBeCloseTo(120);
    expect(validate(scene)).toEqual([]);
  });
  it("keeps its ball within 80° and its rope between 1.2 m and 6 m when dragged", () => {
    const placed = createPlacement(empty([]), "pendulum", { x: 500, y: 300 })!;
    if (placed.kind !== "pendulum") return;
    const scene = { ...empty([]), bodies: [placed.body], tethers: [placed.tether] }, hook = { x: placed.tether.hookX!, y: placed.tether.hookY! };
    const over = constrainBodyDrag(scene, placed.body, { x: hook.x + 400, y: hook.y - 100 });
    expect(Math.atan2(over.x - hook.x, over.y - hook.y) * 180 / Math.PI).toBeCloseTo(80);
    expect(Math.hypot(over.x - hook.x, over.y - hook.y)).toBeCloseTo(PENDULUM_REACH.max);
    const near = constrainBodyDrag(scene, placed.body, { x: hook.x, y: hook.y + 10 });
    expect(Math.hypot(near.x - hook.x, near.y - hook.y)).toBeCloseTo(PENDULUM_REACH.min);
  });
  it("offers its angle and its length, which move the ball about the hook", () => {
    const placed = createPlacement(empty([]), "pendulum", { x: 500, y: 300 })!;
    if (placed.kind !== "pendulum") return;
    const scene = { ...empty([]), bodies: [placed.body], tethers: [placed.tether] }, id = placed.tether.id;
    expect(scrubberSpecs(scene, id).map(({ kind, value }) => [kind, Math.round(value * 10) / 10])).toEqual([["swing", 30], ["ropeLength", 3]]);
    // The ball hangs from its rope, so it cannot be given a speed.
    expect(scrubberSpecs(scene, placed.body.id).map(({ kind }) => kind)).toEqual(["mass"]);
    const swung = edited(scene, () => writeValue("swing", id, -45)), tether = swung.tethers[0];
    expect(swingOf(swung, tether)).toBeCloseTo(-45);
    const longer = edited(swung, () => writeValue("ropeLength", id, 2)), ball = longer.bodies[0];
    expect(Math.hypot(ball.x - tether.hookX!, ball.y - tether.hookY!)).toBeCloseTo(80);
    expect(swingOf(longer, tether)).toBeCloseTo(-45);
  });
});

describe("the seesaw", () => {
  it("is a level 10 m plank, pivoted in its middle where it is dropped", () => {
    const placed = createPlacement(empty([]), "seesaw", { x: 400, y: 300 })!;
    expect(placed).toMatchObject({ kind: "surface", element: { x: 200, y: 300, length: 400, angleDeg: 0, pivot: .5, mass: 0 } });
    expect(validate({ ...empty([]), surfaces: [placed.kind === "surface" ? placed.element : floor] })).toEqual([]);
  });
  it("offers its starting tilt, as far as its low end resting on its ground, its plank's mass and its pivot, in metres from its left end", () => {
    const plank: Surface = { id: "s1", x: 0, y: 300, length: 400, angleDeg: 0, muS: .5, muK: .4, pivot: .5, mass: 0 }, scene = empty([plank]);
    // A 200-unit arm on a fulcrum 64 high: asin(64 / hypot(200, 8)) - atan(8 / 200).
    const most = (Math.asin(64 / Math.hypot(200, 8)) - Math.atan2(8, 200)) * 180 / Math.PI;
    expect(scrubberSpecs(scene, "s1")).toEqual([
      { kind: "tilt", id: "s1", value: 0, min: -most, max: most },
      { kind: "plankMass", id: "s1", value: 0 }, { kind: "pivot", id: "s1", value: 5, min: .5, max: 9.5 },
      { kind: "muS", id: "s1", value: .5 }, { kind: "muK", id: "s1", value: .4 },
    ]);
    expect(most).toBeCloseTo(16.36, 2);
    expect(edited(scene, () => writeValue("pivot", "s1", 7)).surfaces[0].pivot).toBeCloseTo(.7);
    expect(edited(scene, () => writeValue("plankMass", "s1", 5)).surfaces[0].mass).toBe(5);
  });
  it("tilts about its pivot, which stays put, no further than its low end resting on its ground", () => {
    const plank: Surface = { id: "s1", x: 0, y: 300, length: 400, angleDeg: 0, muS: .5, muK: .4, pivot: .5, mass: 0 }, scene = empty([plank]);
    const tilted = edited(scene, () => writeValue("tilt", "s1", 10)).surfaces[0], pivot = { x: 200, y: 300 };
    expect(tilted.angleDeg).toBe(10);
    // Its pivot is where it was: the plank runs from its start through the pivot.
    expect(tilted.x + 200 * Math.cos(10 * Math.PI / 180)).toBeCloseTo(pivot.x);
    expect(tilted.y - 200 * Math.sin(10 * Math.PI / 180)).toBeCloseTo(pivot.y);
    expect(validate(empty([tilted]))).toEqual([]);
    // Too far: held at the most it may tilt; past that by hand, the scene says so.
    expect(edited(scene, () => writeValue("tilt", "s1", -40)).surfaces[0].angleDeg).toBeCloseTo(-16.36, 2);
    expect(validate(empty([{ ...tilted, angleDeg: 30 }])).map(({ code }) => code)).toEqual(["seesaw_tilt"]);
    // Moving its pivot keeps its tilt, as far as the shorter side then allows.
    const moved = edited(empty([tilted]), () => writeValue("pivot", "s1", 8)).surfaces[0];
    expect(moved.pivot).toBeCloseTo(.8);
    expect(moved.angleDeg).toBeCloseTo(10);
  });
});

describe("dominoes and bricks", () => {
  it("stand on the nearest surface that holds them, as many as it has room for, and nowhere else", () => {
    const wall: Surface = { id: "w", x: 700, y: 400, length: 200, angleDeg: 90, muS: .5, muK: .4 };
    const placed = createPlacement(empty([floor, wall]), "dominoes", { x: 300, y: 380 })!;
    expect(placed).toMatchObject({ kind: "pieces", element: { kind: "dominoes", surfaceId: "s1", count: 6, mass: .1 } });
    expect(placed.kind === "pieces" && placed.element.s).toBeCloseTo(.5);
    expect(createPlacement(empty([floor, wall]), "dominoes", { x: 300, y: 200 })).toBeNull();
    expect(createPlacement(empty([wall]), "bricks", { x: 700, y: 300 })).toBeNull();
    expect(toolIssue(empty([wall]), "bricks")?.code).toBe("pieces_unknown_ref");
    const short = { ...floor, length: 100 }, few = placePieces(empty([short]), "dominoes", { x: 50, y: 390 })!;
    expect(few.count).toBe(mostPieces("dominoes", 100));
    expect(piecesSpan(few).length).toBeLessThanOrEqual(100);
    expect(placePieces(empty(), "bricks", { x: 300, y: 390 })).toMatchObject({ kind: "bricks", count: 3, rows: 4, mass: .5 });
  });
  it("move clear of the blocks and rows beside them, and a fourth row has no room", () => {
    const scene = { ...empty(), bodies: [block("b1", .5)] }, placed = placePieces(scene, "dominoes", { x: 310, y: 390 })!;
    expect(validate({ ...scene, pieces: [placed] })).toEqual([]);
    const rows: Pieces[] = [.15, .5, .85].map((s, index) => ({ id: `d${index}`, kind: "dominoes", surfaceId: "s1", s, count: 2, mass: .1 }));
    expect(toolIssue({ ...empty(), pieces: rows }, "dominoes")).toMatchObject({ code: "too_many_pieces", elementId: "d2" });
    // Grown past the block beside it, a row moves along to stay clear.
    const row: Pieces = { id: "d1", kind: "dominoes", surfaceId: "s1", s: .3, count: 2, mass: .1 };
    const near = { ...empty(), bodies: [block("b1", .5)], pieces: [row] }, grown = edited(near, () => writeValue("count", "d1", 6));
    expect(grown.pieces?.[0].count).toBe(6);
    expect(validate(grown)).toEqual([]);
    // Its right end a hand's breadth short of the block's left face (300 - 28).
    expect(piecesSpot(near, { ...row, count: 6 }, .3) * 600 + piecesSpan({ ...row, count: 6 }).length / 2).toBeCloseTo(300 - 28 - 4);
  });
  it("offer how many (and how high a wall), each piece's mass, within what the surface holds", () => {
    const dominoes: Pieces = { id: "d1", kind: "dominoes", surfaceId: "s1", s: .5, count: 6, mass: .1 }, bricks: Pieces = { id: "w1", kind: "bricks", surfaceId: "s1", s: .2, count: 3, rows: 4, mass: .5 };
    const scene = { ...empty(), pieces: [dominoes, bricks] };
    expect(scrubberSpecs(scene, "d1").map(({ kind, max }) => [kind, max])).toEqual([["count", 12], ["pieceMass", undefined]]);
    expect(scrubberSpecs(scene, "w1").map(({ kind, icon }) => [kind, icon])).toEqual([["count", "along"], ["rows", "up"], ["pieceMass", undefined]]);
    expect(edited(scene, () => writeValue("rows", "w1", 6)).pieces?.[1].rows).toBe(6);
    expect(piecePoses(scene, bricks)).toHaveLength(12);
  });
});

describe("a starting speed", () => {
  it("is offered to a body free to move: along its surface, or across and up in the air", () => {
    const slope = { ...floor, angleDeg: -20 }, scene = { ...empty([slope]), bodies: [block("b1", .5), { ...block("b2", 0), surfaceId: null, x: 100, y: 100 }] };
    expect(scrubberSpecs(scene, "b1").map(({ kind }) => kind)).toEqual(["mass", "speed"]);
    expect(scrubberSpecs(scene, "b2").map(({ kind }) => kind)).toEqual(["mass", "vx", "vy"]);
    const rolling = edited(scene, () => writeValue("speed", "b1", 4)), body = rolling.bodies[0];
    // Down the falling slope: to the right and downward.
    expect(body.vx).toBeCloseTo(4 * Math.cos(20 * Math.PI / 180));
    expect(body.vy).toBeCloseTo(-4 * Math.sin(20 * Math.PI / 180));
    expect(scrubberSpecs(rolling, "b1")[1].value).toBeCloseTo(4);
    expect(edited(scene, () => writeValue("vy", "b2", 6)).bodies[1].vy).toBe(6);
    // Tied to a post, it is held.
    const tied = { ...scene, tethers: [{ id: "t1", bodyId: "b1", end: 0 as const }] };
    expect(canMove(tied, tied.bodies[0])).toBe(false);
    expect(scrubberSpecs(tied, "b1").map(({ kind }) => kind)).toEqual(["mass"]);
  });
});

describe("surfaces brought together", () => {
  it("join end to start within reach, so a ramp runs into a floor", () => {
    const ramp: Surface = { id: "s2", x: 0, y: 0, length: 200, angleDeg: -30, muS: .5, muK: .4 }, scene = empty([floor, ramp]);
    const end = surfaceEnd(ramp), offset = { x: end.x - ramp.x, y: end.y - ramp.y };
    // Its end near the floor's start: it moves so they meet.
    expect(joinSurface(scene, ramp, { x: -offset.x + 6, y: 400 - offset.y - 5 }, 16)).toEqual({ x: -offset.x, y: 400 - offset.y });
    // Its start near the floor's end.
    expect(joinSurface(scene, ramp, { x: 605, y: 396 }, 16)).toEqual(surfaceEnd(floor));
    expect(joinSurface(scene, ramp, { x: 650, y: 396 }, 16)).toEqual({ x: 650, y: 396 });
    // A seesaw joins nothing.
    expect(joinSurface(scene, { ...ramp, angleDeg: 0, pivot: .5 }, { x: 605, y: 396 }, 16)).toEqual({ x: 605, y: 396 });
  });
});
