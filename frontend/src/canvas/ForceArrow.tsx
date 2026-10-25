import { Circle, Group, Line, Rect, Text } from "react-konva";

export type ForceArrowProps = { x: number; y: number; angleDeg: number; length: number; color: string; symbol?: string; dashed?: boolean; opacity?: number; aiMarker?: boolean; progress?: number; onAngleChange?: (angleDeg: number) => void; interactive?: boolean; selectable?: boolean };

export function ForceArrow({ x, y, angleDeg, length, color, symbol, dashed, opacity = 1, aiMarker, progress = 1, onAngleChange, interactive, selectable = true }: ForceArrowProps) {
  const radians = -angleDeg * Math.PI / 180, shownLength = length * Math.max(0, Math.min(1, progress)), tipX = x + Math.cos(radians) * shownLength, tipY = y + Math.sin(radians) * shownLength;
  const head = 11, wing = 5.5, baseX = tipX - Math.cos(radians) * head, baseY = tipY - Math.sin(radians) * head;
  const wingX = Math.sin(radians) * wing, wingY = -Math.cos(radians) * wing;
  const onDrag = (event: { target: { x: () => number; y: () => number } }) => { if (!onAngleChange) return; const dx = event.target.x() - x, dy = y - event.target.y(); onAngleChange(Math.atan2(dy, dx) * 180 / Math.PI); };
  return <Group opacity={opacity}>
    {aiMarker && <Rect x={x - 4} y={y - 4} width={8} height={8} rotation={45} fill="var(--accent)" listening={false} />}
    {shownLength > 0 && <>
      <Line points={[x, y, tipX, tipY]} stroke={color} strokeWidth={3} dash={dashed ? [6, 4] : undefined} lineCap="round" listening={false} />
      <Line points={[tipX, tipY, baseX + wingX, baseY + wingY, baseX - wingX, baseY - wingY]} closed fill={color} stroke={color} strokeWidth={1} listening={false} />
      {symbol && <Text x={tipX + Math.cos(radians) * 5} y={tipY + Math.sin(radians) * 5 - 8} text={symbol} fontFamily="Geist Mono Variable" fontSize={13} fill={color} listening={false} />}
    </>}
    {selectable && shownLength > 0 && <Circle x={tipX} y={tipY} radius={22} fill="transparent" hitStrokeWidth={4} draggable={interactive} onDragMove={onDrag} onDragEnd={onDrag} />}
  </Group>;
}
