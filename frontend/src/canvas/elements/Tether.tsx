import { Circle, Line } from "react-konva";
import type { Scene, Tether as TetherType } from "../../scene/types";
import { standOf, tetherGeometry, tetherPoints } from "../../scene/geometry";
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
  const stand = standOf(scene, tether);
  return <>
    {stand ? <Stand stand={stand} stroke={postStroke} tokens={tokens} opacity={opacity} /> : <PostMark layout={layout} stroke={postStroke} tokens={tokens} opacity={opacity} />}
    <Line points={tetherPoints(layout, tether.length)} stroke={stroke} strokeWidth={2} strokeScaleEnabled={false} lineJoin="round" lineCap="round" dash={preview ? [6, 4] : undefined} hitStrokeWidth={44} opacity={opacity} listening={!preview} onClick={onSelect} onTap={onSelect} onMouseEnter={() => onHover?.(true)} onMouseLeave={() => onHover?.(false)} />
  </>;
}

/** A pendulum's stand: a hatched foot on the ground, a 3px post and an arm out to the hook, which is a small ring. */
function Stand({ stand, stroke, tokens, opacity }: { stand: NonNullable<ReturnType<typeof standOf>>; stroke: string; tokens: ThemeTokens; opacity: number }) {
  const hatch = Array.from({ length: Math.floor((stand.foot.to - stand.foot.from) / 12) }, (_, i) => { const x = stand.foot.from + 8 + i * 12; return [x, stand.footY, x - 7, stand.footY + 8]; }).flat();
  return <>
    <Line points={[stand.foot.from, stand.footY, stand.foot.to, stand.footY]} stroke={stroke} strokeWidth={3} strokeScaleEnabled={false} opacity={opacity} listening={false} />
    <Line points={hatch} stroke={tokens.hairline} strokeWidth={1.5} strokeScaleEnabled={false} opacity={opacity} listening={false} />
    <Line points={[stand.postX, stand.footY, stand.postX, stand.armY, stand.hookX, stand.armY]} stroke={stroke} strokeWidth={3} strokeScaleEnabled={false} lineJoin="round" opacity={opacity} listening={false} />
    <Circle x={stand.hookX} y={stand.armY} radius={3} fill={tokens.panel} stroke={stroke} strokeWidth={1.5} strokeScaleEnabled={false} opacity={opacity} listening={false} />
  </>;
}
