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
};

export type Surface = {
  id: string;
  x: number;
  y: number;
  length: number;
  angleDeg: number;
  muS: number;
  muK: number;
};

export type Label = "A" | "B" | "C" | "D";
/** A block slides; a ball, a cylinder (a disc or a wheel) and a ring (a hoop) are round and roll. */
export type Shape = "block" | "ball" | "cylinder" | "ring";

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
  /**
   * Analyze's moving copy only, never stored or sent: how far a round body has turned since release, in degrees
   * clockwise on the screen (as Konva rotates).
   */
  turnDeg?: number;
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
   * Analyze's moving copy only, never stored or sent: the rope's length (world units) when the scene was let go, so it
   * sags once its block comes closer to the post.
   */
  length?: number;
};

export type ValidationIssue = {
  code: string;
  message: string;
  elementId?: string;
};
