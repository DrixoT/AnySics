import { nearestSurface, surfaceEnd } from "../scene/geometry";
import type { Body, Scene, Surface } from "../scene/types";
import type { Tool } from "../scene/store";

export function createPlacement(scene: Scene, tool: Tool, point: { x: number; y: number }) {
  const makeId = (prefix: string) => `${prefix}-${crypto.randomUUID().slice(0, 8)}`;
  if (tool === "block") {
    if (scene.bodies.length >= 2) return null;
    const snap = nearestSurface(scene, point), surface = snap && snap.distance <= 60 ? snap : null;
    const body: Body = { id: makeId("b"), label: scene.bodies.some((item) => item.label === "A") ? "B" : "A", mass: 2, surfaceId: surface?.surfaceId ?? null, s: surface?.s ?? 0, x: point.x, y: point.y };
    return { kind: "body" as const, element: body };
  }
  if (tool === "surface") return { kind: "surface" as const, element: { id: makeId("s"), x: point.x, y: point.y, length: 420, angleDeg: 0, muS: .5, muK: .4 } satisfies Surface };
  if (tool === "pulley") {
    const snapped = scene.surfaces.map((surface) => ({ end: surfaceEnd(surface), distance: Math.hypot(surfaceEnd(surface).x - point.x, surfaceEnd(surface).y - point.y) })).sort((a,b) => a.distance-b.distance)[0];
    const target = snapped && snapped.distance <= 48 ? snapped.end : point;
    return { kind: "pulley" as const, element: { id: makeId("p"), ...target } };
  }
  return null;
}
