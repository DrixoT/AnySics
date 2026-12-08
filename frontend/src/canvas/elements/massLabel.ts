import { isCar, isRound } from "../../scene/geometry";
import type { Body } from "../../scene/types";

/**
 * A body's mass label as the canvas writes it (`2.0 kg`, whole from 1000 kg up): its size, its top and its turn. A block's turns with the block;
 * a ball's, a cylinder's or a ring's stays upright as the body rolls, a size smaller so it clears the marks inside.
 */
export function massLabel(body: Body, rotationDeg: number) {
  const round = isRound(body), car = isCar(body), text = `${body.mass.toFixed(body.mass >= 1000 || car && body.mass >= 100 ? 0 : 1)} kg`;
  // A car's sits in its chassis, between its cabin and its wheels.
  const fontSize = round ? Math.min(10.5, 63 / text.length) : car ? Math.min(10.5, 72 / text.length) : Math.min(12, 84 / text.length);
  return { text, fontSize, y: round ? -fontSize / 2 - 1 : car ? 4 - fontSize / 2 - 1 : -7, rotationDeg: round ? 0 : rotationDeg, round };
}
