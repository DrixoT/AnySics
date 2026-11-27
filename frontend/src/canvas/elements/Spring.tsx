import { Line, Rect, Text } from "react-konva";
import type { Scene, Spring as SpringType } from "../../scene/types";
import { BODY_SIZE, signed, springDimension, springGeometry, springPoints } from "../../scene/geometry";
import type { ThemeTokens } from "../../theme";

export function SpringElement({ spring, scene, tokens, selected = false, invalid = false, highlighted = false, preview = false, opacity = 1, readout = true, dimension = true, scale = 1, onSelect, onHover }: { spring: SpringType; scene: Scene; tokens: ThemeTokens; selected?: boolean; invalid?: boolean; highlighted?: boolean; preview?: boolean; opacity?: number; readout?: boolean; dimension?: boolean; scale?: number; onSelect?: () => void; onHover?: (hovered: boolean) => void }) {
  const layout = springGeometry(scene, spring);
  if (!layout) return null;
  const stroke = invalid ? tokens.signal : selected || highlighted || preview ? tokens.accent : tokens.muted;
  const postStroke = invalid ? tokens.signal : selected || preview ? tokens.accent : tokens.ink;
  // A post stands on the surface beside the block; a hook's ceiling is a short bar centred over the block.
  const wallStart = layout.hook ? { x: layout.base.x - BODY_SIZE / 2, y: layout.base.y } : layout.base;
  const wallEnd = layout.hook ? { x: layout.base.x + BODY_SIZE / 2, y: layout.base.y } : { x: layout.base.x + layout.normal.x * BODY_SIZE, y: layout.base.y + layout.normal.y * BODY_SIZE };
  const wall = { x: (wallEnd.x - wallStart.x) / BODY_SIZE, y: (wallEnd.y - wallStart.y) / BODY_SIZE };
  const hatch: number[] = [];
  for (let distance = 5; distance < BODY_SIZE; distance += 10) {
    const x = wallStart.x + wall.x * distance, y = wallStart.y + wall.y * distance;
    hatch.push(x, y, x - layout.along.x * 5 + wall.x * 5, y - layout.along.y * 5 + wall.y * 5);
  }
  return <>
    <Line points={[wallStart.x, wallStart.y, wallEnd.x, wallEnd.y]} stroke={postStroke} strokeWidth={3} strokeScaleEnabled={false} opacity={opacity} listening={false} />
    <Line points={hatch} stroke={tokens.hairline} strokeWidth={1.5} strokeScaleEnabled={false} opacity={opacity} listening={false} />
    <Line points={springPoints(layout)} stroke={stroke} strokeWidth={2} strokeScaleEnabled={false} lineJoin="round" dash={preview ? [6, 4] : undefined} hitStrokeWidth={44} opacity={opacity} onClick={onSelect} onTap={onSelect} onMouseEnter={() => onHover?.(true)} onMouseLeave={() => onHover?.(false)} />
    <Line points={[layout.tick.x - layout.normal.x * 6, layout.tick.y - layout.normal.y * 6, layout.tick.x + layout.normal.x * 10, layout.tick.y + layout.normal.y * 10]} stroke={tokens.muted} strokeWidth={1.5} strokeScaleEnabled={false} opacity={opacity} listening={false} />
    {dimension && (() => {
      // x as a textbook dimension: natural length to the block's face, with end ticks; its value centred on the span.
      const dim = springDimension(layout), line = { stroke: tokens.muted, strokeWidth: 1, strokeScaleEnabled: false, opacity, listening: false };
      const pts = (points: readonly { x: number; y: number }[]) => points.flatMap(({ x, y }) => [x, y]);
      return <>
        <Line points={pts(dim.restExtension)} {...line} dash={[3, 3]} />
        {dim.span && <><Line points={pts(dim.faceExtension)} {...line} /><Line points={pts([dim.from, dim.to])} {...line} />{dim.ends.map((end, index) => <Line key={index} points={pts(end)} {...line} />)}</>}
        {readout && (() => {
          // At least 12 screen px whatever the zoom, on a knockout sized from the mono face's 0.6 em advance.
          const text = `x = ${signed(layout.x)} m`, size = Math.max(12, 12 / scale), width = text.length * size * .6 + 8, height = size + 4, lift = (size - 12) / 2, at = { x: dim.value.x + layout.normal.x * lift, y: dim.value.y + layout.normal.y * lift };
          return <><Rect x={at.x} y={at.y} width={width} height={height} offsetX={width / 2} offsetY={height / 2} cornerRadius={2} fill={tokens.paper} opacity={opacity} listening={false} /><Text x={at.x} y={at.y} width={width} height={height} offsetX={width / 2} offsetY={height / 2} align="center" verticalAlign="middle" text={text} fontFamily="Geist Mono Variable" fontSize={size} fill={tokens.ink} opacity={opacity} listening={false} /></>;
        })()}
      </>;
    })()}
  </>;
}
