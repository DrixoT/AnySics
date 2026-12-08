import { Arc, Group, Line, Text } from "react-konva";
import type { Surface as SurfaceType } from "../../scene/types";
import type { ThemeTokens } from "../../theme";
import { fulcrumOf, isWall, slopeUnit, surfaceEnd, surfaceNormal } from "../../scene/geometry";
import { PLANK } from "../../scene/validate";
import { beginGesture, endGesture, useHistory } from "../../scene/history";
/**
 * A seesaw: its plank (the surface line on top, PLANK thick) turning on a fulcrum, a triangle standing on a hatched
 * ground of its own. The fulcrum and its ground stay put while the plank turns about the pivot.
 */
function Seesaw({ surface, stroke, tokens, preview }: { surface: SurfaceType; stroke: string; tokens: ThemeTokens; preview: boolean }) {
  const fulcrum = fulcrumOf(surface)!, end = surfaceEnd({ ...surface, x: 0, y: 0 }), up = surfaceNormal(surface), down = { x: -up.x * PLANK, y: -up.y * PLANK };
  // In the plank's group (its start at the origin): the fixed parts are placed back in the world.
  const at = (x: number, y: number) => [x - surface.x, y - surface.y];
  const hatch = Array.from({ length: Math.floor((fulcrum.ground.to - fulcrum.ground.from) / 18) }, (_, i) => { const x = fulcrum.ground.from + 12 + i * 18; return [...at(x, fulcrum.groundY), ...at(x - 9, fulcrum.groundY + 10)]; }).flat();
  return <>
    <Line points={[...at(fulcrum.ground.from, fulcrum.groundY), ...at(fulcrum.ground.to, fulcrum.groundY)]} stroke={tokens.ink} strokeWidth={2} strokeScaleEnabled={false} listening={false} />
    <Line points={hatch} stroke={tokens.hairline} strokeWidth={1.5} strokeScaleEnabled={false} listening={false} />
    <Line points={[...at(fulcrum.apex.x, fulcrum.apex.y), ...at(fulcrum.apex.x - fulcrum.half, fulcrum.groundY), ...at(fulcrum.apex.x + fulcrum.half, fulcrum.groundY)]} closed fill={tokens.panel} stroke={tokens.ink} strokeWidth={2} strokeScaleEnabled={false} lineJoin="round" listening={false} />
    <Line points={[0, 0, end.x, end.y, end.x + down.x, end.y + down.y, down.x, down.y]} closed fill={tokens.panel} stroke={stroke} strokeWidth={2} strokeScaleEnabled={false} lineJoin="round" dash={preview ? [6, 4] : undefined} listening={false} />
  </>;
}

/** A surface; dragged, it starts where `dragBound` (world units) says, so its ends can join another surface's. */
export function SurfaceElement({ surface, tokens, selected = false, invalid = false, highlighted = false, opacity = 1, preview = false, draggable = true, cliff = 0, dragBound, onSelect, onMove, onHover }: { surface: SurfaceType; tokens: ThemeTokens; selected?: boolean; invalid?: boolean; highlighted?: boolean; opacity?: number; preview?: boolean; draggable?: boolean; cliff?: number; dragBound?: (point: { x: number; y: number }) => { x: number; y: number }; onSelect?: () => void; onMove?: (x: number, y: number) => void; onHover?: (hovered: boolean) => void }) {
  const end = surfaceEnd({ ...surface, x: 0, y: 0 }), rad = surface.angleDeg * Math.PI / 180, falling = surface.angleDeg < 0, size = Math.abs(surface.angleDeg);
  const seesaw = !!fulcrumOf(surface);
  // A slope's wedge stands on the level of its low end: under the end when it rises, under the start when it falls.
  const floor = falling ? end.y : 0;
  const wall = isWall(surface), along = slopeUnit(surface), toward = surfaceNormal(surface);
  // A wall is hatched along its own line, on the side away from its blocks; a table or a slope's base underneath.
  const hatch = wall
    ? Array.from({ length: Math.floor(surface.length / 18) }, (_, i) => { const p = 12 + i * 18, x = along.x * p, y = along.y * p; return [x, y, x - toward.x * 10 - along.x * 9, y - toward.y * 10 - along.y * 9]; }).flat()
    : Array.from({ length: Math.floor((surface.angleDeg ? surface.length * Math.cos(rad) : surface.length) / 18) }, (_, i) => { const p = 12 + i * 18; return [p, floor, p - 9, floor + 10]; }).flat();
  const stroke = highlighted || preview ? tokens.accent : invalid ? tokens.signal : selected ? tokens.accent : tokens.ink;
  return <Group x={surface.x} y={surface.y} opacity={opacity} listening={!preview} draggable={draggable && !!onMove} dragBoundFunc={dragBound && function (point) {
    const parent = this.getParent()!.getAbsoluteTransform();
    return parent.point(dragBound(parent.copy().invert().point(point)));
  }} onMouseEnter={() => onHover?.(true)} onMouseLeave={() => onHover?.(false)} onClick={onSelect} onTap={onSelect} onDragStart={(event) => { beginGesture(); event.target.getStage()!.container().style.cursor = "grabbing"; }} onDragMove={(event) => { if (useHistory.getState().gesture) onMove?.(event.target.x(), event.target.y()); }} onDragEnd={(event) => { if (useHistory.getState().gesture) { onMove?.(event.target.x(), event.target.y()); endGesture(); } event.target.getStage()!.container().style.cursor = "grab"; }}>
    {seesaw && <Seesaw surface={surface} stroke={stroke} tokens={tokens} preview={preview} />}
    {/* A landing across a gap stands on a block of ground as deep as the gap, its sides falling to the ground below. */}
    {cliff > 0 && !seesaw && <Line points={[0, 0, 0, cliff, end.x, cliff, end.x, end.y]} fill={tokens.panel} closed stroke={stroke} strokeWidth={2} strokeScaleEnabled={false} listening={false} />}
    {surface.angleDeg > 0 && !wall && !seesaw && <Line points={[0, 0, end.x, end.y, end.x, 0]} closed fill={tokens.panel} stroke={stroke} strokeWidth={3} strokeScaleEnabled={false} listening={false} />}
    {falling && !wall && !seesaw && <Line points={[0, 0, end.x, end.y, 0, end.y]} closed fill={tokens.panel} stroke={stroke} strokeWidth={3} strokeScaleEnabled={false} listening={false} />}
    <Line points={[0, 0, end.x, end.y]} stroke={stroke} strokeWidth={3} strokeScaleEnabled={false} hitStrokeWidth={44} dash={preview ? [6, 4] : undefined} />
    {!seesaw && <Line points={hatch} stroke={preview ? tokens.accent : tokens.hairline} strokeWidth={1.5} strokeScaleEnabled={false} listening={false} />}
    {surface.angleDeg > 0 && !wall && !seesaw && <>
      <Arc innerRadius={40} outerRadius={41} angle={surface.angleDeg} rotation={-surface.angleDeg} stroke={tokens.muted} dash={[3, 3]} listening={false} />
      <Text x={55} y={-28} text={`θ ${surface.angleDeg}°`} fontFamily="Geist Mono Variable" fontSize={13} fill={tokens.ink} listening={false} />
    </>}
    {falling && !wall && !seesaw && <>
      {/* The angle sits at the low end, between the slope and the ground it falls to. */}
      <Arc x={end.x} y={end.y} innerRadius={40} outerRadius={41} angle={size} rotation={180} stroke={tokens.muted} dash={[3, 3]} listening={false} />
      <Text x={end.x - 55 - 52} y={end.y - 28} width={52} align="right" text={`θ ${size}°`} fontFamily="Geist Mono Variable" fontSize={13} fill={tokens.ink} listening={false} />
    </>}
  </Group>;
}
