import { Group, Line, Rect } from "react-konva";
import { piecePoses, pointOnSurface, slopeUnit } from "../../scene/geometry";
import { pieceSize, piecesSpan } from "../../scene/validate";
import { beginGesture, endGesture, useHistory } from "../../scene/history";
import type { Pieces, Scene } from "../../scene/types";
import type { ThemeTokens } from "../../theme";

/**
 * A row of dominoes standing on end, or a wall of bricks laid in courses: each piece a small Panel box outlined in Ink,
 * standing on its surface or where Analyze's physics engine has knocked it. A domino carries a Muted line across its
 * middle, the divider between its two halves. In Build the row slides along its surface when dragged (`onMove` with its
 * new `s`, `onDrop` when let go); a ghost (`preview`) is dashed in Cobalt, or in Signal where it cannot stand.
 */
export function PiecesElement({ pieces, scene, tokens, selected = false, invalid = false, preview = false, opacity = 1, draggable = false, onSelect, onHover, onMove, onDrop }: {
  pieces: Pieces; scene: Scene; tokens: ThemeTokens; selected?: boolean; invalid?: boolean; preview?: boolean; opacity?: number; draggable?: boolean;
  onSelect?: () => void; onHover?: (hovered: boolean) => void; onMove?: (s: number) => void; onDrop?: (s: number) => void;
}) {
  const size = pieceSize(pieces), poses = piecePoses(scene, pieces), stroke = invalid ? tokens.signal : selected || preview ? tokens.accent : tokens.ink;
  const surface = scene.surfaces.find(({ id }) => id === pieces.surfaceId);
  // The row stands about its middle on its surface: dragged, that middle slides along the surface, the row kept on it.
  const anchor = surface && !pieces.poses ? pointOnSurface(surface, pieces.s) : { x: 0, y: 0 };
  const half = surface ? piecesSpan(pieces).length / 2 / surface.length : 0;
  const along = (point: { x: number; y: number }) => {
    if (!surface) return pieces.s;
    const unit = slopeUnit(surface), s = ((point.x - surface.x) * unit.x + (point.y - surface.y) * unit.y) / surface.length;
    return Math.min(Math.max(1 - half, .5), Math.max(Math.min(half, .5), s));
  };
  return <Group x={anchor.x} y={anchor.y} opacity={opacity} listening={!preview} draggable={draggable && !!surface && !!onMove} dragBoundFunc={function (point) {
    if (!surface) return point;
    const parent = this.getParent()!.getAbsoluteTransform();
    return parent.point(pointOnSurface(surface, along(parent.copy().invert().point(point))));
  }} onClick={onSelect} onTap={onSelect} onMouseEnter={() => onHover?.(true)} onMouseLeave={() => onHover?.(false)}
  onDragStart={(event) => { beginGesture(); event.target.getStage()!.container().style.cursor = "grabbing"; }}
  onDragMove={(event) => { if (useHistory.getState().gesture) onMove?.(along(event.target.position())); }}
  onDragEnd={(event) => { if (useHistory.getState().gesture) { onDrop?.(along(event.target.position())); endGesture(); } event.target.getStage()!.container().style.cursor = "grab"; }}>
    {/* Standing, the whole row takes a click or a drag, the gaps between dominoes too. */}
    {surface && !pieces.poses && !preview && (() => { const span = piecesSpan(pieces); return <Group rotation={-surface.angleDeg}><Rect x={-span.length / 2} y={-span.height} width={span.length} height={span.height} fill="transparent" /></Group>; })()}
    {poses.map((pose, index) => <Group key={index} x={pose.x - anchor.x} y={pose.y - anchor.y} rotation={pose.rotationDeg}>
      <Rect x={-size.width / 2} y={-size.height / 2} width={size.width} height={size.height} cornerRadius={pieces.kind === "dominoes" ? 2 : 1.5} fill={tokens.panel} stroke={stroke} strokeWidth={1.5} strokeScaleEnabled={false} dash={preview ? [4, 3] : undefined} hitStrokeWidth={12} />
      {pieces.kind === "dominoes" && <Line points={[-size.width / 2 + 2, 0, size.width / 2 - 2, 0]} stroke={tokens.muted} strokeWidth={1} strokeScaleEnabled={false} listening={false} />}
    </Group>)}
  </Group>;
}
