import { Group, Rect, Text } from "react-konva";
import type { Body, Scene } from "../../scene/types";
import type { ThemeTokens } from "../../theme";
import { BODY_SIZE, bodyPose, constrainBodyDrag } from "../../scene/geometry";
import { beginGesture, endGesture, useHistory } from "../../scene/history";
export function BlockElement({ body, scene, tokens, selected = false, invalid = false, highlighted = false, opacity = 1, preview = false, draggable = true, onSelect, onMove, onDragStart, onDragEnd, onDown }: { body: Body; scene: Scene; tokens: ThemeTokens; selected?: boolean; invalid?: boolean; highlighted?: boolean; opacity?: number; preview?: boolean; draggable?: boolean; onSelect?: () => void; onMove?: (x: number, y: number) => void; onDragStart?: () => void; onDragEnd?: (x: number, y: number) => void; onDown?: () => void }) {
  const label = `${body.mass.toFixed(1)} kg`, pose = bodyPose(scene, body);
  return <Group x={pose.x} y={pose.y} rotation={pose.rotationDeg} opacity={opacity} listening={!preview} draggable={draggable && !!onMove} dragBoundFunc={function (point) {
    const parent = this.getParent()!.getAbsoluteTransform();
    return parent.point(constrainBodyDrag(scene, body, parent.copy().invert().point(point)));
  }} onMouseDown={onDown} onTouchStart={onDown} onClick={onSelect} onTap={onSelect} onDragStart={(event) => { beginGesture(); onDragStart?.(); event.target.getStage()!.container().style.cursor = "grabbing"; }} onDragMove={(event) => { if (useHistory.getState().gesture) onMove?.(event.target.x(), event.target.y()); }} onDragEnd={(event) => { if (useHistory.getState().gesture) { onDragEnd?.(event.target.x(), event.target.y()); endGesture(); } event.target.getStage()!.container().style.cursor = "grab"; }}>
    <Rect offsetX={BODY_SIZE / 2} offsetY={BODY_SIZE / 2} width={BODY_SIZE} height={BODY_SIZE} cornerRadius={4} hitStrokeWidth={44} fill={tokens.panel} stroke={preview ? invalid ? tokens.signal : tokens.accent : highlighted ? tokens.accent : invalid ? tokens.signal : selected ? tokens.accent : tokens.ink} strokeWidth={2} strokeScaleEnabled={false} dash={preview ? [6, 4] : undefined} shadowColor={tokens.ink} shadowBlur={4} shadowOffsetY={2} shadowOpacity={preview ? 0 : .1} />
    <Text x={-28} y={-7} width={56} text={label} align="center" wrap="none" fontFamily="Geist Mono Variable" fontSize={Math.min(12, 84 / label.length)} fill={tokens.ink} listening={false} />
  </Group>;
}
