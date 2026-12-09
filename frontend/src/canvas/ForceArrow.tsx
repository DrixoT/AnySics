import { Circle, Group, Line, Rect, Text } from "react-konva";
import { useCameraView } from "./camera";
import { forceArrowGeometry } from "./forces";
import { beginGesture, endGesture } from "../scene/history";

/** The student's pinch zoom over the fit: handles, strokes and labels divide by it so they keep their size on screen. */
export const useViewZoom = () => useCameraView((state) => state.zoom);

export type ForceArrowProps = { x: number; y: number; angleDeg: number; length: number; color: string; symbol?: string; dashed?: boolean; opacity?: number; aiMarker?: boolean; aiMarkerColor?: string; progress?: number; head?: boolean; knockout?: string; labelOffset?: { x: number; y: number }; onAngleChange?: (angleDeg: number) => void; interactive?: boolean; selectable?: boolean; highlight?: boolean; scale?: number };

export function ForceArrow({ x, y, angleDeg, length, color, symbol, dashed, opacity = 1, aiMarker, aiMarkerColor, progress = 1, head: showHead = true, knockout, labelOffset, onAngleChange, interactive, selectable = true, highlight, scale: explicitScale }: ForceArrowProps) {
  const zoom = useViewZoom(), scale = explicitScale ?? zoom, px = (value: number) => value / scale;
  const shownLength = length * Math.max(0, Math.min(1, progress)), { radians, tipX, tipY } = forceArrowGeometry(x, y, angleDeg, shownLength);
  const label = symbol ? { x: tipX + Math.cos(radians) * px(15) + px(labelOffset?.x ?? 0), y: tipY + Math.sin(radians) * px(15) - px(8) + px(labelOffset?.y ?? 0), width: symbol.length * px(8), height: px(16) } : null;
  const head = Math.min(px(11), shownLength), wing = head / 2, baseX = tipX - Math.cos(radians) * head, baseY = tipY - Math.sin(radians) * head;
  const wingX = Math.sin(radians) * wing, wingY = -Math.cos(radians) * wing;
  const onDrag = (event: { target: { x: () => number; y: () => number; position: (point: { x: number; y: number }) => void } }, reset: boolean) => { if (!onAngleChange) return; const dx = event.target.x() - x, dy = y - event.target.y(); onAngleChange(Math.atan2(dy, dx) * 180 / Math.PI); if (reset) event.target.position({ x: tipX, y: tipY }); };
  return <Group opacity={opacity}>
    {aiMarker && <Rect x={x} y={y} offsetX={px(4)} offsetY={px(4)} width={px(8)} height={px(8)} rotation={45} fill={aiMarkerColor} listening={false} />}
    {shownLength > 0 && <>
      {highlight && <Line points={[x, y, tipX, tipY]} stroke={color} strokeWidth={px(12)} opacity={.18} lineCap="round" listening={false} />}
      <Line points={[x, y, tipX, tipY]} stroke={color} strokeWidth={px(3)} dash={dashed ? [6, 4] : undefined} lineCap="round" listening={false} />
      {showHead && <Line points={[tipX, tipY, baseX + wingX, baseY + wingY, baseX - wingX, baseY - wingY]} closed fill={color} stroke={color} strokeWidth={px(1)} listening={false} />}
      {label && knockout && <Rect x={label.x - px(2)} y={label.y - px(1)} width={label.width + px(4)} height={label.height} cornerRadius={px(2)} fill={knockout} listening={false} />}
      {label && <Text x={label.x} y={label.y} text={symbol} fontFamily="Geist Mono Variable" fontSize={px(13)} fill={color} listening={false} />}
    </>}
    {interactive && shownLength > 0 && <Circle x={tipX} y={tipY} radius={px(6)} fill={color} stroke="white" strokeWidth={px(2)} listening={false} />}
    {selectable && shownLength > 0 && <Circle x={tipX} y={tipY} radius={22} scaleX={1 / scale} scaleY={1 / scale} fill="transparent" draggable={interactive} onDragStart={beginGesture} onDragMove={(event) => onDrag(event, false)} onDragEnd={(event) => { onDrag(event, true); endGesture(); }} />}
  </Group>;
}
