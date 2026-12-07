import { useRef, useState } from "react";
import type { KeyboardEvent, PointerEvent, RefObject } from "react";
import { logEvent } from "../events";
import { signed } from "../scene/geometry";
import { GRAPH_SIZE, THUMB_WIDTH, motionAt, roundTime } from "./timeline";
import type { AnalyzeScene } from "./useAnalyzeScene";

type Source = "thumb" | "plot";
const STEP = 0.05;

/** One drag on a time control (or a run of key presses, until the thumb loses focus): seek on every move, log the `t` reached once on release. */
function useScrub(analyze: AnalyzeScene, source: Source, toTime: (event: PointerEvent<Element>, grab: number) => number, focusSlider: () => void) {
  const last = useRef<number | null>(null), grab = useRef(0);
  const seek = (t: number) => { last.current = t; analyze.playback.seek(t); };
  const release = () => { if (last.current === null) return; logEvent("scrub", { t: Number(last.current.toFixed(2)), source }); last.current = null; };
  return {
    seek, release,
    onPointerDown: (event: PointerEvent<HTMLElement>, offset = 0) => {
      if (event.button !== 0) return;
      focusSlider();
      event.preventDefault(); event.currentTarget.setPointerCapture(event.pointerId); grab.current = offset;
      seek(toTime(event, grab.current));
    },
    onPointerMove: (event: PointerEvent<HTMLElement>) => { if (event.currentTarget.hasPointerCapture(event.pointerId)) seek(toTime(event, grab.current)); },
  };
}

const clamp01 = (value: number) => Math.max(0, Math.min(1, value));
const seconds = (t: number) => t.toFixed(2);

/**
 * Time itself as a direct-manipulation control: a track on the primary action's baseline whose thumb reads
 * `t = 1.20 s`. It travels with the playback, and dragging it (or pressing anywhere on the track) pauses and sets `t`.
 */
function TimeTrack({ analyze, sliderRef }: { analyze: AnalyzeScene; sliderRef: RefObject<HTMLDivElement | null> }) {
  const { t, travel, steps, playback: { answer }, analyzeLayout: { track } } = analyze, length = (track?.width ?? 0) - THUMB_WIDTH;
  const scrub = useScrub(analyze, "thumb", (event, grab) => clamp01((event.clientX - event.currentTarget.getBoundingClientRect().left - THUMB_WIDTH / 2 - grab) / length) * travel, () => sliderRef.current?.focus({ preventScroll: true }));
  // Under reduced motion nothing moves on its own, so a still ring marks the thumb as the thing to move until the first scrub.
  const [scrubbed, setScrubbed] = useState(false), seek = (time: number) => { setScrubbed(true); scrub.seek(time); };
  if (!track) return null;
  const at = clamp01(t / travel) * length;
  // Screen readers hear where the bodies are and how fast they go, since the graphs and the v labels are not in the page text.
  const now = answer ? motionAt(analyze.scene, answer, roundTime(t)) : { x: 0, v: 0 }, valueText = `t = ${seconds(t)} s, x = ${now.x.toFixed(2)} m, v = ${now.v.toFixed(2)} m/s`;
  const onKeyDown = (event: KeyboardEvent<HTMLDivElement>) => {
    const step = event.shiftKey ? STEP * 5 : STEP;
    const next = { ArrowRight: t + step, ArrowUp: t + step, ArrowLeft: t - step, ArrowDown: t - step, PageUp: t + step * 5, PageDown: t - step * 5, Home: 0, End: travel }[event.key];
    if (next === undefined) return;
    event.preventDefault(); event.stopPropagation();
    seek(Math.max(0, Math.min(travel, next)));
  };
  return <div className="analyze-time-track analyze-time-in absolute z-30 touch-none select-none" style={{ left: track.x, top: track.y, width: track.width, height: track.height }}
    onPointerDown={(event) => { const thumb = (event.target as HTMLElement).closest("[role=slider]"); setScrubbed(true); scrub.onPointerDown(event, thumb ? event.clientX - thumb.getBoundingClientRect().left - THUMB_WIDTH / 2 : 0); }}
    onPointerMove={scrub.onPointerMove} onPointerUp={scrub.release} onPointerCancel={scrub.release} onLostPointerCapture={scrub.release}>
    {/* The rail matches the net-pull gauge and starts at the button; t maps to the thumb's centre. Ticks, seated on the
        rail's top edge, mark the equal time steps of the motion dots (eight, or sixteen for a run the physics engine plays). */}
    <div aria-hidden="true" className="absolute top-[25px] h-[6px] rounded-[3px] border border-hairline bg-paper" style={{ left: 0, right: THUMB_WIDTH / 2 }}>
      <div className="absolute inset-y-[-1px] left-[-1px] rounded-[3px] bg-accent" style={{ width: THUMB_WIDTH / 2 + at + 1 }} />
      {Array.from({ length: steps - 1 }, (_, index) => <span key={index} className={`absolute top-[-5px] h-[4px] w-px ${(index + 1) / steps <= t / travel ? "bg-accent" : "bg-muted opacity-60"}`} style={{ left: THUMB_WIDTH / 2 + (index + 1) / steps * length - 1.5 }} />)}
    </div>
    <div ref={sliderRef} role="slider" tabIndex={0} aria-label="Time" title="Time" aria-valuemin={0} aria-valuemax={Number(seconds(travel))} aria-valuenow={Number(seconds(t))} aria-valuetext={valueText}
      className="analyze-time-thumb absolute top-[6px] flex h-11 items-center justify-center gap-1 rounded-control border bg-panel font-mono text-[13px] tabular-nums text-ink shadow-sm"
      style={{ width: THUMB_WIDTH, transform: `translateX(${at}px)`, ...(answer && analyze.playback.reduced && !scrubbed && t === 0 ? { backgroundColor: "color-mix(in srgb, var(--accent) 12%, var(--panel))", borderColor: "var(--accent)" } : {}) }} onKeyDown={onKeyDown} onBlur={scrub.release}>
      {/* Grip: two hairlines at each edge say the chip slides. */}
      {[6, 9, THUMB_WIDTH - 10, THUMB_WIDTH - 7].map((left) => <span key={left} aria-hidden="true" className="absolute top-[17px] h-[10px] w-px bg-muted opacity-45" style={{ left }} />)}
      <span>t</span><span className="text-muted">=</span><span>{seconds(t)}</span><span className="text-muted">s</span>
    </div>
  </div>;
}

// Card geometry (px): two stacked plots sharing one time axis scale. Each plot's header reads its value at the cursor
// (`x = 0.49 m`), the same numbers as the body label and the slider; the end values are small Muted scale marks on the axes.
const PLOT = { left: 26, right: GRAPH_SIZE.width - 24 }, X_PLOT = { top: 32, bottom: 80 }, V_PLOT = { top: 114, bottom: 162 };

/** x(t) and v(t) of the AI's answer, solid up to `t` and ghosted after, with one cursor through both. Dragging either scrubs `t`. */
function TimeGraphs({ analyze, focusSlider }: { analyze: AnalyzeScene; focusSlider: () => void }) {
  const { t, travel, steps, playback: { answer }, analyzeLayout: { graphs } } = analyze;
  const scrub = useScrub(analyze, "plot", (event) => clamp01((event.clientX - event.currentTarget.getBoundingClientRect().left - PLOT.left) / (PLOT.right - PLOT.left)) * travel, focusSlider);
  if (!graphs || !answer) return null;
  // One sampled curve per plot, from the same motion the bodies follow (a parabola and a line, or a decaying swing).
  const motion = (time: number) => motionAt(analyze.scene, answer, time);
  const samples = Array.from({ length: 97 }, (_, index) => ({ time: travel * index / 96, ...motion(travel * index / 96) }));
  // Each plot spans its own values (a run from rest starts at 0; a spring's stretch starts where it was released).
  const range = (key: "x" | "v") => ({ min: Math.min(...samples.map((item) => item[key])), max: Math.max(...samples.map((item) => item[key])) });
  const xRange = range("x"), vRange = range("v");
  const X = (time: number) => PLOT.left + (PLOT.right - PLOT.left) * time / travel;
  const Y = (plot: { top: number; bottom: number }, value: number, { min, max }: { min: number; max: number }) => plot.bottom - (plot.bottom - plot.top) * (max > min ? (value - min) / (max - min) : 0);
  const path = (plot: { top: number; bottom: number }, key: "x" | "v", from: number, to: number) => {
    const inside = samples.filter(({ time }) => time > from && time < to), ends = [{ time: from, ...motion(from) }, ...inside, { time: to, ...motion(to) }];
    return ends.map((item, index) => `${index ? "L" : "M"}${X(item.time).toFixed(1)} ${Y(plot, item[key], key === "x" ? xRange : vRange).toFixed(1)}`).join(" ");
  };
  const xPath = (from: number, to: number) => path(X_PLOT, "x", from, to), vPath = (from: number, to: number) => path(V_PLOT, "v", from, to);
  const now = motion(roundTime(t)), cursor = X(t);
  // The time axis runs through zero (for a spring's x, its natural length) when zero is in range, else along the bottom.
  const zero = (plot: { top: number; bottom: number }, { min, max }: { min: number; max: number }) => min <= 1e-9 && max >= -1e-9 ? Y(plot, 0, { min, max }) : plot.bottom;
  const axes = (plot: { top: number; bottom: number }, zero = plot.bottom) => <path d={`M${PLOT.left} ${plot.top - 4} V${plot.bottom} M${PLOT.left} ${zero} H${PLOT.right + 6}`} fill="none" stroke="var(--muted)" strokeWidth="1" opacity=".55" />;
  const header = (y: number, symbol: string, number: string, unit: string, color: string) => <text x={20} y={y} className="font-mono tabular-nums" fontSize="13" fill="var(--ink)">{symbol}<tspan fill="var(--muted)"> = </tspan><tspan fill={color}>{number}</tspan><tspan fill="var(--muted)"> {unit}</tspan></text>;
  // A top-value mark sits on the side its curve leaves free: the left for a run from rest (it ends at the top), the
  // right for a swing (it peaks early and settles lower).
  const markAt = (plot: { top: number }, key: "x" | "v", { max }: { max: number }): [number, number, "start" | "end"] => motion(travel)[key] >= max * .75 ? [PLOT.left + 5, plot.top + 11, "start"] : [PLOT.right - 2, plot.top + 11, "end"];
  const scale = (x: number, y: number, anchor: "start" | "end", text: string) => <text x={x} y={y} textAnchor={anchor} className="font-mono tabular-nums" fontSize="10" fill="var(--muted)">{text}</text>;
  return <div title="Motion" aria-hidden="true" className="analyze-graphs analyze-time-in absolute z-20 touch-none select-none rounded-control border border-hairline bg-panel" style={{ left: graphs.x, top: graphs.y, width: graphs.width, height: graphs.height }}
    onPointerDown={(event) => scrub.onPointerDown(event)} onPointerMove={scrub.onPointerMove} onPointerUp={scrub.release} onPointerCancel={scrub.release} onLostPointerCapture={scrub.release}>
    <svg width={graphs.width} height={graphs.height} viewBox={`0 0 ${GRAPH_SIZE.width} ${GRAPH_SIZE.height}`} className="block overflow-visible">
      {axes(X_PLOT, zero(X_PLOT, xRange))}{axes(V_PLOT, zero(V_PLOT, vRange))}
      {/* The equal-time dot of the canvas trail: x is the distance those dots trace along the travel. */}
      <circle cx={12} cy={X_PLOT.top - 14} r="2.5" fill="var(--muted)" stroke="var(--panel)" strokeWidth="1" />
      {header(X_PLOT.top - 10, "x", now.x.toFixed(2), "m", "var(--ink)")}
      {header(V_PLOT.top - 10, "v", signed(now.v), "m/s", "var(--accent)")}
      <text x={PLOT.right + 9} y={V_PLOT.bottom + 4} className="font-mono" fontSize="13" fill="var(--ink)">t</text>
      {/* Scale: each axis's top value under the dashed guide (the end value for a run from rest, the widest swing for a
          spring), the run's length under the t-axis's end. */}
      {scale(...markAt(X_PLOT, "x", xRange), `${xRange.max.toFixed(2)} m`)}
      {scale(...markAt(V_PLOT, "v", vRange), `${vRange.max.toFixed(2)} m/s`)}
      {scale(PLOT.right + 2, V_PLOT.bottom + 17, "end", `${seconds(travel)} s`)}
      {/* Top-value guides: a run from rest finishes on these levels. */}
      {[X_PLOT, V_PLOT].map((plot) => <path key={`guide-${plot.top}`} d={`M${PLOT.left} ${plot.top} H${PLOT.right}`} stroke="var(--hairline)" strokeWidth="1" strokeDasharray="2 3" />)}
      <path d={`M${PLOT.right} ${V_PLOT.bottom} V${V_PLOT.bottom + 4}`} stroke="var(--muted)" strokeWidth="1" opacity=".55" />
      {/* Ghosted future, then the solid past. */}
      {/* Opacities keep the dashed future at 3:1 or more against Panel in both themes (x: 3.7 light, 5.1 dark; v: 3.4, 4.0). */}
      <path d={xPath(t, travel)} fill="none" stroke="var(--ink)" strokeWidth="1.5" strokeDasharray="3 3" opacity=".55" />
      <path d={vPath(t, travel)} fill="none" stroke="var(--accent)" strokeWidth="1.5" strokeDasharray="3 3" opacity=".7" />
      {t > 0 && <path d={xPath(0, t)} fill="none" stroke="var(--ink)" strokeWidth="2" strokeLinecap="round" />}
      {t > 0 && <path d={vPath(0, t)} fill="none" stroke="var(--accent)" strokeWidth="2" strokeLinecap="round" />}
      {/* The canvas's equal-time dots, on the x(t) curve: growing rises for equal steps of t. */}
      {Array.from({ length: steps }, (_, index) => { const time = (index + 1) / steps * travel; return time <= t + 1e-6 ? <circle key={index} cx={X(time)} cy={Y(X_PLOT, motion(time).x, xRange)} r="2.5" fill="var(--muted)" stroke="var(--panel)" strokeWidth="1" /> : null; })}
      {/* The cursor: one full-strength line through both plots, with a grab handle where it meets the t-axis. */}
      {[X_PLOT, V_PLOT].map((plot) => <path key={`cursor-${plot.top}`} d={`M${cursor} ${plot.top - 4} V${plot.bottom}`} stroke="var(--accent)" strokeWidth="1.5" />)}
      <rect x={cursor - 4} y={V_PLOT.bottom} width="8" height="8" rx="2" fill="var(--accent)" stroke="var(--panel)" strokeWidth="1.5" />
      <circle cx={cursor} cy={Y(X_PLOT, now.x, xRange)} r="4.5" fill="var(--ink)" stroke="var(--panel)" strokeWidth="2" />
      <circle cx={cursor} cy={Y(V_PLOT, now.v, vRange)} r="4.5" fill="var(--accent)" stroke="var(--panel)" strokeWidth="2" />
    </svg>
  </div>;
}

/** The time track and its linked graphs, for an answer that moves, once the gauge has drawn. */
export function TimeControls({ analyze }: { analyze: AnalyzeScene }) {
  const sliderRef = useRef<HTMLDivElement>(null);
  const { playback, barStart, analyzeLayout } = analyze;
  if (!playback.answer?.supported || !analyzeLayout.track || playback.elapsed < barStart) return null;
  const focusSlider = () => sliderRef.current?.focus({ preventScroll: true });
  return <><TimeTrack analyze={analyze} sliderRef={sliderRef} /><TimeGraphs analyze={analyze} focusSlider={focusSlider} /></>;
}
