import { Circle, Line } from "react-konva";
import type { Pulley as PulleyType, Scene } from "../../scene/types";
import type { ThemeTokens } from "../../theme";
import { pulleyRadius } from "../../scene/geometry";
export function PulleyElement({ pulley, scene, tokens, selected = false, draggable = true, onSelect, onMove, onHover }: { pulley: PulleyType; scene: Scene; tokens: ThemeTokens; selected?: boolean; draggable?: boolean; onSelect?: () => void; onMove?: (x: number, y: number) => void; onHover?: (hovered: boolean) => void }) {
  const radius = pulleyRadius(scene, pulley);
  return <>
    <Line points={[pulley.x - 9, pulley.y - radius - 14, pulley.x - 9, pulley.y - radius - 2, pulley.x + 9, pulley.y - radius - 2, pulley.x + 9, pulley.y - radius - 14]} stroke={tokens.ink} strokeWidth={2} strokeScaleEnabled={false} listening={false} />
    <Circle x={pulley.x} y={pulley.y} radius={radius} fill={tokens.panel} stroke={selected ? tokens.accent : tokens.ink} strokeWidth={2} strokeScaleEnabled={false} hitStrokeWidth={14} draggable={draggable && !!onMove} onMouseEnter={() => onHover?.(true)} onMouseLeave={() => onHover?.(false)} onClick={onSelect} onTap={onSelect} onDragEnd={(event) => onMove?.(event.target.x(), event.target.y())} />
    <Circle x={pulley.x} y={pulley.y} radius={3.5} fill={tokens.ink} listening={false} />
  </>;
}
