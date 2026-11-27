export type Scene = {
  version: 2;
  g: number;
  surfaces: Surface[];
  bodies: Body[];
  pulleys: Pulley[];
  ropes: Rope[];
  appliedForces: AppliedForce[];
  springs: Spring[];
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
};

export type Pulley = { id: string; x: number; y: number };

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

export type ValidationIssue = {
  code: string;
  message: string;
  elementId?: string;
};
