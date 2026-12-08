import { describe, expect, it } from "vitest";
import { BODY_SIZE, bodyPose, piecePoses, standOf, surfaceEnd } from "../scene/geometry";
import { presets } from "../scene/presets";
import { upgradeScene } from "../scene/validate";
import type { Scene } from "../scene/types";
import type { Analysis } from "./api";
import { endSceneForAnswer, labelsNow, sceneAt } from "./labels";
import { freeBodyOf } from "./freeBody";
import { PHYSICS_FRAME, physicsMotion, physicsRun, physicsSceneAt, playable, playsOut, releaseOpacity } from "./physics";
import { motionAt, travelTime } from "./timeline";

/** Presets 21 to 25: the five setups Describe suggests, laid out as the backend lays out their sketches. */
const [dominoes, pendulum, drop, seesaw, jump] = presets.slice(20, 25);

const answer = (fields: Partial<Analysis> = {}): Analysis => ({ supported: true, forces: [], drive: 0, maxStaticFriction: 0, regime: "moving", acceleration: 0, tension: null, motion: [], hint: "", ...fields });

describe("the physics engine's runs", () => {
  it("plays out what keeps no one acceleration, and leaves the rest to the answer", () => {
    expect([dominoes, pendulum, seesaw, jump].map(playsOut)).toEqual([true, true, true, true]);
    expect(playsOut(drop)).toBe(false);
    expect(physicsRun(drop)).toBeNull();
    // A preset from before (a block on a slope) is not played by the engine.
    expect(physicsRun(presets[0])).toBeNull();
  });

  it("knocks over the whole row of dominoes with the ball that rolls down the ramp, one into the next", () => {
    const run = physicsRun(dominoes)!, start = piecePoses(dominoes, dominoes.pieces![0]);
    expect(run.lead).toBe(dominoes.bodies[0].id);
    expect(start).toHaveLength(8);
    // Each domino tips past 45° after the one before it, down the row.
    const fell = start.map((_, piece) => run.frames.findIndex((frame) => Math.abs(frame.pieces[0][piece].rotationDeg) > 45));
    expect(fell.every((frame) => frame > 0)).toBe(true);
    for (let piece = 1; piece < fell.length; piece++) expect(fell[piece]).toBeGreaterThanOrEqual(fell[piece - 1]);
    // They tip over about where they stood rather than being shoved along the floor; the last one lies flat.
    const end = physicsSceneAt(dominoes, run, run.duration), poses = piecePoses(end, end.pieces![0]);
    poses.forEach((pose, piece) => expect(Math.abs(pose.x - start[piece].x)).toBeLessThan(80));
    expect(Math.abs(poses[7].rotationDeg)).toBeGreaterThan(80);
    // The run ends soon after they have all come to rest, not at its cap.
    expect(run.duration).toBeLessThan(7);
  });

  it("swings a pendulum through two full swings, as long as 2π√(L/g) each", () => {
    const run = physicsRun(pendulum)!, tether = pendulum.tethers[0], bob = pendulum.bodies[0];
    const length = Math.hypot(bob.x - tether.hookX!, bob.y - tether.hookY!) / 40, period = 2 * Math.PI * Math.sqrt(length / pendulum.g);
    expect(run.duration).toBeCloseTo(2 * period, 0);
    // Half a swing on, the bob is out as far on the other side, at the same height.
    const half = physicsSceneAt(pendulum, run, period / 2).bodies[0];
    expect(half.x).toBeCloseTo(2 * tether.hookX! - bob.x, -1);
    expect(half.y).toBeCloseTo(bob.y, -1);
    // Its graphs swing too: x along the arc from under the hook, from +L·30° to -L·30°, and v the same way.
    const start = physicsMotion(pendulum, run, 0), early = physicsMotion(pendulum, run, 0.5);
    expect(start.x).toBeCloseTo(length * Math.PI / 6, 2);
    expect(start.v).toBeCloseTo(0, 5);
    expect(early.v).toBeLessThan(0);
    expect(physicsMotion(pendulum, run, period / 2).x).toBeCloseTo(-length * Math.PI / 6, 1);
    // The stand stays where it stood while the bob swings.
    const frame = physicsSceneAt(pendulum, run, 1.3);
    expect(standOf(frame, frame.tethers[0])).toMatchObject({ postX: standOf(pendulum, tether)!.postX, footY: standOf(pendulum, tether)!.footY });
  });

  it("tips the seesaw down on the heavy block's side until the plank rests on its ground", () => {
    const run = physicsRun(seesaw)!, end = physicsSceneAt(seesaw, run, run.duration), plank = end.surfaces[0];
    // The heavy block A sits on the plank's left end: that end goes down, so the plank rises to the right.
    expect(plank.angleDeg).toBeGreaterThan(14);
    expect(plank.angleDeg).toBeLessThan(17);
    // The block stays on the plank; the light ball rolls down it to the block.
    const [heavy, light] = end.bodies.map((body) => bodyPose(end, body));
    expect(heavy.x).toBeGreaterThan(plank.x + BODY_SIZE / 2 - 4);
    expect(light.x).toBeLessThan(heavy.x + BODY_SIZE + 8);
    expect(run.duration).toBeLessThan(8);
  });

  it("marks a seesaw load's acceleration across the plank, the way the plank carries it", () => {
    const tipping = answer({ motion: [{ bodyId: "b1", directionDeg: 270, acceleration: 6.53 }, { bodyId: "b2", directionDeg: 90, acceleration: 6.53 }], acceleration: 6.53 });
    const markers = labelsNow(seesaw, seesaw, tipping, 1).filter(({ kind }) => kind === "acceleration").map(({ bodyId, marker }) => ({ bodyId, marker: marker! }));
    expect(markers.map(({ bodyId }) => bodyId).sort()).toEqual(["b1", "b2"]);
    for (const { bodyId, marker } of markers) {
      expect(marker.x2).toBeCloseTo(marker.x1, 6);
      // The heavy block's points down, the ball's up.
      expect(Math.sign(marker.y2 - marker.y1)).toBe(bodyId === "b1" ? 1 : -1);
    }
  });

  it("sums a seesaw load's forces along the one way it sets off, as for a hanging block", () => {
    const tipping = answer({
      motion: [{ bodyId: "b1", directionDeg: 270, acceleration: 6.53 }], acceleration: 6.53,
      forces: [{ bodyId: "b1", type: "gravity", magnitude: 98, angleDeg: 270, exertedBy: "earth", regime: null }, { bodyId: "b1", type: "normal", magnitude: 32.7, angleDeg: 90, exertedBy: "s1", regime: null }],
    });
    const view = freeBodyOf(seesaw, tipping, "b1")!;
    expect(view.hanging).toBe(true);
    expect(view.rows).toHaveLength(1);
    expect(view.rows[0].balanced).toBe(true);
  });

  it("leaves a seesaw whose weights balance as it is", () => {
    const balanced = upgradeScene({
      version: 2, g: 9.8, surfaces: [{ id: "s1", x: 0, y: 400, length: 400, angleDeg: 0, muS: 0.5, muK: 0.5, pivot: 0.5, mass: 3 }],
      bodies: [{ id: "b1", label: "A", mass: 2, surfaceId: "s1", s: 0.25, x: 0, y: 0 }, { id: "b2", label: "B", mass: 4, surfaceId: "s1", s: 0.625, x: 0, y: 0 }],
      pulleys: [], ropes: [], appliedForces: [], springs: [],
    })!;
    expect(playsOut(balanced)).toBe(true);
    expect(physicsRun(balanced)).toBeNull();
  });

  it("jumps the car over the gap onto the platform, wheels down, and ends soon after it lands", () => {
    const run = physicsRun(jump)!, platform = jump.surfaces[2], end = physicsSceneAt(jump, run, run.duration).bodies[0];
    expect(end.x).toBeGreaterThan(platform.x + BODY_SIZE);
    expect(end.x).toBeLessThan(surfaceEnd(platform).x);
    // It sits on its wheels on the platform, its centre 28 above it.
    expect(end.y).toBeCloseTo(platform.y - BODY_SIZE / 2, -1);
    expect(Math.abs(end.tiltDeg!)).toBeLessThan(10);
    // In the air between the ramp and the platform, it is above both.
    const ramp = jump.surfaces[1], flying = run.frames.map((frame) => frame.bodies[0]).filter(({ x }) => x > surfaceEnd(ramp).x + 30 && x < platform.x - 30);
    expect(flying.length).toBeGreaterThan(5);
    for (const pose of flying) expect(pose.y).toBeLessThan(platform.y - BODY_SIZE / 2 + 1);
    expect(run.duration).toBeLessThan(4);
    // Its wheels turn as it goes.
    expect(Math.abs(end.turnDeg!)).toBeGreaterThan(360);
  });

  it("is what Analyze plays: the time track, the frames, the graphs and the labels all read it", () => {
    const run = physicsRun(jump)!, rolling = answer({ regime: "static", hint: "It keeps moving to the right at 15.0 m/s." });
    // The car speeds up no way at the release, yet it plays until it has landed.
    expect(travelTime(jump, rolling)).toBe(Math.ceil(run.duration * 100 - 1e-9) / 100);
    expect(sceneAt(jump, rolling, 1 / 2).bodies[0]).toEqual(physicsSceneAt(jump, run, 1).bodies[0]);
    expect(endSceneForAnswer(jump, rolling).bodies[0]).toEqual(physicsSceneAt(jump, run, run.duration).bodies[0]);
    expect(motionAt(jump, rolling, 0).v).toBeCloseTo(15, 1);
    expect(motionAt(jump, rolling, 1).x).toBeGreaterThan(10);
    // The AI's labels stay where the scene was let go, with its `a` but no `v`.
    const swing = answer({ motion: [{ bodyId: "b1", directionDeg: 210, acceleration: 4.9 }], acceleration: 4.9, forces: [{ bodyId: "b1", type: "gravity", magnitude: 19.6, angleDeg: 270, exertedBy: "earth", regime: null }] });
    const frame = physicsSceneAt(pendulum, physicsRun(pendulum)!, 1), labels = labelsNow(frame, pendulum, swing, 1);
    expect(labels.some(({ kind }) => kind === "acceleration")).toBe(true);
    expect(labels.some(({ kind }) => kind === "velocity")).toBe(false);
    expect(labelsNow(pendulum, pendulum, swing, 1)).toEqual(labels);
    // They are drawn full at the release and dim as the run gets under way.
    expect(releaseOpacity(0)).toBe(1);
    expect(releaseOpacity(5)).toBeCloseTo(0.4);
  });

  it("plays a scene the solver cannot explain, with the reason as its line", () => {
    const sliding: Scene = upgradeScene({
      version: 2, g: 9.8, surfaces: [{ id: "s1", x: 0, y: 400, length: 500, angleDeg: 0, muS: 0.3, muK: 0.2 }],
      bodies: [{ id: "b1", label: "A", mass: 1, surfaceId: "s1", s: 0.2, x: 0, y: 0, vx: 3, vy: 0 }], pulleys: [], ropes: [], appliedForces: [], springs: [],
    })!;
    const refused = answer({ supported: false, reason: "The forces on a block that starts out sliding on a rough surface are not worked out yet." });
    const played = playable(sliding, refused);
    expect(played).toMatchObject({ supported: true, forces: [], motion: [] });
    expect(played.hint).toContain("rough surface");
    // Friction stops it after v²/(2·μk·g) = 9/3.92 = 2.3 m.
    const run = physicsRun(sliding)!;
    expect(physicsMotion(sliding, run, run.duration).x).toBeCloseTo(9 / (2 * 0.2 * 9.8), 0);
    expect(run.duration).toBeCloseTo(3 / (0.2 * 9.8), 0);
    // A scene the engine does not play keeps its refusal.
    expect(playable(presets[0], refused)).toBe(refused);
  });
});

describe("two boxes dropped together", () => {
  const falling = answer({ motion: [{ bodyId: "b1", directionDeg: 270, acceleration: 9.8 }, { bodyId: "b2", directionDeg: 270, acceleration: 9.8 }], acceleration: 9.8, hint: "Both boxes land together." });

  it("fall all the way to the ground under them and land together", () => {
    const floor = drop.surfaces[0], height = (floor.y - (drop.bodies[0].y + BODY_SIZE / 2)) / 40;
    expect(height).toBeCloseTo(5, 5);
    // t = √(2h/g), floored to the hundredth the thumb shows.
    expect(travelTime(drop, falling)).toBe(Math.floor(Math.sqrt(2 * height / 9.8) * 100) / 100);
    const end = endSceneForAnswer(drop, falling);
    for (const body of end.bodies) expect(body.y + BODY_SIZE / 2).toBeCloseTo(floor.y, 0);
  });

  it("frame by frame, both at the same height", () => {
    for (const progress of [0.1, 0.25, 0.4]) {
      const [a, b] = sceneAt(drop, falling, progress).bodies;
      expect(a.y).toBeCloseTo(b.y, 6);
    }
    expect(PHYSICS_FRAME).toBeCloseTo(1 / 60);
  });
});
