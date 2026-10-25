import { Arc, Line, Text } from "react-konva";
import type { Surface as SurfaceType } from "../../scene/types";
import type { ThemeTokens } from "../../theme";
import { surfaceEnd } from "../../scene/geometry";
export function SurfaceElement({ surface, tokens, selected = false, draggable = true, onSelect, onDragEnd }: { surface: SurfaceType; tokens: ThemeTokens; selected?: boolean; draggable?: boolean; onSelect?: () => void; onDragEnd?: (x: number, y: number) => void }) {
  const end = surfaceEnd(surface), rad = surface.angleDeg * Math.PI / 180;
  const hatch = Array.from({ length: Math.floor((surface.angleDeg ? surface.length * Math.cos(rad) : surface.length) / 18) }, (_, i) => { const p = 12 + i * 18, alongX = surface.angleDeg ? p : p * Math.cos(rad), alongY = surface.angleDeg ? 0 : -p * Math.sin(rad); return [surface.x + alongX, surface.y + alongY, surface.x + alongX - 9, surface.y + alongY + 10]; }).flat();
  return <>
    {surface.angleDeg > 0 && <Line points={[surface.x, surface.y, end.x, end.y, end.x, surface.y]} closed fill={tokens.panel} stroke={tokens.ink} strokeWidth={1.5} listening={false} />}
    <Line points={[surface.x, surface.y, end.x, end.y]} stroke={selected ? tokens.accent : tokens.ink} strokeWidth={3} hitStrokeWidth={18} onClick={onSelect} onTap={onSelect} draggable={draggable && !!onDragEnd} onDragEnd={(event) => { onDragEnd?.(surface.x + event.target.x(), surface.y + event.target.y()); event.target.position({ x: 0, y: 0 }); }} />
    <Line points={hatch} stroke={tokens.hairline} strokeWidth={1.3} listening={false} />
    {surface.angleDeg > 0 && <>
      <Arc x={surface.x} y={surface.y} innerRadius={40} outerRadius={41} angle={surface.angleDeg} rotation={-surface.angleDeg} stroke={tokens.muted} dash={[3, 3]} listening={false} />
      <Text x={surface.x + 55} y={surface.y - 28} text={`θ ${surface.angleDeg}°`} fontFamily="Geist Mono Variable" fontSize={13} fill={tokens.ink} listening={false} />
    </>}
  </>;
}
