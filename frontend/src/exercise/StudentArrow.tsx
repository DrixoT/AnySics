import { useRef, useState } from "react";
import type { PointerEvent } from "react";
import { ForceArrow } from "../canvas/ForceArrow";
import { forceSymbol } from "../canvas/forces";
import type { StudentForce } from "../analyze/api";

export function StudentArrow({ force, x, y, color, length, selected, opacity = 1, hideSymbol = false, hideHead = false, knockout, onAngleChange }: { force: StudentForce; x: number; y: number; color: string; length: number; selected: boolean; opacity?: number; hideSymbol?: boolean; hideHead?: boolean; knockout?: string; onAngleChange: (angleDeg: number) => void }) {
  return <ForceArrow x={x} y={y} angleDeg={force.angleDeg} length={length} color={color} symbol={hideSymbol || hideHead ? undefined : forceSymbol(force.type)} head={!hideHead} knockout={knockout} interactive={selected} highlight={selected} opacity={opacity} onAngleChange={onAngleChange} />;
}

export function MagnitudeScrubber({ symbol, value, onChange, style }: { symbol: string; value?: number; onChange: (value: number | undefined) => void; style: React.CSSProperties }) {
  const [editing, setEditing] = useState(false), [draft, setDraft] = useState(value === undefined ? "" : String(value)), drag = useRef<{ x: number; value: number } | null>(null), input = useRef<HTMLInputElement>(null);
  const startEdit = () => { setDraft(value === undefined ? "" : String(value)); setEditing(true); setTimeout(() => input.current?.focus(), 0); };
  const commit = () => { if (draft.trim() === "") onChange(undefined); else { const parsed = Number(draft); if (Number.isFinite(parsed) && parsed >= 0) onChange(parsed); } setEditing(false); };
  const pointerDown = (event: PointerEvent<HTMLDivElement>) => { if (editing) return; drag.current = { x: event.clientX, value: value ?? 0 }; event.currentTarget.setPointerCapture(event.pointerId); };
  return <div role="group" aria-label="Magnitude" title="Magnitude" className="absolute z-20 flex h-11 min-w-11 items-center gap-2 rounded-[8px] border border-hairline bg-panel px-3 font-mono text-[13px] tabular-nums text-ink shadow-sm select-none" style={style} onPointerDown={pointerDown} onPointerMove={(event) => { if (drag.current && event.buttons) onChange(Math.max(0, Math.round((drag.current.value + (event.clientX - drag.current.x) * .1) * 10) / 10)); }} onPointerUp={(event) => { if (drag.current && Math.abs(event.clientX - drag.current.x) < 4) startEdit(); drag.current = null; }} onKeyDown={(event) => { if (event.key === "Enter" || event.key === " ") { event.preventDefault(); startEdit(); } }} tabIndex={0}>
    <span>{symbol}</span>{editing ? <input ref={input} aria-label="Magnitude" className="w-12 bg-transparent outline-none" value={draft} onChange={(event) => setDraft(event.target.value)} onBlur={commit} onKeyDown={(event) => { event.stopPropagation(); if (event.key === "Enter") commit(); if (event.key === "Escape") setEditing(false); }} /> : value !== undefined && <><span>{value.toFixed(1)}</span><span className="text-muted">N</span></>}
  </div>;
}
