export type Scene = {
  version: 1;
  g: number;
  surfaces: Surface[];
  bodies: Body[];
  pulleys: Pulley[];
  ropes: Rope[];
  appliedForces: AppliedForce[];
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

export type ValidationIssue = {
  code: string;
  message: string;
  elementId?: string;
};
