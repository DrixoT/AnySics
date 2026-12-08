import { isRound } from "../scene/geometry";
import type { Scene } from "../scene/types";

/**
 * Whether the net-pull gauge's test (the pull against friction's limit) decides the run. It does not for a block on
 * another block, nor for a round body on a rough surface, which rolls under any pull, nor while a rope to a post can hold
 * a block, so those scenes show the hint alone.
 */
export const weighsPull = (scene: Scene) => !scene.tethers.length && !scene.bodies.some((body) => body.onBodyId || (isRound(body) && (scene.surfaces.find(({ id }) => id === body.surfaceId)?.muS ?? 0) > 0));
