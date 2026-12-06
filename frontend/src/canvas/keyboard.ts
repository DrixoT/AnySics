import { useSceneStore } from "../scene/store";
import { cancelGesture, useHistory } from "../scene/history";
import type { Scene } from "../scene/types";
import { hangingTop, postClamp } from "../scene/geometry";

export function isCanvasKeyEvent(event: KeyboardEvent) {
  const target = event.target;
  if (target instanceof HTMLElement) {
    if (target.isContentEditable || ["INPUT", "TEXTAREA", "SELECT"].includes(target.tagName)) return false;
    if (target.closest('[role="dialog"], [role="menu"], [role="radiogroup"], [role="group"]')) return false;
  }
  return true;
}

export function handleCanvasKey(event: KeyboardEvent, action: (key: string) => void) {
  if (event.key === "Escape" && useHistory.getState().gesture) {
    cancelGesture(); event.preventDefault(); action(event.key); return;
  }
  if (!isCanvasKeyEvent(event)) return;
  action(event.key);
}

export function nudgeSelection(scene: Scene, selectionId: string, key: string) {
  const dx = key === "ArrowRight" ? 5 : key === "ArrowLeft" ? -5 : 0;
  const dy = key === "ArrowDown" ? 5 : key === "ArrowUp" ? -5 : 0;
  // A selected spring is stretched and squeezed by its block, and a selected rope to a post moves its block too.
  const heldBody = [...scene.springs, ...scene.tethers].find((item) => item.id === selectionId)?.bodyId;
  const store = useSceneStore.getState(), body = scene.bodies.find((item) => item.id === (heldBody ?? selectionId));
  if (body?.surfaceId) store.update(body.id, { s: postClamp(scene, body, Math.max(0, Math.min(1, body.s + (dx > 0 || dy < 0 ? .01 : -.01)))) });
  else if (body?.onBodyId) return;
  else if (body) store.update(body.id, { x: body.x + dx, y: Math.max(hangingTop(scene, body), body.y + dy) });
  else {
    const surface = scene.surfaces.find((item) => item.id === selectionId), pulley = scene.pulleys.find((item) => item.id === selectionId), force = scene.appliedForces.find((item) => item.id === selectionId);
    if (surface) store.update(surface.id, { x: surface.x + dx, y: surface.y + dy });
    else if (pulley) store.update(pulley.id, { x: pulley.x + dx, y: pulley.y + dy });
    else if (force) store.update(force.id, { magnitude: Math.max(0, force.magnitude + (dx ? Math.sign(dx) : 0)), angleDeg: force.angleDeg + (dy ? Math.sign(dy) : 0) });
  }
}
