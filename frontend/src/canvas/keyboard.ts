import { useSceneStore } from "../scene/store";
import { beginGesture, cancelGesture, endGesture, useHistory } from "../scene/history";
import type { Scene } from "../scene/types";
import { constrainBodyDrag, hangingTop, isPendulum, postClamp } from "../scene/geometry";
import { piecesSpan } from "../scene/validate";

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
  const store = useSceneStore.getState();
  // A selected pendulum moves whole, its hook and its ball together; its ball alone moves along its swing.
  const swing = scene.tethers.find((item) => item.id === selectionId && isPendulum(item)), bob = swing && scene.bodies.find((item) => item.id === swing.bodyId);
  if (swing && bob) {
    // One undo step for the two moves, unless a drag already holds one open.
    const own = !useHistory.getState().gesture;
    if (own) beginGesture();
    store.update(swing.id, { hookX: swing.hookX! + dx, hookY: swing.hookY! + dy }); store.update(bob.id, { x: bob.x + dx, y: bob.y + dy });
    if (own) endGesture();
    return;
  }
  // Dominoes and bricks slide along their surface, staying on it.
  const pieces = scene.pieces?.find((item) => item.id === selectionId), holder = pieces && scene.surfaces.find((item) => item.id === pieces.surfaceId);
  if (pieces && holder) {
    const half = piecesSpan(pieces).length / 2 / holder.length, s = pieces.s + (dx > 0 || dy < 0 ? .01 : -.01);
    store.update(pieces.id, { s: Math.min(Math.max(1 - half, .5), Math.max(Math.min(half, .5), s)) });
    return;
  }
  // A selected spring is stretched and squeezed by its block, and a selected rope to a post moves its block too.
  const heldBody = [...scene.springs, ...scene.tethers].find((item) => item.id === selectionId)?.bodyId;
  const body = scene.bodies.find((item) => item.id === (heldBody ?? selectionId));
  if (body?.surfaceId) store.update(body.id, { s: postClamp(scene, body, Math.max(0, Math.min(1, body.s + (dx > 0 || dy < 0 ? .01 : -.01)))) });
  else if (body?.onBodyId) return;
  else if (body && scene.tethers.some((item) => item.bodyId === body.id && isPendulum(item))) { const at = constrainBodyDrag(scene, body, { x: body.x + dx, y: body.y + dy }); store.update(body.id, { x: at.x, y: at.y }); }
  else if (body) store.update(body.id, { x: body.x + dx, y: Math.max(hangingTop(scene, body), body.y + dy) });
  else {
    const surface = scene.surfaces.find((item) => item.id === selectionId), pulley = scene.pulleys.find((item) => item.id === selectionId), force = scene.appliedForces.find((item) => item.id === selectionId);
    if (surface) store.update(surface.id, { x: surface.x + dx, y: surface.y + dy });
    else if (pulley) store.update(pulley.id, { x: pulley.x + dx, y: pulley.y + dy });
    else if (force) store.update(force.id, { magnitude: Math.max(0, force.magnitude + (dx ? Math.sign(dx) : 0)), angleDeg: force.angleDeg + (dy ? Math.sign(dy) : 0) });
  }
}
