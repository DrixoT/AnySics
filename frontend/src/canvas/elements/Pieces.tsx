import { Group, Line, Rect } from "react-konva";
import { piecePoses } from "../../scene/geometry";
import { pieceSize } from "../../scene/validate";
import type { Pieces, Scene } from "../../scene/types";
import type { ThemeTokens } from "../../theme";

/**
 * A row of dominoes standing on end, or a wall of bricks laid in courses: each piece a small Panel box outlined in Ink,
 * standing on its surface or where Analyze's physics engine has knocked it. A domino carries a Muted line across its
 * middle, the divider between its two halves.
 */
export function PiecesElement({ pieces, scene, tokens, selected = false, invalid = false, opacity = 1, onSelect, onHover }: { pieces: Pieces; scene: Scene; tokens: ThemeTokens; selected?: boolean; invalid?: boolean; opacity?: number; onSelect?: () => void; onHover?: (hovered: boolean) => void }) {
  const size = pieceSize(pieces), poses = piecePoses(scene, pieces), stroke = invalid ? tokens.signal : selected ? tokens.accent : tokens.ink;
  return <Group opacity={opacity} onClick={onSelect} onTap={onSelect} onMouseEnter={() => onHover?.(true)} onMouseLeave={() => onHover?.(false)}>
    {poses.map((pose, index) => <Group key={index} x={pose.x} y={pose.y} rotation={pose.rotationDeg}>
      <Rect x={-size.width / 2} y={-size.height / 2} width={size.width} height={size.height} cornerRadius={pieces.kind === "dominoes" ? 2 : 1.5} fill={tokens.panel} stroke={stroke} strokeWidth={1.5} strokeScaleEnabled={false} hitStrokeWidth={12} />
      {pieces.kind === "dominoes" && <Line points={[-size.width / 2 + 2, 0, size.width / 2 - 2, 0]} stroke={tokens.muted} strokeWidth={1} strokeScaleEnabled={false} listening={false} />}
    </Group>)}
  </Group>;
}
