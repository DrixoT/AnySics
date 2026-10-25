import { Rect, Text } from "react-konva";
import type { Body, Scene } from "../../scene/types";
import type { ThemeTokens } from "../../theme";
import { BODY_SIZE, bodyPose } from "../../scene/geometry";
export function BlockElement({ body, scene, tokens, selected = false, draggable = true, onSelect, onMove, onDown }: { body: Body; scene: Scene; tokens: ThemeTokens; selected?: boolean; draggable?: boolean; onSelect?: () => void; onMove?: (x: number, y: number) => void; onDown?: () => void }) {
  const pose = bodyPose(scene, body);
  return <>
    <Rect x={pose.x - BODY_SIZE / 2} y={pose.y - BODY_SIZE / 2} width={BODY_SIZE} height={BODY_SIZE} offsetX={0} offsetY={0} rotation={pose.rotationDeg} cornerRadius={4} fill={tokens.panel} stroke={selected ? tokens.accent : tokens.ink} strokeWidth={selected ? 2.5 : 2} shadowColor={tokens.ink} shadowBlur={0} draggable={draggable && !!onMove} onMouseDown={onDown} onTouchStart={onDown} onClick={onSelect} onTap={onSelect} onDragEnd={(event) => { onMove?.(event.target.x() + BODY_SIZE / 2, event.target.y() + BODY_SIZE / 2); event.target.position({ x: pose.x - BODY_SIZE/2, y: pose.y - BODY_SIZE/2 }); }} />
    <Text x={pose.x - 28} y={pose.y - 8} width={56} text={`${body.mass.toFixed(1)} kg`} align="center" fontFamily="Geist Mono Variable" fontSize={12} fill={tokens.ink} rotation={pose.rotationDeg} listening={false} />
  </>;
}
