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

export type Body = {
  id: string;
  label: "A" | "B";
  mass: number;
  surfaceId: string | null;
  s: number;
  x: number;
  y: number;
};

export type Pulley = { id: string; x: number; y: number };

export type Rope = {
  id: string;
  fromBodyId: string;
  toBodyId: string;
  pulleyId: string;
};

export type AppliedForce = {
  id: string;
  bodyId: string;
  magnitude: number;
  angleDeg: number;
};

/**
 * An ideal spring from a wall post at one end of its block's surface (`end` 0 is the surface start, 1 its far end)
 * to the block's near face. `k` in N/m; `rest` is its natural length in metres.
 */
export type Spring = {
  id: string;
  bodyId: string;
  end: 0 | 1;
  k: number;
  rest: number;
};

export type ValidationIssue = {
  code: string;
  message: string;
  elementId?: string;
};
