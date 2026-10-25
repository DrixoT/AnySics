import { Arrow, Text } from "react-konva";
import type { AppliedForce as ForceType, Scene } from "../../scene/types";
import type { ThemeTokens } from "../../theme";
import { bodyPose } from "../../scene/geometry";
export function AppliedForceElement({ force, scene, tokens, selected = false, onSelect, onMove }: { force: ForceType; scene: Scene; tokens: ThemeTokens; selected?: boolean; onSelect?: () => void; onMove?: (angleDeg: number, magnitude: number) => void }) {
  const body = scene.bodies.find(({ id }) => id === force.bodyId); if (!body) return null;
  const pose = bodyPose(scene, body), rad = -force.angleDeg * Math.PI / 180, length = Math.max(30, Math.min(180, force.magnitude * 6)), x = pose.x + Math.cos(rad) * length, y = pose.y + Math.sin(rad) * length;
  return <>
    <Arrow points={[pose.x, pose.y, x, y]} stroke={tokens["force-applied"]} fill={tokens["force-applied"]} strokeWidth={selected ? 4 : 3} pointerLength={10} pointerWidth={9} hitStrokeWidth={14} onClick={onSelect} onTap={onSelect} draggable={!!onMove} onDragEnd={(event) => { const dx = event.target.x() + x - pose.x, dy = event.target.y() + y - pose.y; onMove?.(-Math.atan2(dy, dx) * 180 / Math.PI, Math.max(1, Math.hypot(dx, dy) / 6)); event.target.position({ x: 0, y: 0 }); }} />
    <Text x={x + 7} y={y - 16} text="F" fontFamily="Geist Mono Variable" fontSize={14} fill={tokens["force-applied"]} listening={false} />
  </>;
}
