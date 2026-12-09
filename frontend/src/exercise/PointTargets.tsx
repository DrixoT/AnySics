import { Circle } from "react-konva";
import type { ThemeTokens } from "../theme";
import { toWorld, type ApplicationPoint, type Point } from "./points";

type Pose = { x: number; y: number; rotationDeg: number };

/**
 * While a point is dragged (an arrow's tail, or the axes' origin): a small Muted ring on each application point of the
 * bodies it can land on, and a Cobalt ring round the one it has snapped to (`snapped`, on the body posed at `snappedPose`).
 */
export function PointTargets({ bodies, snapped, snappedPose, tokens }: { bodies: { pose: Pose; points: ApplicationPoint[] }[]; snapped: Point | null; snappedPose?: Pose; tokens: ThemeTokens }) {
  return <>
    {bodies.flatMap(({ pose, points }, body) => points.map(({ at }, index) => { const world = toWorld(pose, at); return <Circle key={`${body}-${index}`} x={world.x} y={world.y} radius={3} stroke={tokens.muted} strokeWidth={1.5} listening={false} />; }))}
    {snapped && snappedPose && (() => { const world = toWorld(snappedPose, snapped); return <Circle x={world.x} y={world.y} radius={9} stroke={tokens.accent} strokeWidth={2} opacity={.8} listening={false} />; })()}
  </>;
}
