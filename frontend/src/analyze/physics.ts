import { Box, Circle, Edge, Polygon, RevoluteJoint, RopeJoint, Vec2, WheelJoint, World, type Body as PlanckBody, type Contact } from "planck";
import { BODY_SIZE, CAR_CABIN, CAR_CHASSIS, CAR_WHEELS, PX_PER_METRE, ROLL_FACTOR, bodyPose, cliffDepth, fulcrumOf, isCar, isPendulum, isRound, isSeesaw, isWall, piecePoses, sceneBounds, slopeUnit, standOf, supportSurface, surfaceEnd, surfaceNormal, tetherGeometry } from "../scene/geometry";
import { PLANK, isMoving, pieceSize } from "../scene/validate";
import type { Body, Scene, Surface } from "../scene/types";
import type { Analysis } from "./api";
import { withSpringMotion } from "./oscillation";
import { buoyancy, dragTerms, inFluid } from "../scene/fluids";

/**
 * Analyze plays out with a rigid-body physics engine (planck.js, a port of Box2D) what keeps no one acceleration for
 * long: dominoes and bricks knocked over, a pendulum swinging, a seesaw tipping, a car jumping a gap, any body that
 * starts with a speed. The run is worked out once, in metres with y up at a fixed step, and kept as frames 1/60 s apart
 * that the canvas, the time track and the graphs all read. In a fluid every body is buoyed up and dragged back at each
 * step (a seesaw's plank, dominoes and bricks are left out, as the solver leaves them out).
 */

/** Seconds between kept frames, and engine steps in each. */
export const PHYSICS_FRAME = 1 / 60;
const SUBSTEPS = 2;
/** The longest a run plays, in seconds; a pendulum, which never comes to rest, plays two full swings up to its own cap. */
const RUN_CAP = 8, PENDULUM_CAP = 12;
/**
 * How long everything must stay still to end a run, and how long a run goes on once a car lands from a jump or the
 * dominoes and bricks knocked over have all come to rest (a ball rolling on then would roll on for a long time), in seconds.
 */
const SETTLE = 0.3, LANDED = 0.6;
/**
 * The AI's arrows and labels are worked out for the instant the scene is let go, so they stay drawn where it was let go
 * from: full strength at t = 0, dimming to RELEASE_DIM over the first RELEASE_FADE seconds as the run gets under way.
 */
export const RELEASE_FADE = 0.4, RELEASE_DIM = 0.4;
/** How strongly the release arrows and labels are drawn `t` seconds into a run. */
export const releaseOpacity = (t: number) => Math.max(RELEASE_DIM, 1 - (1 - RELEASE_DIM) * Math.max(0, t) / RELEASE_FADE);
/** Equal-time steps a run is sampled in for its dots, its time track's ticks and its graph's dots. */
export const RUN_STEPS = 16;

const M = PX_PER_METRE, RADIUS = BODY_SIZE / 2 / M;
const metres = (point: { x: number; y: number }) => new Vec2(point.x / M, -point.y / M);
const units = (point: { x: number; y: number }) => ({ x: point.x * M, y: -point.y * M });

type Fixture = { kind: "surface"; muS: number; muK: number } | { kind: "body"; id: string; base?: string; muS?: number; muK?: number } | { kind: "wheel" } | { kind: "piece" };
type Pose = { x: number; y: number; rotationDeg: number };
/** One body as the engine left it: where (world units), its turn and its wheels' or roll's turn (degrees clockwise on screen), and its velocity in m/s. */
type BodyState = Pose & { turnDeg: number; vx: number; vy: number };
export type PhysicsFrame = { bodies: BodyState[]; pieces: Pose[][]; planks: { x: number; y: number; angleDeg: number }[] };
export type PhysicsRun = {
  frames: PhysicsFrame[];
  /** Seconds the run lasts. */
  duration: number;
  /** Bodies that move during the run, by id; `lead` is the one that goes furthest. */
  movers: string[];
  lead: string | null;
  /** Each body's path length so far at each frame, in metres, by frame then body. */
  travelled: number[][];
};

/** Whether the scene holds what Analyze plays out with the physics engine (see `has_extras` in the backend). */
export function playsOut(scene: Scene) {
  return (scene.pieces?.length ?? 0) > 0 || scene.surfaces.some(isSeesaw) || scene.bodies.some((body) => isCar(body) || isMoving(body)) || scene.tethers.some(isPendulum);
}

/**
 * The answer to play. A scene the physics engine plays out is played even where the solver could not work out its forces
 * (a block let go sliding on a rough floor, a push on a seesaw): with no arrows, and the reason as its line. A car or
 * block let go moving on a spring plays as a spring run even when its forces balance at the start (`withSpringMotion`).
 */
export function playable(scene: Scene, answer: Analysis): Analysis {
  if (answer.supported) return withSpringMotion(scene, answer);
  if (!physicsRun(scene)) return answer;
  const reason = answer.reason?.trim() || "The forces here are not worked out yet.";
  return { ...answer, supported: true, forces: [], motion: [], drive: 0, maxStaticFriction: 0, regime: "moving", acceleration: 0, tension: null, hint: `${reason} It plays out here all the same.` };
}

const runs = new WeakMap<Scene, PhysicsRun | null>();
/**
 * The scene played out by the physics engine, or null when the scene is not one it plays (see `playsOut`), holds what it
 * does not model (ropes between blocks, springs), or nothing in it moves. Worked out once per scene.
 */
export function physicsRun(scene: Scene): PhysicsRun | null {
  if (!runs.has(scene)) runs.set(scene, playsOut(scene) && !scene.ropes.length && !scene.springs.length ? simulate(scene) : null);
  return runs.get(scene)!;
}

/**
 * How well dominoes and bricks grip what they stand on and what pushes them. A body hits a domino about halfway up,
 * which in a flat world shoves it along about as much as it tips it; gripping the ground, it tips over into the next,
 * as a row of dominoes does.
 */
const PIECE_GRIP = 0.8;

/** The friction a contact gives: a surface's static μ while nothing slips there and its kinetic μ once it does; a wheel grips, and so do dominoes and bricks. */
function friction(contact: Contact) {
  const a = contact.getFixtureA().getUserData() as Fixture | undefined, b = contact.getFixtureB().getUserData() as Fixture | undefined;
  if (a?.kind === "wheel" || b?.kind === "wheel") return contact.setFriction(0.9);
  if ((a?.kind === "piece") !== (b?.kind === "piece")) return contact.setFriction(PIECE_GRIP);
  const surface = a?.kind === "surface" ? a : b?.kind === "surface" ? b : null;
  // A block on another rubs on it with the pair's own μ.
  const stacked = a?.kind === "body" && b?.kind === "body" ? [a, b].find((item) => item.base && item.base === (item === a ? b : a).id) : undefined;
  const pair = surface ?? (stacked && { muS: stacked.muS ?? 0, muK: stacked.muK ?? 0 });
  if (!pair) return contact.setFriction(0.5);
  const manifold = contact.getWorldManifold(null);
  let slip = 0;
  if (manifold && manifold.pointCount > 0) {
    const point = manifold.points[0], tangent = { x: -manifold.normal.y, y: manifold.normal.x };
    const va = contact.getFixtureA().getBody().getLinearVelocityFromWorldPoint(point), vb = contact.getFixtureB().getBody().getLinearVelocityFromWorldPoint(point);
    slip = Math.abs((vb.x - va.x) * tangent.x + (vb.y - va.y) * tangent.y);
  }
  contact.setFriction(slip > 0.02 ? pair.muK : pair.muS);
}

type Point = { x: number; y: number };
/** The radius (world units) of the curve the engine rounds a valley between two joined surfaces with, so what runs through it is turned smoothly. */
const VALLEY = 120;

/**
 * Where two joined surfaces meet in a valley (the second turns up from the first), the engine rounds the corner with an
 * arc VALLEY in radius that touches both, as a road's dip is rounded: a car or a ball then turns through it instead of
 * being kicked by it. Each surface's line is cut back to where the arc meets it. The drawing keeps the sharp corner.
 */
function valleys(scene: Scene) {
  const fixed = scene.surfaces.filter((surface) => !isSeesaw(surface) && !isWall(surface)), cut = new Map<string, { start?: Point; end?: Point }>(), arcs: { points: Point[]; first: Surface }[] = [];
  for (const first of fixed) for (const second of fixed) {
    const corner = surfaceEnd(first), turn = second.angleDeg - first.angleDeg;
    if (first === second || Math.hypot(second.x - corner.x, second.y - corner.y) > 2 || turn <= 1) continue;
    const half = turn / 2 * Math.PI / 180, reach = Math.min(VALLEY * Math.tan(half), 0.4 * first.length, 0.4 * second.length), radius = reach / Math.tan(half);
    const a = slopeUnit(first), b = slopeUnit(second), into = { x: corner.x - a.x * reach, y: corner.y - a.y * reach }, out = { x: corner.x + b.x * reach, y: corner.y + b.y * reach };
    // The arc's centre lies above the corner, on the side the surfaces' normals point to.
    const normal = surfaceNormal(first), centre = { x: into.x + normal.x * radius, y: into.y + normal.y * radius };
    const from = Math.atan2(into.y - centre.y, into.x - centre.x), to = Math.atan2(out.y - centre.y, out.x - centre.x), steps = 8;
    let sweep = to - from;
    while (sweep > Math.PI) sweep -= 2 * Math.PI;
    while (sweep < -Math.PI) sweep += 2 * Math.PI;
    arcs.push({ first, points: Array.from({ length: steps + 1 }, (_, index) => ({ x: centre.x + Math.cos(from + sweep * index / steps) * radius, y: centre.y + Math.sin(from + sweep * index / steps) * radius })) });
    cut.set(first.id, { ...cut.get(first.id), end: into });
    cut.set(second.id, { ...cut.get(second.id), start: out });
  }
  return { cut, arcs };
}

/** The edges a fixed surface gives the engine: its line, the upright side of a slope's wedge, and the sides of the ground under a landing across a gap. */
function surfaceEdges(scene: Scene, surface: Surface, cut: { start?: Point; end?: Point } = {}) {
  const start = { x: surface.x, y: surface.y }, end = surfaceEnd(surface), edges: [Point, Point][] = [[cut.start ?? start, cut.end ?? end]];
  if (isWall(surface)) return edges;
  // A wedge's base lies on the ground under it, so it is left out: an edge along another catches what slides over its end.
  if (surface.angleDeg > 0) edges.push([end, { x: end.x, y: start.y }]);
  if (surface.angleDeg < 0) edges.push([start, { x: start.x, y: end.y }]);
  const cliff = cliffDepth(scene, surface);
  if (cliff > 0) edges.push([start, { x: start.x, y: start.y + cliff }], [end, { x: end.x, y: start.y + cliff }]);
  return edges;
}

function simulate(scene: Scene): PhysicsRun | null {
  const world = new World({ gravity: new Vec2(0, -scene.g) }), ground = world.createBody();
  // What a joint holds turns about a pin of its own, so it still runs into the ground's surfaces (bodies joined never touch).
  const pin = (point: Point) => world.createBody({ position: metres(point) });
  world.on("pre-solve", friction);
  const { cut, arcs } = valleys(scene);
  for (const surface of scene.surfaces) {
    if (isSeesaw(surface)) continue;
    const userData: Fixture = { kind: "surface", muS: surface.muS, muK: surface.muK };
    for (const [a, b] of surfaceEdges(scene, surface, cut.get(surface.id))) ground.createFixture({ shape: new Edge(metres(a), metres(b)), friction: surface.muS, userData });
  }
  // A valley's arc rubs as its first surface does.
  for (const { points, first } of arcs) {
    const userData: Fixture = { kind: "surface", muS: first.muS, muK: first.muK };
    for (let index = 0; index + 1 < points.length; index++) ground.createFixture({ shape: new Edge(metres(points[index]), metres(points[index + 1])), friction: first.muS, userData });
  }

  // A seesaw: a plank turning on a pin at its pivot, over a fulcrum it never touches, above a ground its ends come down on.
  const planks = scene.surfaces.map((surface) => {
    const fulcrum = fulcrumOf(surface);
    if (!fulcrum) return null;
    const base: Fixture = { kind: "surface", muS: .6, muK: .5 };
    ground.createFixture({ shape: new Edge(metres({ x: fulcrum.ground.from, y: fulcrum.groundY }), metres({ x: fulcrum.ground.to, y: fulcrum.groundY })), userData: base });
    ground.createFixture({ shape: new Polygon([fulcrum.apex, { x: fulcrum.apex.x - fulcrum.half, y: fulcrum.groundY }, { x: fulcrum.apex.x + fulcrum.half, y: fulcrum.groundY }].map(metres)), filterGroupIndex: -1, userData: base });
    const length = surface.length / M, thick = PLANK / M, up = surfaceNormal(surface), mid = { x: (surface.x + surfaceEnd(surface).x) / 2, y: (surface.y + surfaceEnd(surface).y) / 2 };
    const plank = world.createBody({ type: "dynamic", position: metres({ x: mid.x - up.x * PLANK / 2, y: mid.y - up.y * PLANK / 2 }), angle: surface.angleDeg * Math.PI / 180 });
    // A plank far lighter than what it carries would leave the engine's sums to jolt its load off: it weighs at least a tenth of that load.
    const load = scene.bodies.filter(({ surfaceId }) => surfaceId === surface.id).reduce((sum, { mass }) => sum + mass, 0);
    plank.createFixture({ shape: new Box(length / 2, thick / 2), density: Math.max(surface.mass ?? 0, 0.1 * load, 0.1) / (length * thick), filterGroupIndex: -1, userData: { kind: "surface", muS: surface.muS, muK: surface.muK } satisfies Fixture });
    world.createJoint(new RevoluteJoint({}, pin(fulcrum.pivot), plank, metres(fulcrum.pivot)));
    return { plank, length, thick };
  });

  const wheelsOf = new Map<string, PlanckBody[]>(), pushes: { body: PlanckBody; force: Vec2 }[] = [];
  const items = scene.bodies.map((body) => {
    const pose = bodyPose(scene, body), angle = -pose.rotationDeg * Math.PI / 180, moving = isMoving(body);
    const item = world.createBody({ type: "dynamic", position: metres(pose), angle, bullet: moving || isCar(body) });
    const userData: Fixture = { kind: "body", id: body.id, ...(body.onBodyId ? { base: body.onBodyId, muS: body.muS ?? 0, muK: body.muK ?? 0 } : {}) };
    const velocity = new Vec2(body.vx ?? 0, body.vy ?? 0), surface = supportSurface(scene, body);
    // Along its surface, in metres with y up: a body rolling with a speed turns as fast as it rolls.
    const along = surface ? (() => { const unit = slopeUnit(surface); return velocity.x * unit.x - velocity.y * unit.y; })() : 0;
    if (isRound(body)) {
      item.createFixture({ shape: new Circle(RADIUS), density: 1, userData });
      item.setMassData({ mass: body.mass, center: new Vec2(0, 0), I: ROLL_FACTOR[body.shape as keyof typeof ROLL_FACTOR] * body.mass * RADIUS * RADIUS });
      if (surface) item.setAngularVelocity(-along / RADIUS);
    } else if (isCar(body)) {
      // The chassis and cabin carry 90% of the mass; each wheel 5%, free to turn on its axle.
      const facing = (body.vx ?? 0) < 0 ? -1 : 1, half = (CAR_CHASSIS.bottom - CAR_CHASSIS.top) / 2 / M;
      const chassis = new Box(RADIUS, half, new Vec2(0, -(CAR_CHASSIS.top + CAR_CHASSIS.bottom) / 2 / M)), cabin = new Polygon(Array.from({ length: 4 }, (_, index) => new Vec2(CAR_CABIN[index * 2] * facing / M, -CAR_CABIN[index * 2 + 1] / M)));
      const cabinArea = Math.abs(CAR_CABIN.reduce((sum, _, index) => index % 2 ? sum : sum + CAR_CABIN[index] * CAR_CABIN[(index + 3) % 8] - CAR_CABIN[(index + 2) % 8] * CAR_CABIN[index + 1], 0)) / 2 / M / M;
      const density = 0.9 * body.mass / (2 * RADIUS * 2 * half + cabinArea);
      item.createFixture({ shape: chassis, density, userData });
      item.createFixture({ shape: cabin, density, userData });
      const turn = pose.rotationDeg * Math.PI / 180, radius = CAR_WHEELS.radius / M;
      wheelsOf.set(body.id, [-1, 1].map((side) => {
        const local = { x: side * CAR_WHEELS.x, y: CAR_WHEELS.y }, centre = { x: pose.x + local.x * Math.cos(turn) - local.y * Math.sin(turn), y: pose.y + local.x * Math.sin(turn) + local.y * Math.cos(turn) };
        const wheel = world.createBody({ type: "dynamic", position: metres(centre), angle, bullet: true });
        wheel.createFixture({ shape: new Circle(radius), density: 0.05 * body.mass / (Math.PI * radius * radius), userData: { kind: "wheel" } satisfies Fixture });
        // On a stiff spring, as a car's suspension: it takes the jolt of a ramp or a landing that would throw a rigid car.
        world.createJoint(new WheelJoint({ frequencyHz: 6, dampingRatio: 0.8 }, item, wheel, wheel.getPosition(), new Vec2(-Math.sin(angle), Math.cos(angle))));
        wheel.setLinearVelocity(velocity);
        wheel.setAngularVelocity(-(velocity.x * Math.cos(angle) + velocity.y * Math.sin(angle)) / radius);
        return wheel;
      }));
    } else item.createFixture({ shape: new Box(RADIUS, RADIUS), density: body.mass / (4 * RADIUS * RADIUS), userData });
    item.setLinearVelocity(velocity);
    for (const force of scene.appliedForces.filter(({ bodyId }) => bodyId === body.id)) pushes.push({ body: item, force: new Vec2(force.magnitude * Math.cos(force.angleDeg * Math.PI / 180), force.magnitude * Math.sin(force.angleDeg * Math.PI / 180)) });
    return item;
  });
  const byId = new Map(scene.bodies.map((body, index) => [body.id, items[index]]));
  // The fluid's push up on each body and its drag terms (see scene/fluids.ts).
  const fluid = inFluid(scene) ? scene.bodies.map((body, index) => ({ item: items[index], lift: buoyancy(scene, body), mass: body.mass, ...dragTerms(scene, body) })) : [];

  // A pendulum's rope holds its block at its length from the hook, so the block turns about the hook as one piece.
  // A rope to a post or to a hook above only pulls: it never lets its block get further than its length away.
  for (const tether of scene.tethers) {
    const item = byId.get(tether.bodyId), layout = tetherGeometry(scene, tether);
    if (!item || !layout) continue;
    if (isPendulum(tether)) { const hook = { x: tether.hookX!, y: tether.hookY! }; world.createJoint(new RevoluteJoint({}, pin(hook), item, metres(hook))); continue; }
    world.createJoint(new RopeJoint({ bodyA: pin(layout.post), bodyB: item, localAnchorA: new Vec2(0, 0), localAnchorB: item.getLocalPoint(metres(layout.face)), maxLength: Math.max(0.01, layout.length / M) }));
  }

  const pieceItems = (scene.pieces ?? []).map((pieces) => {
    const size = pieceSize(pieces), width = size.width / M, height = size.height / M;
    return piecePoses(scene, pieces).map((pose) => {
      const item = world.createBody({ type: "dynamic", position: metres(pose), angle: -pose.rotationDeg * Math.PI / 180 });
      item.createFixture({ shape: new Box(width / 2, height / 2), density: pieces.mass / (width * height), userData: { kind: "piece" } satisfies Fixture });
      return item;
    });
  });

  // Where the scene ends: past this, a body has left the view for good.
  const bounds = sceneBounds(scene), leftAt = { minX: bounds.minX - 800, maxX: bounds.maxX + 800, minY: bounds.minY - 800, maxY: bounds.maxY + 600 };
  const startAngles = items.map((item, index) => (wheelsOf.get(scene.bodies[index].id)?.[0] ?? item).getAngle());
  const record = (): PhysicsFrame => ({
    bodies: items.map((item, index) => {
      const at = units(item.getPosition()), velocity = item.getLinearVelocity(), body = scene.bodies[index], wheel = wheelsOf.get(body.id)?.[0];
      const turned = -((wheel ?? item).getAngle() - startAngles[index]) * 180 / Math.PI;
      return { x: at.x, y: at.y, rotationDeg: isRound(body) ? 0 : -item.getAngle() * 180 / Math.PI, turnDeg: turned, vx: velocity.x, vy: velocity.y };
    }),
    pieces: pieceItems.map((list) => list.map((item) => ({ ...units(item.getPosition()), rotationDeg: -item.getAngle() * 180 / Math.PI }))),
    planks: scene.surfaces.map((surface, index) => {
      const plank = planks[index];
      if (!plank) return { x: surface.x, y: surface.y, angleDeg: surface.angleDeg };
      const start = units(plank.plank.getWorldPoint(new Vec2(-plank.length / 2, plank.thick / 2)));
      return { ...start, angleDeg: plank.plank.getAngle() * 180 / Math.PI };
    }),
  });

  const frames = [record()], tracked = [...items, ...pieceItems.flat(), ...planks.flatMap((plank) => plank ? [plank.plank] : [])], gone = new Set<PlanckBody>();
  const bob = scene.tethers.filter(isPendulum).map(({ bodyId }) => byId.get(bodyId)).find(Boolean);
  const cars = scene.bodies.filter(isCar).map((body) => ({ wheels: wheelsOf.get(body.id)!, flying: 0, landed: null as number | null }));
  const touching = (item: PlanckBody) => { for (let edge = item.getContactList(); edge; edge = edge.next) if (edge.contact.isTouching()) return true; return false; };
  const resting = (item: PlanckBody) => gone.has(item) || !item.isAwake() || (item.getLinearVelocity().length() < 0.05 && Math.abs(item.getAngularVelocity()) < 0.15);
  // Dominoes and bricks: once some have been knocked, how long all have lain still, and when the run then ends.
  const pieceList = pieceItems.flat(), pieceStart = pieceList.map((item) => ({ at: item.getPosition().clone(), angle: item.getAngle() }));
  let knocked = false, calm = 0, calmEnd: number | null = null;
  let turns = 0, sign = 0, still = 0, end = 0;
  for (let index = 1; ; index++) {
    for (let step = 0; step < SUBSTEPS; step++) {
      for (const { body, force } of pushes) body.applyForceToCenter(force, true);
      // The drag b v + c v² against the velocity, taken implicitly (v / (1 + k dt), k = (b + c v)/m), so a thick fluid
      // slows a light body to its terminal speed without overshooting, however short its time constant.
      for (const { item, lift, mass, b, c } of fluid) {
        const velocity = item.getLinearVelocity(), speed = velocity.length(), k = (b + c * speed) / mass, hold = mass * k / (1 + k * PHYSICS_FRAME / SUBSTEPS);
        item.applyForceToCenter(new Vec2(-hold * velocity.x, lift - hold * velocity.y), true);
      }
      world.step(PHYSICS_FRAME / SUBSTEPS, 10, 8);
    }
    frames.push(record());
    const t = index * PHYSICS_FRAME;
    for (const item of tracked) {
      const at = units(item.getPosition());
      if (at.y > leftAt.maxY || at.y < leftAt.minY || at.x < leftAt.minX || at.x > leftAt.maxX) gone.add(item);
    }
    if (bob) {
      // A pendulum turns back at each end of its swing: four turns are two full swings.
      const spin = bob.getAngularVelocity(), now = Math.abs(spin) < 1e-6 ? 0 : Math.sign(spin);
      if (now && sign && now !== sign) turns++;
      if (now) sign = now;
      // In a thick fluid the swing dies away, or creeps down without ever swinging back: once it hangs still, the run ends.
      still = fluid.length && resting(bob) ? still + PHYSICS_FRAME : 0;
      if (turns >= 4 || t >= PENDULUM_CAP || still >= SETTLE) { end = t; break; }
      continue;
    }
    // A car that has flown for a moment and comes down on its wheels runs on a little, then the run ends.
    for (const car of cars) {
      if (car.landed !== null) continue;
      if (car.wheels.some(touching)) { if (car.flying >= 0.2) car.landed = t; car.flying = 0; } else car.flying += PHYSICS_FRAME;
    }
    still = tracked.every(resting) ? still + PHYSICS_FRAME : 0;
    if (pieceList.length && calmEnd === null) {
      knocked ||= pieceList.some((item, index) => Vec2.distance(item.getPosition(), pieceStart[index].at) > 0.1 || Math.abs(item.getAngle() - pieceStart[index].angle) > 0.2);
      calm = knocked && pieceList.every(resting) ? calm + PHYSICS_FRAME : 0;
      if (calm >= SETTLE) calmEnd = t + LANDED;
    }
    if (still >= SETTLE || cars.some((car) => car.landed !== null && t >= car.landed + LANDED) || (calmEnd !== null && t >= calmEnd) || items.every((item) => gone.has(item)) && pieceItems.every((list) => list.every((item) => gone.has(item) || !item.isAwake())) || t >= RUN_CAP) { end = t; break; }
  }

  // Path lengths, to tell what moved and to read distance and speed off the run.
  const travelled = frames.map(() => scene.bodies.map(() => 0));
  for (let index = 1; index < frames.length; index++) scene.bodies.forEach((_, body) => {
    const before = frames[index - 1].bodies[body], now = frames[index].bodies[body];
    travelled[index][body] = travelled[index - 1][body] + Math.hypot(now.x - before.x, now.y - before.y) / M;
  });
  const last = travelled[travelled.length - 1], movers = scene.bodies.filter((_, index) => last[index] > 0.25).map(({ id }) => id);
  const shifted = (from: Pose, to: Pose) => Math.hypot(to.x - from.x, to.y - from.y) > 1 || Math.abs(to.rotationDeg - from.rotationDeg) > 1;
  const first = frames[0], final = frames[frames.length - 1];
  const moved = movers.length > 0 || first.pieces.some((list, index) => list.some((pose, piece) => shifted(pose, final.pieces[index][piece]))) || first.planks.some((plank, index) => Math.abs(final.planks[index].angleDeg - plank.angleDeg) > 0.5);
  if (!moved) return null;
  const lead = scene.bodies.reduce<{ id: string | null; far: number }>((best, body, index) => last[index] > best.far ? { id: body.id, far: last[index] } : best, { id: null, far: 0.25 }).id;
  return { frames, duration: end, movers, lead, travelled };
}

const lerp = (a: number, b: number, u: number) => a + (b - a) * u;
/** The frames either side of `t` seconds and how far between them it falls. */
function between(run: PhysicsRun, t: number) {
  const at = Math.max(0, Math.min(run.duration, t)) / PHYSICS_FRAME, index = Math.min(run.frames.length - 1, Math.floor(at));
  return { index, next: Math.min(run.frames.length - 1, index + 1), u: Math.min(1, at - index) };
}

/**
 * The scene `t` seconds into the run: every body where the engine has it (in the air, turned as it turned; a block tied
 * to a post stays on its surface, slid along it), a seesaw's plank turned about its pivot, each domino or brick where it
 * is knocked, and a pendulum's stand where it stood.
 */
export function physicsSceneAt(scene: Scene, run: PhysicsRun, t: number): Scene {
  const { index, next, u } = between(run, t), from = run.frames[index], to = run.frames[next];
  const pose = <T extends Pose>(a: T, b: T) => ({ x: lerp(a.x, b.x, u), y: lerp(a.y, b.y, u), rotationDeg: lerp(a.rotationDeg, b.rotationDeg, u) });
  const posted = new Set(scene.tethers.filter((tether) => tether.end !== "hook").map(({ bodyId }) => bodyId));
  const bodies = scene.bodies.map((body, number): Body => {
    const a = from.bodies[number], b = to.bodies[number], at = pose(a, b), turnDeg = lerp(a.turnDeg, b.turnDeg, u);
    const surface = posted.has(body.id) ? scene.surfaces.find(({ id }) => id === body.surfaceId) : undefined;
    if (surface) {
      const unit = slopeUnit(surface), normal = surfaceNormal(surface), x = at.x - normal.x * BODY_SIZE / 2 - surface.x, y = at.y - normal.y * BODY_SIZE / 2 - surface.y;
      return { ...body, s: Math.max(0, Math.min(1, (x * unit.x + y * unit.y) / surface.length)) };
    }
    return { ...body, surfaceId: null, onBodyId: null, x: at.x, y: at.y, tiltDeg: at.rotationDeg, ...(isRound(body) || isCar(body) ? { turnDeg } : {}) };
  });
  const surfaces = scene.surfaces.map((surface, number) => {
    if (!isSeesaw(surface)) return surface;
    const a = from.planks[number], b = to.planks[number];
    return { ...surface, x: lerp(a.x, b.x, u), y: lerp(a.y, b.y, u), angleDeg: lerp(a.angleDeg, b.angleDeg, u) };
  });
  const pieces = (scene.pieces ?? []).map((item, number) => ({ ...item, poses: from.pieces[number].map((a, piece) => pose(a, to.pieces[number][piece])) }));
  const tethers = scene.tethers.map((tether) => { const stand = standOf(scene, tether); return stand ? { ...tether, standAt: { postX: stand.postX, footY: stand.footY } } : tether; });
  return { ...scene, bodies, surfaces, pieces, tethers };
}

/**
 * How far a body has gone along its path (metres) and how fast it goes (m/s) at `t`: the lead body's unless `bodyId`
 * names one. A pendulum's is instead its place along its arc from straight under the hook (to the right positive) and
 * its speed the same way, so its graphs swing as it does.
 */
export function physicsMotion(scene: Scene, run: PhysicsRun, t: number, bodyId?: string) {
  const number = Math.max(0, scene.bodies.findIndex(({ id }) => id === (bodyId ?? run.lead)));
  const { index, next, u } = between(run, t), a = run.frames[index].bodies[number], b = run.frames[next].bodies[number];
  if (!a || !b) return { x: 0, v: 0 };
  const vx = lerp(a.vx, b.vx, u), vy = lerp(a.vy, b.vy, u), swing = scene.tethers.find((tether) => tether.bodyId === scene.bodies[number].id && isPendulum(tether));
  if (swing) {
    const dx = lerp(a.x, b.x, u) - swing.hookX!, dy = lerp(a.y, b.y, u) - swing.hookY!, angle = Math.atan2(dx, dy);
    return { x: Math.hypot(dx, dy) / M * angle, v: vx * Math.cos(angle) + vy * Math.sin(angle) };
  }
  return { x: lerp(run.travelled[index][number], run.travelled[next][number], u), v: Math.hypot(vx, vy) };
}

/** Equal-time dots along each moving body's path: `count` samples over the run, as the canvas trail draws them. */
export function physicsDots(scene: Scene, run: PhysicsRun, count = RUN_STEPS) {
  return Array.from({ length: count }, (_, sample) => {
    const progress = (sample + 1) / count, at = physicsSceneAt(scene, run, progress * run.duration);
    return run.movers.flatMap((bodyId) => {
      const body = at.bodies.find(({ id }) => id === bodyId);
      if (!body) return [];
      const pose = bodyPose(at, body);
      return [{ bodyId, x: pose.x, y: pose.y, progress, opacity: 0.35 + sample / (count - 1) * 0.45 }];
    });
  }).flat();
}
