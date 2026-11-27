import { useRef } from "react";
import { beginGesture, endGesture, useHistory } from "../../scene/history";
import { Arrow, Text } from "react-konva";
import type { AppliedForce as ForceType, Scene } from "../../scene/types";
import type { ThemeTokens } from "../../theme";
import { forceAnchor } from "../../scene/geometry";
export function AppliedForceElement({ force, scene, tokens, selected = false, opacity = 1, draggable = true, onSelect, onMove }: { force: ForceType; scene: Scene; tokens: ThemeTokens; selected?: boolean; opacity?: number; draggable?: boolean; onSelect?: () => void; onMove?: (angleDeg: number, magnitude: number) => void }) {
  const drag = useRef<ReturnType<typeof forceAnchor> | null>(null);
  const body = scene.bodies.find(({ id }) => id === force.bodyId); if (!body) return null;
  // Drawn as a push from behind when a touching block covers the face it points out of; the free end is what a drag moves.
  const anchor = forceAnchor(scene, body, force.angleDeg, Math.max(30, Math.min(180, force.magnitude * 6))), { start, end } = anchor, free = anchor.pushed ? start : end;
  return <>
    <Arrow opacity={opacity} points={[start.x, start.y, end.x, end.y]} stroke={tokens["force-applied"]} fill={tokens["force-applied"]} strokeWidth={selected ? 4 : 3} strokeScaleEnabled={false} pointerLength={10} pointerWidth={9} hitStrokeWidth={44} onClick={onSelect} onTap={onSelect} draggable={draggable && !!onMove} onDragStart={(event) => { beginGesture(); drag.current = anchor; event.target.getStage()!.container().style.cursor = "grabbing"; }} onDragMove={(event) => {
      if (!useHistory.getState().gesture || !drag.current) return;
      const shift = { x: event.target.x(), y: event.target.y() }, { start: from, end: to, pushed } = drag.current;
      const tail = pushed ? { x: from.x + shift.x, y: from.y + shift.y } : from, head = pushed ? to : { x: to.x + shift.x, y: to.y + shift.y };
      const dx = head.x - tail.x, dy = head.y - tail.y;
      onMove?.(-Math.atan2(dy, dx) * 180 / Math.PI, Math.min(1000, Math.max(1, Math.hypot(dx, dy) / 6)));
      event.target.position({ x: 0, y: 0 });
    }} onDragEnd={(event) => { drag.current = null; event.target.position({ x: 0, y: 0 }); endGesture(); event.target.getStage()!.container().style.cursor = "grab"; }} />
    <Text opacity={opacity} x={free.x + 7} y={free.y - 16} text="F" fontFamily="Geist Mono Variable" fontSize={14} fill={tokens["force-applied"]} listening={false} />
  </>;
}
