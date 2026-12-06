import { Arc, Group, Line, Text } from "react-konva";
import type { Surface as SurfaceType } from "../../scene/types";
import type { ThemeTokens } from "../../theme";
import { isWall, slopeUnit, surfaceEnd, surfaceNormal } from "../../scene/geometry";
import { beginGesture, endGesture, useHistory } from "../../scene/history";
export function SurfaceElement({ surface, tokens, selected = false, invalid = false, highlighted = false, opacity = 1, preview = false, draggable = true, onSelect, onMove, onHover }: { surface: SurfaceType; tokens: ThemeTokens; selected?: boolean; invalid?: boolean; highlighted?: boolean; opacity?: number; preview?: boolean; draggable?: boolean; onSelect?: () => void; onMove?: (x: number, y: number) => void; onHover?: (hovered: boolean) => void }) {
  const end = surfaceEnd({ ...surface, x: 0, y: 0 }), rad = surface.angleDeg * Math.PI / 180, falling = surface.angleDeg < 0, size = Math.abs(surface.angleDeg);
  // A slope's wedge stands on the level of its low end: under the end when it rises, under the start when it falls.
  const floor = falling ? end.y : 0;
  const wall = isWall(surface), along = slopeUnit(surface), toward = surfaceNormal(surface);
  // A wall is hatched along its own line, on the side away from its blocks; a table or a slope's base underneath.
  const hatch = wall
    ? Array.from({ length: Math.floor(surface.length / 18) }, (_, i) => { const p = 12 + i * 18, x = along.x * p, y = along.y * p; return [x, y, x - toward.x * 10 - along.x * 9, y - toward.y * 10 - along.y * 9]; }).flat()
    : Array.from({ length: Math.floor((surface.angleDeg ? surface.length * Math.cos(rad) : surface.length) / 18) }, (_, i) => { const p = 12 + i * 18; return [p, floor, p - 9, floor + 10]; }).flat();
  const stroke = highlighted || preview ? tokens.accent : invalid ? tokens.signal : selected ? tokens.accent : tokens.ink;
  return <Group x={surface.x} y={surface.y} opacity={opacity} listening={!preview} draggable={draggable && !!onMove} onMouseEnter={() => onHover?.(true)} onMouseLeave={() => onHover?.(false)} onClick={onSelect} onTap={onSelect} onDragStart={(event) => { beginGesture(); event.target.getStage()!.container().style.cursor = "grabbing"; }} onDragMove={(event) => { if (useHistory.getState().gesture) onMove?.(event.target.x(), event.target.y()); }} onDragEnd={(event) => { if (useHistory.getState().gesture) { onMove?.(event.target.x(), event.target.y()); endGesture(); } event.target.getStage()!.container().style.cursor = "grab"; }}>
    {surface.angleDeg > 0 && !wall && <Line points={[0, 0, end.x, end.y, end.x, 0]} closed fill={tokens.panel} stroke={stroke} strokeWidth={3} strokeScaleEnabled={false} listening={false} />}
    {falling && !wall && <Line points={[0, 0, end.x, end.y, 0, end.y]} closed fill={tokens.panel} stroke={stroke} strokeWidth={3} strokeScaleEnabled={false} listening={false} />}
    <Line points={[0, 0, end.x, end.y]} stroke={stroke} strokeWidth={3} strokeScaleEnabled={false} hitStrokeWidth={44} dash={preview ? [6, 4] : undefined} />
    <Line points={hatch} stroke={preview ? tokens.accent : tokens.hairline} strokeWidth={1.5} strokeScaleEnabled={false} listening={false} />
    {surface.angleDeg > 0 && !wall && <>
      <Arc innerRadius={40} outerRadius={41} angle={surface.angleDeg} rotation={-surface.angleDeg} stroke={tokens.muted} dash={[3, 3]} listening={false} />
      <Text x={55} y={-28} text={`θ ${surface.angleDeg}°`} fontFamily="Geist Mono Variable" fontSize={13} fill={tokens.ink} listening={false} />
    </>}
    {falling && !wall && <>
      {/* The angle sits at the low end, between the slope and the ground it falls to. */}
      <Arc x={end.x} y={end.y} innerRadius={40} outerRadius={41} angle={size} rotation={180} stroke={tokens.muted} dash={[3, 3]} listening={false} />
      <Text x={end.x - 55 - 52} y={end.y - 28} width={52} align="right" text={`θ ${size}°`} fontFamily="Geist Mono Variable" fontSize={13} fill={tokens.ink} listening={false} />
    </>}
  </Group>;
}
