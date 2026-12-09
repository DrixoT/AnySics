import { useRef, useState } from "react";
import { flushSync } from "react-dom";
import type { PointerEvent } from "react";
import type Konva from "konva";
import { Circle, Group, Line, Rect, Text } from "react-konva";
import { ForceArrow, useCanvasScale } from "../canvas/ForceArrow";
import { forceSymbol } from "../canvas/forces";
import { beginGesture, endGesture } from "../scene/history";
import type { StudentForce } from "../analyze/api";
import type { Point } from "./points";
import type { Moment } from "./frame";
import { MOMENT_NAMES, MOMENT_TIPS, MOMENTS } from "./moments";

/**
 * A student's force arrow. Without an application point it leaves the body's edge (x, y) as before; with one (`point`,
 * in world units) a thin dashed lead in its colour runs from a dot at the point to that edge, inside the body, so the
 * arrow is drawn from where the force acts and its head stays clear of the body. Selected, its head turns it and a
 * ring at its tail moves its point (`onPointMove` with the dragged world point; the caller snaps and stores it). With
 * `showMoment` (the Axes step), the moment it is marked with sits beside the middle of its shaft.
 */
export function StudentArrow({ force, x, y, point, color, length, selected, opacity = 1, hideSymbol = false, hideHead = false, knockout, showMoment = false, onAngleChange, onPointMove }: {
  force: StudentForce; x: number; y: number; point: Point | null; color: string; length: number; selected: boolean; opacity?: number; hideSymbol?: boolean; hideHead?: boolean; knockout?: string; showMoment?: boolean;
  onAngleChange: (angleDeg: number) => void; onPointMove?: (world: Point, done: boolean) => void;
}) {
  const groupRef = useRef<Konva.Group>(null), scale = useCanvasScale(groupRef), px = (value: number) => value / scale;
  // The moment's mark: halfway along the shaft, 13 screen px off it on its counter-clockwise side.
  const way = force.angleDeg * Math.PI / 180, mark = { x: x + Math.cos(way) * length / 2 - Math.sin(way) * px(13), y: y - Math.sin(way) * length / 2 - Math.cos(way) * px(13) };
  const tail = point ?? { x, y }, lead = point && Math.hypot(point.x - x, point.y - y) > 0.5;
  const onDrag = (event: { target: { x: () => number; y: () => number; position: (point: Point) => void } }, done: boolean) => {
    onPointMove?.({ x: event.target.x(), y: event.target.y() }, done);
    if (done) event.target.position(tail);
  };
  return <Group ref={groupRef}>
    {lead && <Line points={[point.x, point.y, x, y]} stroke={color} strokeWidth={1.5} strokeScaleEnabled={false} dash={[4, 3]} opacity={opacity} lineCap="round" listening={false} />}
    <ForceArrow x={x} y={y} angleDeg={force.angleDeg} length={length} color={color} symbol={hideSymbol || hideHead ? undefined : forceSymbol(force.type)} head={!hideHead} knockout={knockout} interactive={selected} highlight={selected} opacity={opacity} scale={scale} onAngleChange={onAngleChange} />
    {point && !selected && <Circle x={point.x} y={point.y} radius={px(3.5)} fill={color} stroke={knockout} strokeWidth={1.5} strokeScaleEnabled={false} opacity={opacity} listening={false} />}
    {showMoment && force.moment && <MomentMark moment={force.moment} x={mark.x} y={mark.y} color={color} knockout={knockout} opacity={opacity} scale={scale} />}
    {selected && onPointMove && <>
      <Circle x={tail.x} y={tail.y} radius={px(5.5)} fill={knockout} stroke={color} strokeWidth={2.5} strokeScaleEnabled={false} listening={false} />
      <Circle name="point-handle" x={tail.x} y={tail.y} radius={px(22)} fill="transparent" draggable onDragStart={beginGesture} onDragMove={(event) => onDrag(event, false)} onDragEnd={(event) => { onDrag(event, true); endGesture(); }} />
    </>}
  </Group>;
}

/** A moment's mark on the canvas, in its force's colour: ⊙ out of the page, ⊗ into it, a mono `M=0` for none. */
function MomentMark({ moment, x, y, color, knockout, opacity, scale }: { moment: Moment; x: number; y: number; color: string; knockout?: string; opacity: number; scale: number }) {
  const r = 6, c = r * .6;
  return <Group x={x} y={y} scaleX={1 / scale} scaleY={1 / scale} opacity={opacity} listening={false}>
    {moment === "none" ? <>
      <Rect x={-12} y={-7} width={24} height={14} cornerRadius={2} fill={knockout} />
      <Text x={-14} y={-7} width={28} height={14} align="center" verticalAlign="middle" text="M=0" fontFamily="Geist Mono Variable" fontSize={12} fill={color} />
    </> : <>
      <Circle radius={r} fill={knockout} stroke={color} strokeWidth={1.5} />
      {moment === "out" ? <Circle radius={1.8} fill={color} /> : <Line points={[-c, -c, c, c, 0, 0, c, -c, -c, c]} stroke={color} strokeWidth={1.5} lineCap="round" />}
    </>}
  </Group>;
}

/** A moment as a glyph for the chip's buttons: ⊙ out of the page, ⊗ into it, 0 for none, drawn as tall as the circles. */
export function MomentGlyph({ moment, size = 18 }: { moment: Moment; size?: number }) {
  return <svg width={size} height={size} viewBox="0 0 18 18" aria-hidden="true" fill="none" stroke="currentColor" strokeWidth={1.5} strokeLinecap="round">
    {moment === "none" ? <ellipse cx="9" cy="9" rx="4.25" ry="6.5" /> : <>
      <circle cx="9" cy="9" r="6.5" />
      {moment === "out" ? <circle cx="9" cy="9" r="1.9" fill="currentColor" stroke="none" /> : <path d="M5.6 5.6 12.4 12.4M12.4 5.6 5.6 12.4" />}
    </>}
  </svg>;
}

/** Each moment's word under its glyph, so a finger, which never sees a tooltip, reads what the glyph means. */
const MOMENT_WORDS: Record<Moment, string> = { out: "out", in: "in", none: "none" };

/** The width of the moment chip, for its placement beside the arrowhead. */
export const MOMENT_CHIP_WIDTH = 130;

/**
 * The selected arrow's moment about the origin, in the Axes step, where the magnitude chip sits in Sizes: a 44px Panel
 * chip of three 40px buttons, each a glyph over its word (out ⊙, in ⊗, none 0), the chosen one Cobalt; choosing it again takes the mark off.
 */
export function MomentChip({ value, onChange, style }: { value?: Moment; onChange: (moment: Moment | undefined) => void; style: React.CSSProperties }) {
  return <div role="radiogroup" aria-label="Moment about the origin" className="absolute z-20 flex h-11 items-center gap-0.5 rounded-[8px] border border-hairline bg-panel p-0.5 shadow-sm" style={{ ...style, width: MOMENT_CHIP_WIDTH }}>
    {MOMENTS.map((moment) => {
      const on = value === moment;
      return <button key={moment} type="button" role="radio" aria-checked={on} aria-label={MOMENT_NAMES[moment]} title={MOMENT_TIPS[moment]} onClick={() => onChange(on ? undefined : moment)}
        className={`flex h-10 w-10 flex-col items-center justify-center gap-0.5 rounded-[6px] transition-colors duration-[var(--dur-ui)] focus-visible:outline focus-visible:outline-2 focus-visible:outline-accent ${on ? "bg-accent text-on-accent" : "text-ink hover:bg-ink/5"}`}><MomentGlyph moment={moment} /><span aria-hidden="true" className="font-sans text-[11px] leading-none">{MOMENT_WORDS[moment]}</span></button>;
    })}
  </div>;
}

export function MagnitudeScrubber({ symbol, value, onChange, style }: { symbol: string; value?: number; onChange: (value: number | undefined) => void; style: React.CSSProperties }) {
  const [editing, setEditing] = useState(false), [draft, setDraft] = useState(value === undefined ? "" : String(value)), drag = useRef<{ x: number; value: number } | null>(null), input = useRef<HTMLInputElement>(null);
  // The input is shown and focused inside the tap itself (flushSync): a tablet opens its keyboard only for a focus made
  // during the touch, not for one made after it. The mouse press a touch is followed by then must not take the focus back.
  const startEdit = () => { flushSync(() => { setDraft(value === undefined ? "" : String(value)); setEditing(true); }); input.current?.focus(); };
  const commit = () => { if (draft.trim() === "") onChange(undefined); else { const parsed = Number(draft); if (Number.isFinite(parsed) && parsed >= 0) onChange(parsed); } setEditing(false); };
  const pointerDown = (event: PointerEvent<HTMLDivElement>) => { if (editing) return; drag.current = { x: event.clientX, value: value ?? 0 }; event.currentTarget.setPointerCapture(event.pointerId); };
  return <div role="group" aria-label="Magnitude" title="Magnitude" className={`absolute z-20 flex h-11 min-w-11 items-center gap-2 rounded-[8px] border ${editing ? "border-accent" : "border-hairline"} bg-panel px-3 font-mono text-[13px] tabular-nums text-ink shadow-sm select-none`} style={style} onPointerDown={pointerDown} onMouseDown={(event) => { if (editing && event.target !== input.current) event.preventDefault(); }} onPointerMove={(event) => { if (drag.current && event.buttons) onChange(Math.max(0, Math.round((drag.current.value + (event.clientX - drag.current.x) * .1) * 10) / 10)); }} onPointerUp={(event) => { if (drag.current && Math.abs(event.clientX - drag.current.x) < 4) startEdit(); drag.current = null; }} onKeyDown={(event) => { if (event.key === "Enter" || event.key === " ") { event.preventDefault(); startEdit(); } }} tabIndex={0}>
    <span>{symbol}</span>{editing ? <input ref={input} aria-label="Magnitude" inputMode="decimal" enterKeyHint="done" className="w-[6ch] bg-transparent outline-none" value={draft} onChange={(event) => setDraft(event.target.value)} onBlur={commit} onKeyDown={(event) => { event.stopPropagation(); if (event.key === "Enter") commit(); if (event.key === "Escape") setEditing(false); }} /> : <span className={value === undefined ? "text-muted" : undefined}>{value === undefined ? "?" : value.toFixed(1)}</span>}<span className="text-muted">N</span>
  </div>;
}
