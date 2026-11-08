import { Circle, Group, Line } from "react-konva";
import type { Pulley as PulleyType, Scene } from "../../scene/types";
import type { ThemeTokens } from "../../theme";
import { pulleyRadius } from "../../scene/geometry";
import { beginGesture, endGesture, useHistory } from "../../scene/history";
export function PulleyElement({ pulley, scene, tokens, selected = false, invalid = false, highlighted = false, opacity = 1, preview = false, draggable = true, onSelect, onMove, onHover }: { pulley: PulleyType; scene: Scene; tokens: ThemeTokens; selected?: boolean; invalid?: boolean; highlighted?: boolean; opacity?: number; preview?: boolean; draggable?: boolean; onSelect?: () => void; onMove?: (x: number, y: number) => void; onHover?: (hovered: boolean) => void }) {
  const radius = pulleyRadius(scene, pulley), stroke = preview && invalid ? tokens.signal : preview || highlighted || selected ? tokens.accent : tokens.ink;
  return <Group x={pulley.x} y={pulley.y} opacity={opacity} listening={!preview} draggable={draggable && !!onMove} onMouseEnter={() => onHover?.(true)} onMouseLeave={() => onHover?.(false)} onClick={onSelect} onTap={onSelect} onDragStart={(event) => { beginGesture(); event.target.getStage()!.container().style.cursor = "grabbing"; }} onDragMove={(event) => { if (useHistory.getState().gesture) onMove?.(event.target.x(), event.target.y()); }} onDragEnd={(event) => { if (useHistory.getState().gesture) { onMove?.(event.target.x(), event.target.y()); endGesture(); } event.target.getStage()!.container().style.cursor = "grab"; }}>
    <Line points={[-9, -radius - 14, -9, -radius - 2, 9, -radius - 2, 9, -radius - 14]} stroke={stroke} strokeWidth={2} strokeScaleEnabled={false} listening={false} />
    <Circle radius={radius} fill={tokens.panel} stroke={stroke} strokeWidth={2} strokeScaleEnabled={false} hitStrokeWidth={44} dash={preview ? [6, 4] : undefined} />
    <Circle radius={3.5} fill={stroke} listening={false} />
  </Group>;
}
