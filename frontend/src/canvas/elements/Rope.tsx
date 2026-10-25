import { Line } from "react-konva";
import type { Rope as RopeType, Scene } from "../../scene/types";
import type { ThemeTokens } from "../../theme";
import { ropePath } from "../../scene/geometry";
export function RopeElement({ rope, scene, tokens, selected = false, onSelect, onHover }: { rope: RopeType; scene: Scene; tokens: ThemeTokens; selected?: boolean; onSelect?: () => void; onHover?: (hovered: boolean) => void }) {
  return <Line points={ropePath(scene, rope)} stroke={selected ? tokens.accent : tokens.muted} strokeWidth={2} strokeScaleEnabled={false} hitStrokeWidth={14} onMouseEnter={() => onHover?.(true)} onMouseLeave={() => onHover?.(false)} onClick={onSelect} onTap={onSelect} />;
}
