import { Line, Text } from "react-konva";
import type { Scene, Spring as SpringType } from "../../scene/types";
import { BODY_SIZE, signed, springGeometry, springPoints } from "../../scene/geometry";
import type { ThemeTokens } from "../../theme";

export function SpringElement({ spring, scene, tokens, selected = false, invalid = false, highlighted = false, preview = false, opacity = 1, readout = true, onSelect, onHover }: { spring: SpringType; scene: Scene; tokens: ThemeTokens; selected?: boolean; invalid?: boolean; highlighted?: boolean; preview?: boolean; opacity?: number; readout?: boolean; onSelect?: () => void; onHover?: (hovered: boolean) => void }) {
  const layout = springGeometry(scene, spring);
  if (!layout) return null;
  const stroke = invalid ? tokens.signal : selected || highlighted || preview ? tokens.accent : tokens.muted;
  const postStroke = invalid ? tokens.signal : selected || preview ? tokens.accent : tokens.ink;
  const wallEnd = { x: layout.base.x + layout.normal.x * BODY_SIZE, y: layout.base.y + layout.normal.y * BODY_SIZE };
  const hatch: number[] = [];
  for (let distance = 5; distance < BODY_SIZE; distance += 10) {
    const x = layout.base.x + layout.normal.x * distance, y = layout.base.y + layout.normal.y * distance;
    hatch.push(x, y, x - layout.along.x * 5 + layout.normal.x * 5, y - layout.along.y * 5 + layout.normal.y * 5);
  }
  return <>
    <Line points={[layout.base.x, layout.base.y, wallEnd.x, wallEnd.y]} stroke={postStroke} strokeWidth={3} strokeScaleEnabled={false} opacity={opacity} listening={false} />
    <Line points={hatch} stroke={tokens.hairline} strokeWidth={1.5} strokeScaleEnabled={false} opacity={opacity} listening={false} />
    <Line points={springPoints(layout)} stroke={stroke} strokeWidth={2} strokeScaleEnabled={false} lineJoin="round" dash={preview ? [6, 4] : undefined} hitStrokeWidth={44} opacity={opacity} onClick={onSelect} onTap={onSelect} onMouseEnter={() => onHover?.(true)} onMouseLeave={() => onHover?.(false)} />
    <Line points={[layout.tick.x - layout.normal.x * 6, layout.tick.y - layout.normal.y * 6, layout.tick.x + layout.normal.x * 10, layout.tick.y + layout.normal.y * 10]} stroke={tokens.muted} strokeWidth={1.5} strokeScaleEnabled={false} opacity={opacity} listening={false} />
    {readout && <Text x={layout.tick.x - layout.normal.x * 22} y={layout.tick.y - layout.normal.y * 22} width={96} height={16} offsetX={48} offsetY={8} align="center" verticalAlign="middle" text={`x = ${signed(layout.x)} m`} fontFamily="Geist Mono Variable" fontSize={13} fill={tokens.ink} opacity={opacity} listening={false} />}
  </>;
}
