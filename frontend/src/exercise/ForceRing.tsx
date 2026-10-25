import { useRef } from "react";
import type { StudentForce } from "../analyze/api";
import { ForceGlyph, forceNames } from "../glyphs/forces";

export const FORCE_TYPES: StudentForce["type"][] = ["gravity", "normal", "friction", "tension", "applied", "motion", "air"];
export function forceRingPoints(radius = 96) {
  return FORCE_TYPES.map((_, index) => { const angle = -Math.PI / 2 + index * Math.PI * 2 / FORCE_TYPES.length; return { x: Math.cos(angle) * radius, y: Math.sin(angle) * radius }; });
}
export function ForceRing({ x, y, onPick, onClose }: { x: number; y: number; onPick: (type: StudentForce["type"]) => void; onClose: () => void }) {
  const buttons = useRef<(HTMLButtonElement | null)[]>([]), points = forceRingPoints();
  return <div data-force-ring role="group" aria-label="Forces" className="absolute z-30" style={{ left: x, top: y }}>
    {FORCE_TYPES.map((type, index) => { const point = points[index]; return <button key={type} ref={(node) => { buttons.current[index] = node; }} type="button" aria-label={forceNames[type]} title={forceNames[type].split(" ")[0]} className="absolute flex h-11 w-11 -translate-x-1/2 -translate-y-1/2 items-center justify-center rounded-full border border-hairline bg-panel text-ink opacity-0 animate-[force-ring-in_140ms_ease-out_forwards] focus-visible:outline focus-visible:outline-2 focus-visible:outline-accent active:-translate-y-[calc(50%+1px)]" style={{ left: point.x, top: point.y }} onClick={() => onPick(type)} onKeyDown={(event) => { if (event.key.startsWith("Arrow")) { event.preventDefault(); const step = event.key === "ArrowRight" || event.key === "ArrowDown" ? 1 : -1; buttons.current[(index + step + FORCE_TYPES.length) % FORCE_TYPES.length]?.focus(); } else if (event.key === "Escape") { event.preventDefault(); onClose(); } }}><ForceGlyph type={type} width={34} height={22} /></button>; })}
  </div>;
}
