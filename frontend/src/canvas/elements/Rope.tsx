import { Line, Shape } from "react-konva";
import type { Rope as RopeType, Scene } from "../../scene/types";
import type { ThemeTokens } from "../../theme";
import { ropeDrawingPath, ropePath } from "../../scene/geometry";
export function RopeElement({ rope, scene, tokens, selected = false, invalid = false, opacity = 1, onSelect, onHover }: { rope: RopeType; scene: Scene; tokens: ThemeTokens; selected?: boolean; invalid?: boolean; opacity?: number; onSelect?: () => void; onHover?: (hovered: boolean) => void }) {
  const path = ropeDrawingPath(scene, rope);
  const props = { stroke: invalid ? tokens.signal : selected ? tokens.accent : tokens.muted, strokeWidth: 2, strokeScaleEnabled: false, hitStrokeWidth: 44, opacity, onMouseEnter: () => onHover?.(true), onMouseLeave: () => onHover?.(false), onClick: onSelect, onTap: onSelect };
  return path ? <Shape {...props} sceneFunc={(context, shape) => {
    context.beginPath(); context.moveTo(path.start.x, path.start.y); context.lineTo(path.entry.x, path.entry.y);
    context.arc(path.center.x, path.center.y, path.radius, path.startAngle, path.endAngle, path.anticlockwise);
    context.lineTo(path.end.x, path.end.y); context.strokeShape(shape);
  }} /> : <Line {...props} points={ropePath(scene, rope)} />;
}
