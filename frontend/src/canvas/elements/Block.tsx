import { Arc, Circle, Group, Line, Rect, Ring, Text } from "react-konva";
import type { Body, Scene } from "../../scene/types";
import type { ThemeTokens } from "../../theme";
import { BODY_SIZE, bodyPose, constrainBodyDrag, isRound } from "../../scene/geometry";
import { beginGesture, endGesture, useHistory } from "../../scene/history";
import { massLabel } from "./massLabel";

const RADIUS = BODY_SIZE / 2;

/**
 * What tells a ball, a cylinder and a ring apart, under the tick that turns with the body: a ball's shine at its upper
 * left, a cylinder's rim inside its edge (a disc seen end on), a ring's thick rim around a hollow centre.
 */
function RoundMarks({ body, stroke, tokens, dash }: { body: Body; stroke: string; tokens: ThemeTokens; dash?: number[] }) {
  return <>
    {body.shape === "ball" && <Arc innerRadius={RADIUS - 9} outerRadius={RADIUS - 6.5} angle={55} rotation={205} fill={tokens.muted} opacity={.55} listening={false} />}
    {body.shape === "cylinder" && <Circle radius={RADIUS - 6} stroke={tokens.muted} opacity={.7} strokeWidth={1.5} strokeScaleEnabled={false} dash={dash} listening={false} />}
    {body.shape === "ring" && <>
      <Ring innerRadius={RADIUS - 5.5} outerRadius={RADIUS} fill={tokens.muted} opacity={.3} listening={false} />
      <Circle radius={RADIUS - 5.5} stroke={stroke} strokeWidth={2} strokeScaleEnabled={false} dash={dash} listening={false} />
    </>}
    <Line points={[0, -(RADIUS - 6.5), 0, -(RADIUS - 1.5)]} rotation={body.turnDeg ?? 0} stroke={stroke} strokeWidth={2} lineCap="round" strokeScaleEnabled={false} listening={false} />
  </>;
}

export function BlockElement({ body, scene, tokens, selected = false, invalid = false, highlighted = false, opacity = 1, preview = false, draggable = true, onSelect, onMove, onDragStart, onDragEnd, onDown }: { body: Body; scene: Scene; tokens: ThemeTokens; selected?: boolean; invalid?: boolean; highlighted?: boolean; opacity?: number; preview?: boolean; draggable?: boolean; onSelect?: () => void; onMove?: (x: number, y: number) => void; onDragStart?: () => void; onDragEnd?: (x: number, y: number) => void; onDown?: () => void }) {
  const pose = bodyPose(scene, body), round = isRound(body), label = massLabel(body, pose.rotationDeg);
  const stroke = preview ? invalid ? tokens.signal : tokens.accent : highlighted ? tokens.accent : invalid ? tokens.signal : selected ? tokens.accent : tokens.ink;
  const outline = { fill: tokens.panel, stroke, strokeWidth: 2, strokeScaleEnabled: false, hitStrokeWidth: 44, dash: preview ? [6, 4] : undefined, shadowColor: tokens.ink, shadowBlur: 4, shadowOffsetY: 2, shadowOpacity: preview ? 0 : .1 };
  return <Group x={pose.x} y={pose.y} rotation={round ? 0 : pose.rotationDeg} opacity={opacity} listening={!preview} draggable={draggable && !!onMove} dragBoundFunc={function (point) {
    const parent = this.getParent()!.getAbsoluteTransform();
    return parent.point(constrainBodyDrag(scene, body, parent.copy().invert().point(point)));
  }} onMouseDown={onDown} onTouchStart={onDown} onClick={onSelect} onTap={onSelect} onDragStart={(event) => { beginGesture(); onDragStart?.(); event.target.getStage()!.container().style.cursor = "grabbing"; }} onDragMove={(event) => { if (useHistory.getState().gesture) onMove?.(event.target.x(), event.target.y()); }} onDragEnd={(event) => { if (useHistory.getState().gesture) { onDragEnd?.(event.target.x(), event.target.y()); endGesture(); } event.target.getStage()!.container().style.cursor = "grab"; }}>
    {round
      ? <><Circle radius={RADIUS} {...outline} /><RoundMarks body={body} stroke={stroke} tokens={tokens} dash={outline.dash} /></>
      : <Rect offsetX={RADIUS} offsetY={RADIUS} width={BODY_SIZE} height={BODY_SIZE} cornerRadius={4} {...outline} />}
    <Text x={-RADIUS} y={label.y} width={BODY_SIZE} text={label.text} align="center" wrap="none" fontFamily="Geist Mono Variable" fontSize={label.fontSize} fill={tokens.ink} listening={false} />
  </Group>;
}
