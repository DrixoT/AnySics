import { Arrow, Circle, Group, Rect, Text } from "react-konva";
import { BODY_SIZE, bodyPose } from "../scene/geometry";
import type { Scene } from "../scene/types";
import type { ThemeTokens } from "../theme";
import { playedShift, usePlayForces, type Vec } from "./playForces";

const TRAIL_STEPS = 8;

/**
 * Play my forces on the canvas: each block moved by the student's own forces (solid outline, with the net force ΣF of
 * those forces), beside the same block moved as it really moves (dashed ghost). Equal-time dots trail both, so a
 * block that speeds up shows growing gaps.
 */
export function PlayedBlocks({ scene, tokens, scale }: { scene: Scene; tokens: ThemeTokens; scale: number }) {
  const plan = usePlayForces((state) => state.plan), t = usePlayForces((state) => state.t);
  if (!plan) return null;
  const half = BODY_SIZE / 2;
  return <Group listening={false}>
    {plan.bodies.map(({ bodyId, mine, real, net }) => {
      const body = scene.bodies.find(({ id }) => id === bodyId);
      if (!body) return null;
      const pose = bodyPose(scene, body);
      const at = (accel: Vec, time: number) => { const { dx, dy } = playedShift(accel, time); return { x: pose.x + dx, y: pose.y + dy }; };
      // Dots inside the block's own square would run through its mass label; the trail starts where the block ends.
      const rad = pose.rotationDeg * Math.PI / 180, cos = Math.cos(rad), sin = Math.sin(rad);
      const clear = ({ x, y }: { x: number; y: number }) => Math.max(Math.abs((x - pose.x) * cos + (y - pose.y) * sin), Math.abs((y - pose.y) * cos - (x - pose.x) * sin)) > half + 4 / scale;
      const trail = (accel: Vec) => Array.from({ length: TRAIL_STEPS }, (_, index) => (index + 1) * plan.seconds / TRAIL_STEPS).filter((time) => time <= t + 1e-9).map((time) => at(accel, time)).filter(clear);
      const realNow = at(real, t), mineNow = at(mine, t);
      const force = Math.hypot(net.x, net.y), arrow = 52 / scale;
      return <Group key={bodyId}>
        {trail(real).map((point, index) => <Circle key={`real-dot-${index}`} x={point.x} y={point.y} radius={3 / scale} fill={tokens.muted} opacity={.6} />)}
        {trail(mine).map((point, index) => <Circle key={`mine-dot-${index}`} x={point.x} y={point.y} radius={3.5 / scale} fill={tokens.ink} stroke={tokens.panel} strokeWidth={1 / scale} />)}
        {/* The played block is opaque, so no symbol it lands on shows through; the real motion's dashed outline rides on top, visible even where the two coincide. */}
        <Rect x={mineNow.x} y={mineNow.y} offsetX={half} offsetY={half} width={BODY_SIZE} height={BODY_SIZE} rotation={pose.rotationDeg} cornerRadius={4} stroke={tokens.ink} strokeWidth={2 / scale} fill={tokens.panel} />
        <Rect x={realNow.x} y={realNow.y} offsetX={half} offsetY={half} width={BODY_SIZE} height={BODY_SIZE} rotation={pose.rotationDeg} cornerRadius={4} stroke={tokens.muted} strokeWidth={1.5 / scale} dash={[6 / scale, 4 / scale]} />
        {force > 1e-6 && <>
          <Arrow points={[mineNow.x, mineNow.y, mineNow.x + net.x / force * arrow, mineNow.y - net.y / force * arrow]} stroke={tokens.ink} fill={tokens.ink} strokeWidth={2.5 / scale} pointerLength={9 / scale} pointerWidth={9 / scale} lineCap="round" />
          <Text x={mineNow.x + net.x / force * (arrow + 14 / scale) - 12 / scale} y={mineNow.y - net.y / force * (arrow + 14 / scale) - 7 / scale} text="ΣF" fontFamily="Geist Mono Variable" fontSize={13 / scale} fill={tokens.ink} />
        </>}
      </Group>;
    })}
  </Group>;
}
