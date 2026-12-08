import { Circle, Group, Line, Text } from "react-konva";
import type { Pulley as PulleyType, Scene } from "../../scene/types";
import type { ThemeTokens } from "../../theme";
import { isHeavy, pulleyRadius } from "../../scene/geometry";
import { beginGesture, endGesture, useHistory } from "../../scene/history";

/**
 * A pulley with mass's label as the canvas writes it (`2.0 kg`), sized to fit inside the wheel clear of the tick on its
 * rim. Empty for a massless pulley.
 */
export function pulleyLabel(pulley: PulleyType, radius: number) {
  if (!isHeavy(pulley)) return { text: "", fontSize: 0 };
  const text = `${(pulley.mass ?? 0).toFixed((pulley.mass ?? 0) >= 1000 ? 0 : 1)} kg`;
  return { text, fontSize: Math.min(9, 2 * (radius - 5) / (0.62 * text.length)) };
}

export function PulleyElement({ pulley, scene, tokens, selected = false, invalid = false, highlighted = false, opacity = 1, preview = false, draggable = true, onSelect, onMove, onHover }: { pulley: PulleyType; scene: Scene; tokens: ThemeTokens; selected?: boolean; invalid?: boolean; highlighted?: boolean; opacity?: number; preview?: boolean; draggable?: boolean; onSelect?: () => void; onMove?: (x: number, y: number) => void; onHover?: (hovered: boolean) => void }) {
  const radius = pulleyRadius(scene, pulley), stroke = preview && invalid ? tokens.signal : preview || highlighted || selected ? tokens.accent : tokens.ink;
  // A pulley with mass is a solid disc: tinted, its mass written in it, and a tick on its rim that turns with the rope.
  const heavy = isHeavy(pulley), label = pulleyLabel(pulley, radius);
  return <Group x={pulley.x} y={pulley.y} opacity={opacity} listening={!preview} draggable={draggable && !!onMove} onMouseEnter={() => onHover?.(true)} onMouseLeave={() => onHover?.(false)} onClick={onSelect} onTap={onSelect} onDragStart={(event) => { beginGesture(); event.target.getStage()!.container().style.cursor = "grabbing"; }} onDragMove={(event) => { if (useHistory.getState().gesture) onMove?.(event.target.x(), event.target.y()); }} onDragEnd={(event) => { if (useHistory.getState().gesture) { onMove?.(event.target.x(), event.target.y()); endGesture(); } event.target.getStage()!.container().style.cursor = "grab"; }}>
    <Line points={[-9, -radius - 14, -9, -radius - 2, 9, -radius - 2, 9, -radius - 14]} stroke={stroke} strokeWidth={2} strokeScaleEnabled={false} listening={false} />
    <Circle radius={radius} fill={tokens.panel} stroke={stroke} strokeWidth={2} strokeScaleEnabled={false} hitStrokeWidth={44} dash={preview ? [6, 4] : undefined} />
    {heavy ? <>
      <Circle radius={radius - 1} fill={tokens.muted} opacity={.18} listening={false} />
      <Line points={[0, radius - 5, 0, radius - 1]} rotation={pulley.turnDeg ?? 0} stroke={stroke} strokeWidth={2.5} lineCap="round" strokeScaleEnabled={false} listening={false} />
      <Text x={-radius} y={-label.fontSize / 2} width={radius * 2} text={label.text} align="center" wrap="none" fontFamily="Geist Mono Variable" fontSize={label.fontSize} fill={tokens.ink} listening={false} />
    </> : <Circle radius={3.5} fill={stroke} listening={false} />}
  </Group>;
}
