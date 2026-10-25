import { Group, Rect, Text } from "react-konva";
import type { Body, Scene } from "../../scene/types";
import type { ThemeTokens } from "../../theme";
import { BODY_SIZE, bodyPose } from "../../scene/geometry";
export function BlockElement({ body, scene, tokens, selected = false, invalid = false, draggable = true, onSelect, onMove, onDown }: { body: Body; scene: Scene; tokens: ThemeTokens; selected?: boolean; invalid?: boolean; draggable?: boolean; onSelect?: () => void; onMove?: (x: number, y: number) => void; onDown?: () => void }) {
  const label = `${body.mass.toFixed(1)} kg`;
  const pose = bodyPose(scene, body);
  return <Group x={pose.x} y={pose.y} rotation={pose.rotationDeg} draggable={draggable && !!onMove} onMouseDown={onDown} onTouchStart={onDown} onClick={onSelect} onTap={onSelect} onDragEnd={(event) => { onMove?.(event.target.x(), event.target.y()); event.target.position({ x: pose.x, y: pose.y }); }}>
    <Rect x={0} y={0} offsetX={BODY_SIZE / 2} offsetY={BODY_SIZE / 2} width={BODY_SIZE} height={BODY_SIZE} cornerRadius={4} fill={tokens.panel} stroke={invalid ? tokens.signal : selected ? tokens.accent : tokens.ink} strokeWidth={selected ? 2.5 : 2} strokeScaleEnabled={false} />
    <Text x={-28} y={-7} width={56} text={label} align="center" wrap="none" fontFamily="Geist Mono Variable" fontSize={Math.min(12, 84 / label.length)} fill={tokens.ink} listening={false} />
  </Group>;
}
