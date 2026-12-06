import { Line } from "react-konva";
import type { Scene, Tether as TetherType } from "../../scene/types";
import { tetherGeometry, tetherPoints } from "../../scene/geometry";
import type { ThemeTokens } from "../../theme";
import { PostMark } from "./Post";

/**
 * A rope from a block to a fixed post: the post (or the hook's ceiling bar) as a spring's, and the 2px Muted rope from it
 * to the block's near face, straight while taut and sagging in Analyze once its block has come closer to the post.
 */
export function TetherElement({ tether, scene, tokens, selected = false, invalid = false, highlighted = false, preview = false, opacity = 1, onSelect, onHover }: { tether: TetherType; scene: Scene; tokens: ThemeTokens; selected?: boolean; invalid?: boolean; highlighted?: boolean; preview?: boolean; opacity?: number; onSelect?: () => void; onHover?: (hovered: boolean) => void }) {
  const layout = tetherGeometry(scene, tether);
  if (!layout) return null;
  const stroke = invalid ? tokens.signal : selected || highlighted || preview ? tokens.accent : tokens.muted;
  const postStroke = invalid ? tokens.signal : selected || preview ? tokens.accent : tokens.ink;
  return <>
    <PostMark layout={layout} stroke={postStroke} tokens={tokens} opacity={opacity} />
    <Line points={tetherPoints(layout, tether.length)} stroke={stroke} strokeWidth={2} strokeScaleEnabled={false} lineJoin="round" lineCap="round" dash={preview ? [6, 4] : undefined} hitStrokeWidth={44} opacity={opacity} listening={!preview} onClick={onSelect} onTap={onSelect} onMouseEnter={() => onHover?.(true)} onMouseLeave={() => onHover?.(false)} />
  </>;
}
