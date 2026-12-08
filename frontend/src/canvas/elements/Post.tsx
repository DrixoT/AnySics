import { Line } from "react-konva";
import { postMark } from "../../scene/geometry";
import type { ThemeTokens } from "../../theme";

/** The fixed post a spring or a rope is tied to (see `postMark`): a 3px line, hatched in Hairline on its far side. */
export function PostMark({ layout, stroke, tokens, opacity = 1 }: { layout: Parameters<typeof postMark>[0]; stroke: string; tokens: ThemeTokens; opacity?: number }) {
  const { start, end, hatch } = postMark(layout);
  return <>
    <Line points={[start.x, start.y, end.x, end.y]} stroke={stroke} strokeWidth={3} strokeScaleEnabled={false} opacity={opacity} listening={false} />
    <Line points={hatch} stroke={tokens.hairline} strokeWidth={1.5} strokeScaleEnabled={false} opacity={opacity} listening={false} />
  </>;
}
