export type Scene = {
  version: 2;
  g: number;
  surfaces: Surface[];
  bodies: Body[];
  pulleys: Pulley[];
  ropes: Rope[];
  appliedForces: AppliedForce[];
  springs: Spring[];
  tethers: Tether[];
  /** Rows of dominoes and walls of bricks (absent in scenes saved before them). */
  pieces?: Pieces[];
  /**
   * The fluid that fills the whole scene: it pushes every body up (buoyancy) and drags on a body moving through it.
   * Absent (scenes saved before fluids) is a vacuum.
   */
  medium?: Medium;
};

/** What fills a scene: nothing, or air, water, olive oil or honey (see scene/fluids.ts). */
export type Medium = "vacuum" | "air" | "water" | "oil" | "honey";

export type Surface = {
  id: string;
  x: number;
  y: number;
  length: number;
  angleDeg: number;
  muS: number;
  muK: number;
  /**
   * A plank on a fulcrum at `pivot` (0..1 along it) that turns, a seesaw or a lever, with `mass` (kg) of its own; absent
   * or null for a fixed surface. Its fulcrum stands FULCRUM below the plank on a ground of its own.
   */
  pivot?: number | null;
  mass?: number;
  /** A surface that starts across an empty gap from the end of the surface `gapFrom`: the landing of a jump. */
  gapFrom?: string | null;
};

export type Label = "A" | "B" | "C" | "D";
/**
 * A block slides; a ball, a cylinder (a disc or a wheel) and a ring (a hoop) are round and roll; a car runs on light
 * wheels that turn freely, so its surface pushes on it but never rubs it along.
 */
export type Shape = "block" | "ball" | "cylinder" | "ring" | "car";

/**
 * A block. On a surface: `surfaceId` and `s` (0..1 along it). On another block: `onBodyId`, `s` its offset along that
 * block's top in world units (0 centred, Analyze slides it when it slips), and `muS`/`muK` between the two. Otherwise
 * in the air at `x`, `y`: hanging from a rope or a hook spring, or free to fall.
 */
export type Body = {
  id: string;
  label: Label;
  mass: number;
  surfaceId: string | null;
  s: number;
  x: number;
  y: number;
  onBodyId?: string | null;
  muS?: number | null;
  muK?: number | null;
  /** Absent for a block (scenes saved before shapes). A round body is as wide as a block and never stacks or holds a spring. */
  shape?: Shape;
  /** Its velocity when the scene is let go, in m/s (x to the right, y up); absent for a body that starts at rest. */
  vx?: number;
  vy?: number;
  /**
   * Its volume in litres, which sets how hard a fluid buoys it up and drags on it; absent is DEFAULT_VOLUME. A body is
   * drawn as wide as a block whatever its volume.
   */
  volume?: number;
  /**
   * Analyze's moving copy only, never stored or sent: how far a round body has turned since release, in degrees
   * clockwise on the screen (as Konva rotates).
   */
  turnDeg?: number;
  /**
   * Analyze's moving copy only, never stored or sent: the turn of a body in the air that the physics engine moves (it
   * tumbles, pitches or hangs along its rope), in degrees clockwise on the screen.
   */
  tiltDeg?: number;
};

/**
 * A pulley. With `mass` (kg) above 0 it is a uniform disc that the rope turns without slipping, so the rope pulls its
 * two sides differently while it turns; without one (scenes saved before pulleys had a mass) it is massless.
 */
export type Pulley = {
  id: string;
  x: number;
  y: number;
  mass?: number;
  /** Analyze's moving copy only, never stored or sent: how far the wheel has turned, in degrees clockwise on the screen. */
  turnDeg?: number;
};

/** A rope over a pulley, or with `pulleyId` null tied straight between two blocks on one surface. */
export type Rope = {
  id: string;
  fromBodyId: string;
  toBodyId: string;
  pulleyId: string | null;
};

export type AppliedForce = {
  id: string;
  bodyId: string;
  magnitude: number;
  angleDeg: number;
};

/**
 * An ideal spring from a wall post at one end of its block's surface (`end` 0 is the surface start, 1 its far end)
 * to the block's near face, or (`end` "hook") from a ceiling hook at height `hookY` straight down to a hanging block.
 * `k` in N/m; `rest` is its natural length in metres.
 */
export type Spring = {
  id: string;
  bodyId: string;
  end: 0 | 1 | "hook";
  k: number;
  rest: number;
  hookY?: number | null;
};

/**
 * A rope from a block to a fixed post: at one end of its block's surface (`end` 0 is the surface start, 1 its far end),
 * running along the surface to the block's near face, or (`end` "hook") from a ceiling hook at height `hookY` straight
 * down to a hanging block. It only pulls: tied snug, it takes what friction cannot hold, and it goes slack when its
 * block moves toward the post.
 */
export type Tether = {
  id: string;
  bodyId: string;
  end: 0 | 1 | "hook";
  hookY?: number | null;
  /**
   * With `hookX` the hook is not straight above the block: the rope leans, and let go the block swings (a pendulum),
   * the rope running from the hook to the block's near face.
   */
  hookX?: number | null;
  /** The hook hangs from the arm of a stand on the ground (a post beside the swing), not from the ceiling. */
  stand?: boolean;
  /** Analyze's moving copy only, never stored or sent: where the stand stands (its post's x, its foot's y) while the block swings. */
  standAt?: { postX: number; footY: number };
  /**
   * Analyze's moving copy only, never stored or sent: the rope's length (world units) when the scene was let go, so it
   * sags once its block comes closer to the post.
   */
  length?: number;
};

/**
 * Light rigid pieces standing on a surface, which a moving body can knock over: a row of `count` dominoes standing on
 * end, or a wall of bricks `count` long and `rows` courses high. `s` is where the middle of the row or wall stands
 * along its surface (0..1) and `mass` each piece's mass in kg. Only Analyze's physics moves them; the solver leaves
 * them out.
 */
export type Pieces = {
  id: string;
  kind: "dominoes" | "bricks";
  surfaceId: string;
  s: number;
  count: number;
  rows?: number;
  mass: number;
  /** Analyze's moving copy only, never stored or sent: each piece's centre and turn (degrees clockwise on screen). */
  poses?: { x: number; y: number; rotationDeg: number }[];
};

export type ValidationIssue = {
  code: string;
  message: string;
  elementId?: string;
};
