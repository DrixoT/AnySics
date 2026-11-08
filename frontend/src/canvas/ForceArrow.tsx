import { Circle, Group, Line, Rect, Text } from "react-konva";
import { forceArrowGeometry, forceLabelBox } from "./forces";
import { beginGesture, endGesture } from "../scene/history";

export type ForceArrowProps = { x: number; y: number; angleDeg: number; length: number; color: string; symbol?: string; dashed?: boolean; opacity?: number; aiMarker?: boolean; aiMarkerColor?: string; progress?: number; head?: boolean; knockout?: string; labelOffset?: { x: number; y: number }; onAngleChange?: (angleDeg: number) => void; interactive?: boolean; selectable?: boolean; highlight?: boolean };

export function ForceArrow({ x, y, angleDeg, length, color, symbol, dashed, opacity = 1, aiMarker, aiMarkerColor, progress = 1, head: showHead = true, knockout, labelOffset, onAngleChange, interactive, selectable = true, highlight }: ForceArrowProps) {
  const shownLength = length * Math.max(0, Math.min(1, progress)), { radians, tipX, tipY } = forceArrowGeometry(x, y, angleDeg, shownLength);
  const label = symbol ? forceLabelBox(x, y, angleDeg, shownLength, symbol, labelOffset) : null;
  const head = 11, wing = 5.5, baseX = tipX - Math.cos(radians) * head, baseY = tipY - Math.sin(radians) * head;
  const wingX = Math.sin(radians) * wing, wingY = -Math.cos(radians) * wing;
  const onDrag = (event: { target: { x: () => number; y: () => number; position: (point: { x: number; y: number }) => void } }, reset: boolean) => { if (!onAngleChange) return; const dx = event.target.x() - x, dy = y - event.target.y(); onAngleChange(Math.atan2(dy, dx) * 180 / Math.PI); if (reset) event.target.position({ x: tipX, y: tipY }); };
  return <Group opacity={opacity}>
    {aiMarker && <Rect x={x} y={y} offsetX={4} offsetY={4} width={8} height={8} rotation={45} fill={aiMarkerColor} listening={false} />}
    {shownLength > 0 && <>
      {highlight && <Line points={[x, y, tipX, tipY]} stroke={color} strokeWidth={12} opacity={.18} lineCap="round" listening={false} />}
      <Line points={[x, y, tipX, tipY]} stroke={color} strokeWidth={3} dash={dashed ? [6, 4] : undefined} lineCap="round" listening={false} />
      {showHead && <Line points={[tipX, tipY, baseX + wingX, baseY + wingY, baseX - wingX, baseY - wingY]} closed fill={color} stroke={color} strokeWidth={1} listening={false} />}
      {label && knockout && <Rect x={label.x - 2} y={label.y - 1} width={label.width + 4} height={label.height} cornerRadius={2} fill={knockout} listening={false} />}
      {label && <Text x={label.x} y={label.y} text={symbol} fontFamily="Geist Mono Variable" fontSize={13} fill={color} listening={false} />}
    </>}
    {interactive && shownLength > 0 && <Circle x={tipX} y={tipY} radius={6} fill={color} stroke="white" strokeWidth={2} listening={false} />}
    {selectable && shownLength > 0 && <Circle x={tipX} y={tipY} radius={22} fill="transparent" hitStrokeWidth={4} draggable={interactive} onDragStart={beginGesture} onDragMove={(event) => onDrag(event, false)} onDragEnd={(event) => { onDrag(event, true); endGesture(); }} />}
  </Group>;
}
