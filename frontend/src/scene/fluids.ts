import type { Body, Medium, Scene } from "./types";

/**
 * The fluid a scene is set in (`Scene.medium`) and what it does to each body in it, as the backend's app/fluids.py.
 *
 * The fluid fills the whole scene. It buoys every body up with the weight of the fluid the body displaces, B = ρVg,
 * and it drags a body that moves through it back against its velocity with D = b v + c v²: the slow, viscous part
 * b = 3πμd (Stokes's law, for a ball as big as the body) and the fast part c = ½ρ Cd A (the body's cross-section A and
 * its drag coefficient Cd). At rest a body feels no drag, so the drag grows from nothing as it speeds up, until it
 * balances the rest of the pull and the body moves at its terminal speed.
 *
 * A body is drawn as wide as a block, yet stands for a small object: its volume V (`Body.volume`, in litres, or
 * DEFAULT_VOLUME) sets its size in the fluid, as a cube (a block or a car), a ball, or a cylinder as long as it is
 * wide (a cylinder or a ring) of that volume, seen side on.
 */
export const MEDIA: readonly Medium[] = ["vacuum", "air", "water", "oil", "honey"];
/** Density (kg/m³) and viscosity (Pa·s) of each fluid at about 20 °C; the oil is olive oil. */
export const FLUIDS: Record<Medium, { density: number; viscosity: number }> = {
  vacuum: { density: 0, viscosity: 0 },
  air: { density: 1.204, viscosity: 1.81e-5 },
  water: { density: 998, viscosity: 1.0e-3 },
  oil: { density: 911, viscosity: 0.081 },
  honey: { density: 1420, viscosity: 10 },
};
/** Each fluid's name on the rail and the canvas. */
export const MEDIUM_NAMES: Record<Medium, string> = { vacuum: "Vacuum", air: "Air", water: "Water", oil: "Oil", honey: "Honey" };
/** The volume a body has when none is set, in litres: a 1 kg block is then twice as dense as water. */
export const DEFAULT_VOLUME = 0.5;
/** The smallest and largest volume a body may have, in litres. */
export const VOLUME_RANGE = { min: 0.01, max: 100000 } as const;
/** Drag coefficient at speed, by shape: a cube face on, a ball, a cylinder side on (a ring too), a car. */
export const DRAG_COEFFICIENT = { block: 1.05, ball: 0.47, cylinder: 0.82, ring: 0.82, car: 0.35 } as const;

export const mediumOf = (scene: Pick<Scene, "medium">): Medium => scene.medium && scene.medium in FLUIDS ? scene.medium : "vacuum";
export const fluidOf = (scene: Pick<Scene, "medium">) => FLUIDS[mediumOf(scene)];
/** Whether the scene is set in a fluid that pushes on its bodies (anything but a vacuum). */
export const inFluid = (scene: Pick<Scene, "medium">) => fluidOf(scene).density > 0;
/** A body's volume in litres: its own, or DEFAULT_VOLUME. */
export const litres = (body: Pick<Body, "volume">) => body.volume ?? DEFAULT_VOLUME;

/** The body's cross-section A (m²) and the diameter d (m) of a ball of the body's volume. */
function size(body: Pick<Body, "volume" | "shape">) {
  const volume = litres(body) / 1000, shape = body.shape ?? "block";
  let area: number;
  if (shape === "ball") area = Math.PI * Math.cbrt(3 * volume / (4 * Math.PI)) ** 2;
  // As long as it is wide, seen side on: a square of side 2r.
  else if (shape === "cylinder" || shape === "ring") area = 4 * Math.cbrt(volume / (2 * Math.PI)) ** 2;
  else area = volume ** (2 / 3);
  return { area, diameter: Math.cbrt(6 * volume / Math.PI) };
}

/** The fluid's push up on the body, in N: the weight of the fluid it displaces. */
export const buoyancy = (scene: Pick<Scene, "medium" | "g">, body: Pick<Body, "volume">) => fluidOf(scene).density * litres(body) / 1000 * scene.g;

/** b (N·s/m) and c (N·s²/m²) of the drag D = b v + c v² on the body moving at v through the scene's fluid. */
export function dragTerms(scene: Pick<Scene, "medium">, body: Pick<Body, "volume" | "shape">) {
  const { density, viscosity } = fluidOf(scene);
  if (density <= 0) return { b: 0, c: 0 };
  const { area, diameter } = size(body);
  return { b: 3 * Math.PI * viscosity * diameter, c: 0.5 * density * DRAG_COEFFICIENT[body.shape ?? "block"] * area };
}

/** The size of the drag, in N, on a body with these drag terms moving at `speed` m/s. */
export const dragAt = ({ b, c }: { b: number; c: number }, speed: number) => b * Math.abs(speed) + c * speed * speed;

/** The speed (m/s) at which the drag b v + c v² balances a steady pull of `force` N: null without one or without drag. */
export function terminalSpeed(force: number, { b, c }: { b: number; c: number }): number | null {
  if (force <= 0 || (b <= 0 && c <= 0)) return null;
  if (c <= 1e-15) return force / b;
  return (-b + Math.sqrt(b * b + 4 * c * force)) / (2 * c);
}
