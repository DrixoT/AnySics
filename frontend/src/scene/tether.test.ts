import { beforeEach, describe, expect, it } from "vitest";
import { BODY_SIZE, TETHER_MIN, bodyPose, constrainBodyDrag, elementBounds, hangingTop, pointOnSurface, postClamp, sceneBounds, tetherGeometry, tetherPoints } from "./geometry";
import { presets } from "./presets";
import { restoreScene, useSceneStore } from "./store";
import type { Scene } from "./types";
import { upgradeScene, validate } from "./validate";
import { canTether, createTether, endNames, tetherEnds, tetherIssue } from "../canvas/tether";
import { nextRopePicks, validRopePick } from "../canvas/ropeBuilder";
import { toolIssue } from "../canvas/placement";

/** A 2 kg block on a smooth 30° slope, tied to a post at its top. */
const slope: Scene = {
  version: 2, g: 9.8,
  surfaces: [{ id: "s1", x: 300, y: 480, length: 500, angleDeg: 30, muS: 0, muK: 0 }],
  bodies: [{ id: "b1", label: "A", mass: 2, surfaceId: "s1", s: .5, x: 0, y: 0 }],
  pulleys: [], ropes: [], appliedForces: [], springs: [],
  tethers: [{ id: "t1", bodyId: "b1", end: 1 }],
};
/** A 1 kg block hanging still from a rope to a hook 60 units above its top. */
const hung: Scene = {
  version: 2, g: 9.8, surfaces: [],
  bodies: [{ id: "b1", label: "A", mass: 1, surfaceId: null, s: 0, x: 400, y: 300 }],
  pulleys: [], ropes: [], appliedForces: [], springs: [],
  tethers: [{ id: "t1", bodyId: "b1", end: "hook", hookY: 300 - BODY_SIZE / 2 - 60 }],
};

describe("a rope to a post", () => {
  it("is preset 20, and opens in a scene saved before it as none", () => {
    expect(presets[19]).toMatchObject({ tethers: [{ id: "t1", bodyId: "b1", end: 1 }] });
    const { tethers, ...old } = structuredClone(slope);
    expect(tethers).toHaveLength(1);
    expect(upgradeScene(old)).toEqual({ ...old, tethers: [], pieces: [] });
    expect(restoreScene(JSON.stringify(old))).toEqual({ ...old, tethers: [], pieces: [] });
  });

  it("checks out as the backend checks it", () => {
    expect(validate(slope)).toEqual([]);
    expect(validate(hung)).toEqual([]);
    const issue = (scene: Scene) => validate(scene).map(({ code }) => code);
    expect(issue({ ...slope, tethers: [{ id: "t1", bodyId: "nope", end: 1 }] })).toEqual(["tether_unknown_ref"]);
    // A post at a surface's end for a block on the surface; a hook for a block in the air.
    expect(issue({ ...slope, tethers: [{ id: "t1", bodyId: "b1", end: "hook", hookY: 10 }] })).toEqual(["tether_unknown_ref"]);
    expect(issue({ ...hung, tethers: [{ id: "t1", bodyId: "b1", end: 0 }] })).toEqual(["tether_unknown_ref"]);
    expect(issue({ ...hung, tethers: [{ ...hung.tethers[0], hookY: 400 }] })).toEqual(["tether_hook"]);
    expect(issue({ ...slope, tethers: [...slope.tethers, { id: "t2", bodyId: "b1", end: 0 }] })).toEqual(["tether_one"]);
    // It takes one of the block's rope places: a hanging block on a pulley rope cannot also hang from a hook.
    const both: Scene = { ...presets[3], tethers: [{ id: "t1", bodyId: presets[3].bodies[0].id, end: "hook", hookY: 0 }] };
    expect(issue(both)).toContain("hanging_two_ropes");
  });

  it("runs from the post at the block's centre height to its near face, or down from the hook to its top", () => {
    const layout = tetherGeometry(slope, slope.tethers[0])!, pose = bodyPose(slope, slope.bodies[0]);
    const top = pointOnSurface(slope.surfaces[0], 1);
    expect(layout.base).toEqual(top);
    expect(layout.length).toBeCloseTo(.5 * 500 - BODY_SIZE / 2);
    expect(Math.hypot(layout.face.x - pose.x, layout.face.y - pose.y)).toBeCloseTo(BODY_SIZE / 2);
    expect(Math.hypot(layout.post.x - top.x, layout.post.y - top.y)).toBeCloseTo(BODY_SIZE / 2);
    const hook = tetherGeometry(hung, hung.tethers[0])!;
    expect([hook.hook, hook.length, hook.face.y]).toEqual([true, 60, 300 - BODY_SIZE / 2]);
    // Bounds reach the post and the hook's bar.
    expect(sceneBounds(hung).minY).toBeLessThan(hung.tethers[0].hookY!);
    expect(elementBounds(slope, "t1")).toMatchObject({ maxX: expect.closeTo(top.x), maxY: expect.closeTo(layout.face.y) });
  });

  it("sags only once its block has come closer than the rope is long, never past the surface", () => {
    const layout = tetherGeometry(slope, slope.tethers[0])!;
    expect(tetherPoints(layout)).toHaveLength(4);
    expect(tetherPoints(layout, layout.length)).toHaveLength(4);
    const sagging = tetherPoints(layout, layout.length + 200), middle = { x: sagging[12], y: sagging[13] };
    const straight = { x: (layout.post.x + layout.face.x) / 2, y: (layout.post.y + layout.face.y) / 2 };
    // Toward the surface (against its normal), by at most a little less than the block's half height.
    const drop = (straight.x - middle.x) * layout.normal.x + (straight.y - middle.y) * layout.normal.y;
    expect(drop).toBeGreaterThan(0);
    expect(drop).toBeLessThanOrEqual(BODY_SIZE / 2);
  });

  it("keeps its block from its post and its hook", () => {
    const body = slope.bodies[0], reach = (BODY_SIZE / 2 + TETHER_MIN) / 500;
    expect(postClamp(slope, body, 1)).toBeCloseTo(1 - reach);
    expect(postClamp(slope, body, .2)).toBe(.2);
    expect(constrainBodyDrag(slope, body, pointOnSurface(slope.surfaces[0], 1)).x).toBeCloseTo(bodyPose(slope, { ...body, s: 1 - reach }).x);
    expect(hangingTop(hung, hung.bodies[0])).toBe(hung.tethers[0].hookY! + TETHER_MIN + BODY_SIZE / 2);
  });
});

describe("tying a block with the rope tool", () => {
  const free: Scene = { ...slope, tethers: [] };

  it("ties the same block picked twice, to the slope's top or a level surface's nearer end", () => {
    expect(nextRopePicks([{ kind: "body", id: "b1" }], { kind: "body", id: "b1" })).toEqual({ picks: [], tie: "b1" });
    expect(validRopePick(free, [{ kind: "body", id: "b1" }], { kind: "body", id: "b1" })).toBe(true);
    expect(tetherEnds(free, free.bodies[0])).toEqual([1, 0]);
    expect(createTether(free, free.bodies[0])).toMatchObject({ bodyId: "b1", end: 1 });
    const level: Scene = { ...free, surfaces: [{ ...free.surfaces[0], angleDeg: 0 }], bodies: [{ ...free.bodies[0], s: .3 }] };
    expect(tetherEnds(level, level.bodies[0])).toEqual([0, 1]);
    // A wall: its top.
    const wall: Scene = { ...free, surfaces: [{ ...free.surfaces[0], angleDeg: 90 }] };
    expect(tetherEnds(wall, wall.bodies[0])[0]).toBe(1);
    expect(endNames(level.surfaces[0])).toEqual(["Left", "Right"]);
    expect(endNames(free.surfaces[0])).toEqual(["Bottom", "Top"]);
  });

  it("hangs a block in the air from a hook 1.5 m above it", () => {
    const air: Scene = { ...hung, tethers: [] }, tether = createTether(air, air.bodies[0])!;
    expect(tether).toMatchObject({ end: "hook", hookY: 300 - BODY_SIZE / 2 - 60 });
    expect(validate({ ...air, tethers: [tether] })).toEqual([]);
  });

  it("skips an end with a block or a pulley in the way, or with no room, and says why when none is left", () => {
    const blocked: Scene = { ...free, bodies: [...free.bodies, { id: "b2", label: "B", mass: 1, surfaceId: "s1", s: .8, x: 0, y: 0 }] };
    expect(tetherEnds(blocked, blocked.bodies[0])).toEqual([0]);
    const wheel: Scene = { ...blocked, pulleys: [{ id: "p1", ...pointOnSurface(free.surfaces[0], 0) }] };
    expect(tetherEnds(wheel, wheel.bodies[0])).toEqual([]);
    expect(canTether(wheel, wheel.bodies[0])).toBe(false);
    expect(tetherIssue(wheel, wheel.bodies[0]).code).toBe("tether_end");
    const flush: Scene = { ...free, bodies: [{ ...free.bodies[0], s: 1 - BODY_SIZE / 2 / 500 }] };
    expect(tetherEnds(flush, flush.bodies[0])).toEqual([0]);
    // Once per block, and it takes one of the block's rope places.
    expect(tetherIssue(slope, slope.bodies[0]).code).toBe("tether_one");
    const atwood = presets[3];
    expect(tetherIssue(atwood, atwood.bodies[0]).code).toBe("hanging_two_ropes");
    expect(validRopePick(atwood, [{ kind: "body", id: atwood.bodies[0].id }], { kind: "body", id: atwood.bodies[0].id })).toBe(false);
  });

  it("counts a rope to a post as one of its block's two ropes", () => {
    const table = presets[2], body = table.bodies.find(({ surfaceId }) => surfaceId)!, end = tetherEnds(table, body)[0];
    expect(end).toBeDefined();
    const tied: Scene = { ...table, ropes: [], tethers: [{ id: "t1", bodyId: body.id, end: end! }] };
    expect(validRopePick(tied, [], { kind: "body", id: body.id })).toBe(true);
    const full: Scene = { ...table, tethers: tied.tethers, ropes: [...table.ropes, { id: "r9", fromBodyId: body.id, toBodyId: table.bodies[1].id, pulleyId: null }] };
    expect(validRopePick(full, [], { kind: "body", id: body.id })).toBe(false);
    expect(toolIssue(free, "rope", [{ kind: "body", id: "b1" }])).toBeNull();
  });
});

describe("the store", () => {
  beforeEach(() => useSceneStore.getState().loadScene(slope));

  it("adds, moves and removes a rope to a post as one element", () => {
    useSceneStore.getState().update("t1", { end: 0 });
    expect(useSceneStore.getState().scene.tethers[0].end).toBe(0);
    useSceneStore.getState().remove("t1");
    expect(useSceneStore.getState().scene.tethers).toEqual([]);
    useSceneStore.getState().add("tether", slope.tethers[0]);
    expect(useSceneStore.getState().selectionId).toBe("t1");
  });

  it("takes the rope away with its block, or with the surface its block leaves", () => {
    useSceneStore.getState().remove("b1");
    expect(useSceneStore.getState().scene.tethers).toEqual([]);
    useSceneStore.getState().loadScene(slope);
    useSceneStore.getState().remove("s1");
    expect(useSceneStore.getState().scene.tethers).toEqual([]);
    expect(validate(useSceneStore.getState().scene)).toEqual([]);
  });
});
