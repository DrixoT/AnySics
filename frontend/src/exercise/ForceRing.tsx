import { useEffect, useRef } from "react";
import type { CSSProperties } from "react";
import type { StudentForce } from "../analyze/api";
import { ForceGlyph, forceNames } from "../glyphs/forces";
import "./exercise.css";

/** The ring's arrows: the forces, two misconceptions that are none (motion, air), and last the body's acceleration a. */
export const FORCE_TYPES: StudentForce["type"][] = ["gravity", "normal", "friction", "tension", "applied", "spring", "motion", "air", "acceleration"];
/**
 * In a fluid the ring offers the fluid's buoyancy and drag, real forces in their own colours, and drops air resistance
 * (the misconception glyph), since the drag is the fluid's resistance.
 */
export const FLUID_FORCE_TYPES: StudentForce["type"][] = ["gravity", "normal", "friction", "tension", "applied", "spring", "buoyancy", "drag", "motion", "acceleration"];
export function forceRingPoints(radius = 96, count = FORCE_TYPES.length) {
  return Array.from({ length: count }, (_, index) => { const angle = -Math.PI / 2 + index * Math.PI * 2 / count; return { x: Math.cos(angle) * radius, y: Math.sin(angle) * radius }; });
}
export function ForceRing({ x, y, width, height, onPick, onClose, types = FORCE_TYPES }: { x: number; y: number; width: number; height: number; onPick: (type: StudentForce["type"]) => void; onClose: () => void; types?: StudentForce["type"][] }) {
  const buttons = useRef<(HTMLButtonElement | null)[]>([]), points = forceRingPoints(96, types.length);
  useEffect(() => { buttons.current[0]?.focus(); }, []);
  const clampCenter = (value: number, extent: number) => extent < 236 ? extent / 2 : Math.max(118, Math.min(extent - 118, value));
  const center = { x: clampCenter(x, width), y: clampCenter(y, height) };
  return <div data-force-ring role="group" aria-label="Forces" className="absolute inset-0 z-30" onPointerDown={(event) => { if (event.target === event.currentTarget) onClose(); }}>
    <div aria-hidden="true" className="exercise-ring-disc pointer-events-none absolute -translate-x-1/2 -translate-y-1/2 rounded-full border border-hairline" style={{ left: center.x, top: center.y, width: 236, height: 236 }} />
    {types.map((type, index) => { const point = points[index]; return <button key={type} ref={(node) => { buttons.current[index] = node; }} type="button" aria-label={forceNames[type]} title={forceNames[type].split(" ")[0]} className="exercise-ring-button absolute flex h-11 w-11 -translate-x-1/2 -translate-y-1/2 items-center justify-center rounded-full border border-hairline bg-panel text-ink focus-visible:outline focus-visible:outline-2 focus-visible:outline-accent active:-translate-y-[calc(50%+1px)]" style={{ left: center.x + point.x, top: center.y + point.y, "--ring-x": `${-point.x}px`, "--ring-y": `${-point.y}px`, animationDelay: `${index * 25}ms` } as CSSProperties} onClick={() => onPick(type)} onKeyDown={(event) => { if (event.key.startsWith("Arrow")) { event.preventDefault(); const step = event.key === "ArrowRight" || event.key === "ArrowDown" ? 1 : -1; buttons.current[(index + step + types.length) % types.length]?.focus(); } else if (event.key === "Escape") { event.preventDefault(); onClose(); } }}><ForceGlyph type={type} width={44} height={28} /></button>; })}
  </div>;
}
