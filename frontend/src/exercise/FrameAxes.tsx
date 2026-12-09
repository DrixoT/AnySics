import { useMemo, useState } from "react";
import { Circle, Group, Line, Text } from "react-konva";
import type Konva from "konva";
import { create } from "zustand";
import type { StageTransform } from "../canvas/camera";
import { beginGesture, endGesture, useHistory } from "../scene/history";
import { BODY_SIZE, bodyPose, isRound } from "../scene/geometry";
import { useSceneStore } from "../scene/store";
import type { Body, Scene } from "../scene/types";
import type { ThemeTokens } from "../theme";
import { snapAim } from "./aim";
import { frameOf, frameTargets } from "./frame";
import { PointTargets } from "./PointTargets";
import { POINT_SNAP_PX, applicationPoints, exitPoint, snapPoint, toLocal, type Point } from "./points";

/** Whether the axes are in hand: their keyboard button focused, or a handle held or hovered. They draw in Cobalt then. */
export const useFrameFocus = create<{ focused: boolean }>(() => ({ focused: false }));

/**
 * How far the axes reach past the edge of the origin's body (well beyond a force arrow's tip, 80px out, so the axis
 * shows past an arrow lying along it, and its tip and name stay clear of the arrow's head and symbol), where their names sit past the tips and how big the marks are, in screen px.
 */
export const AXIS_PX = 140, NAME_PX = 10;
const HEAD_PX = 8, ORIGIN_PX = 4.5;
/** A direction (degrees counter-clockwise from +x, y up) as a step on the canvas, where y points down. */
const unit = (deg: number) => { const r = deg * Math.PI / 180; return { x: Math.cos(r), y: -Math.sin(r) }; };
const HALF = BODY_SIZE / 2;

/** The body a dragged point lands on: the one it is in, else the nearest edge. */
function bodyAt(scene: Scene, world: Point): Body | null {
  let best: Body | null = null, gap = Infinity;
  for (const body of scene.bodies) {
    const local = toLocal(bodyPose(scene, body), world);
    const out = isRound(body) ? Math.max(0, Math.hypot(local.x, local.y) - HALF) : Math.hypot(Math.max(0, Math.abs(local.x) - HALF), Math.max(0, Math.abs(local.y) - HALF));
    // Inside two (a stack's shared face), the nearer centre wins.
    const score = out + Math.hypot(local.x, local.y) * 1e-3;
    if (score < gap) { gap = score; best = body; }
  }
  return best;
}

/**
 * The scene's one set of axes, drawn in the Axes step at their origin: x and y reaching 140px past the edge of the
 * origin's body, 1.5px Muted Ink with open heads and mono `x` and `y` past their tips, a light dash where they cross the
 * body so its mass stays readable, and a ⊙ with a mono `z` at the origin (z points out of the page; the body's mass
 * label moves up off it). Cobalt while in hand. `editable`: dragging either tip
 * turns them, snapping to the scene's lines as an arrow does; dragging the origin moves it onto any body, snapping to
 * its application points (shown meanwhile); a tap on the origin opens its body's force ring, as a tap on the body does.
 */
export function FrameAxes({ scene, transform, tokens, editable, onBodyClick }: { scene: Scene; transform: StageTransform; tokens: ThemeTokens; editable: boolean; onBodyClick?: (body: Body) => void }) {
  const studentFrame = useSceneStore((state) => state.studentFrame), focused = useFrameFocus((state) => state.focused);
  const frame = frameOf(scene, studentFrame), targets = useMemo(() => frameTargets(scene), [scene]);
  const points = useMemo(() => scene.bodies.map((body) => ({ body, pose: bodyPose(scene, body), points: applicationPoints(scene, body) })), [scene]);
  const [hovered, setHovered] = useState(false), [held, setHeld] = useState(false);
  const [originDrag, setOriginDrag] = useState<{ bodyId: string; snapped: Point | null } | null>(null);
  const owner = frame && scene.bodies.find(({ id }) => id === frame.origin.bodyId);
  if (!frame || !owner) return null;
  const scale = transform.scale, px = (value: number) => value / scale, color = focused || hovered || held ? tokens.accent : tokens.muted;
  const pose = bodyPose(scene, owner), round = isRound(owner), O = frame.point;
  const axes = ([["x", frame.deg], ["y", frame.deg + 90]] as const).map(([name, deg]) => {
    // Inside the body the axis is a light dash; from where it leaves the body, a solid line to its open head.
    const u = unit(deg), edge = exitPoint(pose, O, deg, round), inside = Math.hypot(edge.x - O.x, edge.y - O.y), length = inside + px(AXIS_PX);
    const tip = { x: O.x + u.x * length, y: O.y + u.y * length }, leave = { x: O.x + u.x * inside, y: O.y + u.y * inside };
    const back = px(HEAD_PX), wing = (turn: number) => { const w = unit(deg + 180 + turn); return [tip.x + w.x * back, tip.y + w.y * back]; };
    return { name, deg, tip, leave, wings: [...wing(28), tip.x, tip.y, ...wing(-28)], label: { x: tip.x + u.x * px(NAME_PX), y: tip.y + u.y * px(NAME_PX) } };
  });
  // z's name sits off the origin away from both axes.
  const away = unit(frame.deg + 225), zName = { x: O.x + away.x * px(15), y: O.y + away.y * px(15) }, font = px(13);
  const hover = (on: boolean, cursor: string) => (event: Konva.KonvaEventObject<MouseEvent>) => {
    setHovered(on);
    if (!useHistory.getState().gesture) event.target.getStage()!.container().style.cursor = on ? cursor : "default";
  };
  const turn = (event: Konva.KonvaEventObject<DragEvent>, across: boolean, done: boolean) => {
    const node = event.target, dx = node.x() - O.x, dy = O.y - node.y();
    if (Math.hypot(dx, dy) > px(4)) {
      // Snapped as its own direction, then the x it gives: y lies 90° counter-clockwise of x.
      const deg = snapAim(Math.atan2(dy, dx) * 180 / Math.PI, targets) - (across ? 90 : 0);
      useSceneStore.getState().setStudentFrame({ deg });
    }
    // Let go, the handle goes back onto the tip as now drawn.
    if (done) { const settled = frameOf(useSceneStore.getState().scene, useSceneStore.getState().studentFrame); if (settled) { const way = settled.deg + (across ? 90 : 0), u = unit(way), edge = exitPoint(pose, O, way, round), length = Math.hypot(edge.x - O.x, edge.y - O.y) + px(AXIS_PX); node.position({ x: O.x + u.x * length, y: O.y + u.y * length }); } }
  };
  const moveOrigin = (event: Konva.KonvaEventObject<DragEvent>, done: boolean) => {
    const world = { x: event.target.x(), y: event.target.y() }, body = bodyAt(scene, world);
    if (body) {
      const there = points.find((item) => item.body.id === body.id)!, { at, snapped } = snapPoint(body, toLocal(there.pose, world), there.points, POINT_SNAP_PX / scale);
      useSceneStore.getState().setStudentFrame({ origin: at ? { bodyId: body.id, at } : { bodyId: body.id } });
      setOriginDrag(done ? null : { bodyId: body.id, snapped: snapped?.at ?? (at ? null : { x: 0, y: 0 }) });
    }
    if (done) { const settled = frameOf(useSceneStore.getState().scene, useSceneStore.getState().studentFrame); if (settled) event.target.position(settled.point); }
  };
  const grab = () => { beginGesture(); setHeld(true); }, release = () => { endGesture(); setHeld(false); };
  const snappedBody = originDrag && points.find((item) => item.body.id === originDrag.bodyId);
  return <Group>
    {originDrag && <PointTargets bodies={points} snapped={originDrag.snapped} snappedPose={snappedBody?.pose} tokens={tokens} />}
    {axes.map(({ name, tip, leave, wings, label }) => <Group key={name} listening={false}>
      {(leave.x !== O.x || leave.y !== O.y) && <Line points={[O.x, O.y, leave.x, leave.y]} stroke={color} strokeWidth={px(1)} dash={[px(3), px(3)]} opacity={.55} />}
      <Line points={[leave.x, leave.y, tip.x, tip.y]} stroke={color} strokeWidth={px(1.5)} lineCap="round" />
      <Line points={wings} stroke={color} strokeWidth={px(1.5)} lineCap="round" lineJoin="round" />
      <Text x={label.x - font} y={label.y - font / 2} width={font * 2} height={font} align="center" verticalAlign="middle" text={name} fontFamily="Geist Mono Variable" fontSize={font} fill={color} />
    </Group>)}
    <Circle x={O.x} y={O.y} radius={px(ORIGIN_PX)} fill={tokens.panel} stroke={color} strokeWidth={px(1.25)} listening={false} />
    <Circle x={O.x} y={O.y} radius={px(1.4)} fill={color} listening={false} />
    <Text x={zName.x - font} y={zName.y - font / 2} width={font * 2} height={font} align="center" verticalAlign="middle" text="z" fontFamily="Geist Mono Variable" fontSize={font} fill={color} listening={false} />
    {editable && <>
      {axes.map(({ name, tip }) => <Circle key={`turn-${name}`} name="axis-handle" x={tip.x} y={tip.y} radius={px(14)} fill="transparent" draggable
        onMouseEnter={hover(true, "grab")} onMouseLeave={hover(false, "grab")} onMouseDown={(event) => { event.cancelBubble = true; }} onTouchStart={(event) => { event.cancelBubble = true; }}
        onDragStart={grab} onDragMove={(event) => turn(event, name === "y", false)} onDragEnd={(event) => { turn(event, name === "y", true); release(); }} />)}
      <Circle name="origin-handle" x={O.x} y={O.y} radius={px(10)} fill="transparent" draggable dragDistance={3}
        onMouseEnter={hover(true, "move")} onMouseLeave={hover(false, "move")} onMouseDown={(event) => { event.cancelBubble = true; }} onTouchStart={(event) => { event.cancelBubble = true; }}
        onClick={() => onBodyClick?.(owner)} onTap={() => onBodyClick?.(owner)}
        onDragStart={grab} onDragMove={(event) => moveOrigin(event, false)} onDragEnd={(event) => { moveOrigin(event, true); release(); }} />
    </>}
  </Group>;
}
