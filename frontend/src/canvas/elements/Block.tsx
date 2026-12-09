import { Arc, Circle, Group, Line, Rect, Ring, Text } from "react-konva";
import type { ShapeConfig } from "konva/lib/Shape";
import type { Body, Scene } from "../../scene/types";
import type { ThemeTokens } from "../../theme";
import { BODY_SIZE, CAR_CABIN, CAR_CHASSIS, CAR_WHEELS, bodyPose, constrainBodyDrag, isCar, isRound } from "../../scene/geometry";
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

/**
 * A car as wide as a block: a chassis with a cabin on it, facing the way it starts moving (right unless it starts
 * left), on two wheels standing on the bottom of its box. Each wheel's spoke turns with `turnDeg`.
 */
function CarShape({ body, outline, stroke, tokens }: { body: Body; outline: ShapeConfig; stroke: string; tokens: ThemeTokens }) {
  const facing = (body.vx ?? 0) < 0 ? -1 : 1, cabin = CAR_CABIN.map((value, index) => index % 2 === 0 ? value * facing : value);
  return <>
    <Line points={cabin} closed {...outline} />
    <Line points={[cabin[0] + 4 * facing, -8, cabin[2] + 3 * facing, -19, cabin[4] - 3 * facing, -19, cabin[6] - 4 * facing, -8]} closed stroke={tokens.muted} strokeWidth={1.2} strokeScaleEnabled={false} opacity={.7} listening={false} />
    <Rect x={-RADIUS} y={CAR_CHASSIS.top} width={BODY_SIZE} height={CAR_CHASSIS.bottom - CAR_CHASSIS.top} cornerRadius={5} {...outline} />
    {[-1, 1].map((side) => <Group key={side} x={side * CAR_WHEELS.x} y={CAR_WHEELS.y} rotation={body.turnDeg ?? 0}>
      <Circle radius={CAR_WHEELS.radius} fill={tokens.ink} stroke={stroke} strokeWidth={1.5} strokeScaleEnabled={false} listening={false} />
      <Circle radius={3.5} fill={tokens.panel} listening={false} />
      <Line points={[0, -3.5, 0, -CAR_WHEELS.radius + 1.5]} stroke={tokens.panel} strokeWidth={1.5} lineCap="round" strokeScaleEnabled={false} listening={false} />
    </Group>)}
  </>;
}

/** `labelLift`: how far the mass label moves toward the body's top, off a mark at its centre (the Exercise axes' origin). */
export function BlockElement({ body, scene, tokens, selected = false, invalid = false, highlighted = false, opacity = 1, preview = false, draggable = true, labelLift = 0, onSelect, onMove, onDragStart, onDragEnd, onDown }: { body: Body; scene: Scene; tokens: ThemeTokens; selected?: boolean; invalid?: boolean; highlighted?: boolean; opacity?: number; preview?: boolean; draggable?: boolean; labelLift?: number; onSelect?: () => void; onMove?: (x: number, y: number) => void; onDragStart?: () => void; onDragEnd?: (x: number, y: number) => void; onDown?: () => void }) {
  const pose = bodyPose(scene, body), round = isRound(body), label = massLabel(body, pose.rotationDeg);
  const stroke = preview ? invalid ? tokens.signal : tokens.accent : highlighted ? tokens.accent : invalid ? tokens.signal : selected ? tokens.accent : tokens.ink;
  const outline = { fill: tokens.panel, stroke, strokeWidth: 2, strokeScaleEnabled: false, hitStrokeWidth: 44, dash: preview ? [6, 4] : undefined, shadowColor: tokens.ink, shadowBlur: 4, shadowOffsetY: 2, shadowOpacity: preview ? 0 : .1 };
  return <Group x={pose.x} y={pose.y} rotation={round ? 0 : pose.rotationDeg} opacity={opacity} listening={!preview} draggable={draggable && !!onMove} dragBoundFunc={function (point) {
    const parent = this.getParent()!.getAbsoluteTransform();
    return parent.point(constrainBodyDrag(scene, body, parent.copy().invert().point(point)));
  }} onMouseDown={onDown} onTouchStart={onDown} onClick={onSelect} onTap={onSelect} onDragStart={(event) => { beginGesture(); onDragStart?.(); event.target.getStage()!.container().style.cursor = "grabbing"; }} onDragMove={(event) => { if (useHistory.getState().gesture) onMove?.(event.target.x(), event.target.y()); }} onDragEnd={(event) => { if (useHistory.getState().gesture) { onDragEnd?.(event.target.x(), event.target.y()); endGesture(); } event.target.getStage()!.container().style.cursor = "grab"; }}>
    {round
      ? <><Circle radius={RADIUS} {...outline} /><RoundMarks body={body} stroke={stroke} tokens={tokens} dash={outline.dash} /></>
      : isCar(body) ? <CarShape body={body} outline={outline} stroke={stroke} tokens={tokens} />
      : <Rect offsetX={RADIUS} offsetY={RADIUS} width={BODY_SIZE} height={BODY_SIZE} cornerRadius={4} {...outline} />}
    <Text x={-RADIUS} y={label.y - labelLift} width={BODY_SIZE} text={label.text} align="center" wrap="none" fontFamily="Geist Mono Variable" fontSize={label.fontSize} fill={tokens.ink} listening={false} />
  </Group>;
}
