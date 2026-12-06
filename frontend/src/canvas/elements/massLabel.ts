import { isRound } from "../../scene/geometry";
import type { Body } from "../../scene/types";

/**
 * A body's mass label as the canvas writes it (`2.0 kg`): its size, its top and its turn. A block's turns with the block;
 * a ball's, a cylinder's or a ring's stays upright as the body rolls, a size smaller so it clears the marks inside.
 */
export function massLabel(body: Body, rotationDeg: number) {
  const text = `${body.mass.toFixed(1)} kg`, round = isRound(body), fontSize = round ? Math.min(10.5, 63 / text.length) : Math.min(12, 84 / text.length);
  return { text, fontSize, y: round ? -fontSize / 2 - 1 : -7, rotationDeg: round ? 0 : rotationDeg, round };
}
