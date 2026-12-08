export const BAR_WIDTH = 240;

/**
 * Widths of the gauge layers. `drive` is signed: the solver says whether the pull points up or down the slope,
 * toward or away from the pulley. The gauge compares sizes, so only its magnitude is drawn; a negative width is
 * ignored by the browser and left friction full with no pull at all. `full`, when given, is the pull the track's full
 * width stands for (held over a live spring run so the friction capacity never jumps).
 */
export function barWidths(drive: number, friction: number, progress: number, full?: number) {
  const pull = Math.abs(drive);
  const fill = Math.max(0, Math.min(1, progress));
  const scale = Math.max(full === undefined ? pull : Math.abs(full), friction, 0.0001);
  const frictionWidth = friction > 0 ? BAR_WIDTH * friction / scale : 0;
  const driveWidth = BAR_WIDTH * pull / scale * fill;
  return {
    pull,
    frictionWidth,
    driveWidth,
    insideWidth: Math.min(driveWidth, frictionWidth),
    excessWidth: Math.max(0, driveWidth - frictionWidth),
  };
}
