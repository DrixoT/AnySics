import { useRef } from "react";
import type { KeyboardEvent, PointerEvent } from "react";
import { logEvent } from "../events";
import { GRAPH_SIZE, THUMB_WIDTH, kinematics, roundTime } from "./timeline";
import type { AnalyzeScene } from "./useAnalyzeScene";

type Source = "thumb" | "plot";
const STEP = 0.05;

/** One drag on a time control (or a run of key presses, until the thumb loses focus): seek on every move, log the `t` reached once on release. */
function useScrub(analyze: AnalyzeScene, source: Source, toTime: (event: PointerEvent<Element>, grab: number) => number) {
  const last = useRef<number | null>(null), grab = useRef(0);
  const seek = (t: number) => { last.current = t; analyze.playback.seek(t); };
  const release = () => { if (last.current === null) return; logEvent("scrub", { t: Number(last.current.toFixed(2)), source }); last.current = null; };
  return {
    seek, release,
    onPointerDown: (event: PointerEvent<HTMLElement>, offset = 0) => {
      if (event.button !== 0) return;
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
function TimeTrack({ analyze }: { analyze: AnalyzeScene }) {
  const { t, travel, playback: { answer }, analyzeLayout: { track } } = analyze, length = (track?.width ?? 0) - THUMB_WIDTH;
  const scrub = useScrub(analyze, "thumb", (event, grab) => clamp01((event.clientX - event.currentTarget.getBoundingClientRect().left - THUMB_WIDTH / 2 - grab) / length) * travel);
  if (!track) return null;
  const at = clamp01(t / travel) * length;
  // Screen readers hear where the bodies are and how fast they go, since the graphs and the v labels are not in the page text.
  const now = kinematics(answer?.acceleration ?? 0, roundTime(t)), valueText = `t = ${seconds(t)} s, x = ${now.x.toFixed(2)} m, v = ${now.v.toFixed(2)} m/s`;
  const onKeyDown = (event: KeyboardEvent<HTMLDivElement>) => {
    const step = event.shiftKey ? STEP * 5 : STEP;
    const next = { ArrowRight: t + step, ArrowUp: t + step, ArrowLeft: t - step, ArrowDown: t - step, PageUp: t + step * 5, PageDown: t - step * 5, Home: 0, End: travel }[event.key];
    if (next === undefined) return;
    event.preventDefault(); event.stopPropagation();
    scrub.seek(Math.max(0, Math.min(travel, next)));
  };
  return <div className="analyze-time-track analyze-time-in absolute z-30 touch-none select-none" style={{ left: track.x, top: track.y, width: track.width, height: track.height }}
    onPointerDown={(event) => { const thumb = (event.target as HTMLElement).closest("[role=slider]"); scrub.onPointerDown(event, thumb ? event.clientX - thumb.getBoundingClientRect().left - THUMB_WIDTH / 2 : 0); }}
    onPointerMove={scrub.onPointerMove} onPointerUp={scrub.release} onPointerCancel={scrub.release} onLostPointerCapture={scrub.release}>
    {/* The rail matches the net-pull gauge; ticks mark the eight equal time steps of the motion dots. */}
    <div aria-hidden="true" className="absolute top-[25px] h-[6px] rounded-[3px] border border-hairline bg-paper" style={{ left: THUMB_WIDTH / 2, right: THUMB_WIDTH / 2 }}>
      <div className="absolute inset-y-[-1px] left-[-1px] rounded-[3px] bg-accent" style={{ width: at + 2 }} />
      {Array.from({ length: 7 }, (_, index) => <span key={index} className={`absolute top-[-6px] h-[4px] w-px ${(index + 1) / 8 <= t / travel ? "bg-accent" : "bg-muted opacity-60"}`} style={{ left: (index + 1) / 8 * length - 1.5 }} />)}
    </div>
    <div role="slider" tabIndex={0} aria-label="Time" title="Time" aria-valuemin={0} aria-valuemax={Number(seconds(travel))} aria-valuenow={Number(seconds(t))} aria-valuetext={valueText}
      className="analyze-time-thumb absolute top-[6px] flex h-11 items-center justify-center gap-1 rounded-[8px] border bg-panel font-mono text-[13px] tabular-nums text-ink shadow-sm"
      style={{ width: THUMB_WIDTH, transform: `translateX(${at}px)` }} onKeyDown={onKeyDown} onBlur={scrub.release}>
      <span>t</span><span className="text-muted">=</span><span>{seconds(t)}</span><span className="text-muted">s</span>
    </div>
  </div>;
}

// Card geometry (px): two stacked plots sharing one time axis scale.
// Each plot has a header row (its symbol on the left, its end value on the right); one `t` and the end time close the shared axis.
const PLOT = { left: 26, right: GRAPH_SIZE.width - 24 }, X_PLOT = { top: 32, bottom: 80 }, V_PLOT = { top: 114, bottom: 162 };

/** x(t) and v(t) of the AI's answer, solid up to `t` and ghosted after, with one cursor through both. Dragging either scrubs `t`. */
function TimeGraphs({ analyze }: { analyze: AnalyzeScene }) {
  const { t, travel, playback: { answer }, analyzeLayout: { graphs } } = analyze;
  const scrub = useScrub(analyze, "plot", (event) => clamp01((event.clientX - event.currentTarget.getBoundingClientRect().left - PLOT.left) / (PLOT.right - PLOT.left)) * travel);
  if (!graphs || !answer) return null;
  const a = answer.acceleration, end = kinematics(a, travel);
  const X = (time: number) => PLOT.left + (PLOT.right - PLOT.left) * time / travel;
  const Y = (plot: { top: number; bottom: number }, value: number, max: number) => plot.bottom - (plot.bottom - plot.top) * (max ? value / max : 0);
  const xPath = (from: number, to: number) => Array.from({ length: 25 }, (_, index) => { const time = from + (to - from) * index / 24; return `${index ? "L" : "M"}${X(time).toFixed(1)} ${Y(X_PLOT, kinematics(a, time).x, end.x).toFixed(1)}`; }).join(" ");
  const vPath = (from: number, to: number) => `M${X(from)} ${Y(V_PLOT, a * from, end.v)} L${X(to)} ${Y(V_PLOT, a * to, end.v)}`;
  const now = kinematics(a, t), cursor = X(t);
  const axes = (plot: { top: number; bottom: number }) => <path d={`M${PLOT.left} ${plot.top - 4} V${plot.bottom} H${PLOT.right + 6}`} fill="none" stroke="var(--muted)" strokeWidth="1" opacity=".55" />;
  const value = (y: number, number: string, unit: string) => <text x={PLOT.right} y={y} textAnchor="end" className="font-mono tabular-nums" fontSize="12" fill="var(--ink)">{number}<tspan fill="var(--muted)"> {unit}</tspan></text>;
  return <div title="Motion" aria-hidden="true" className="analyze-graphs analyze-time-in absolute z-20 touch-none select-none rounded-[8px] border border-hairline bg-panel" style={{ left: graphs.x, top: graphs.y, width: graphs.width, height: graphs.height }}
    onPointerDown={(event) => scrub.onPointerDown(event)} onPointerMove={scrub.onPointerMove} onPointerUp={scrub.release} onPointerCancel={scrub.release} onLostPointerCapture={scrub.release}>
    <svg width={graphs.width} height={graphs.height} viewBox={`0 0 ${GRAPH_SIZE.width} ${GRAPH_SIZE.height}`} className="block overflow-visible">
      {axes(X_PLOT)}{axes(V_PLOT)}
      <text x={12} y={X_PLOT.top - 10} className="font-mono" fontSize="13" fill="var(--ink)">x</text>
      <text x={12} y={V_PLOT.top - 10} className="font-mono" fontSize="13" fill="var(--ink)">v</text>
      <text x={PLOT.right + 9} y={V_PLOT.bottom + 4} className="font-mono" fontSize="13" fill="var(--ink)">t</text>
      {value(X_PLOT.top - 10, end.x.toFixed(2), "m")}
      {value(V_PLOT.top - 10, end.v.toFixed(2), "m/s")}
      {value(GRAPH_SIZE.height - 10, seconds(travel), "s")}
      {/* End-value guides: the curves finish on these levels. */}
      {[X_PLOT, V_PLOT].map((plot) => <path key={`guide-${plot.top}`} d={`M${PLOT.left} ${plot.top} H${PLOT.right}`} stroke="var(--hairline)" strokeWidth="1" strokeDasharray="2 3" />)}
      <path d={`M${PLOT.right} ${V_PLOT.bottom} V${V_PLOT.bottom + 4}`} stroke="var(--muted)" strokeWidth="1" opacity=".55" />
      {/* Ghosted future, then the solid past. */}
      <path d={xPath(t, travel)} fill="none" stroke="var(--ink)" strokeWidth="1.5" strokeDasharray="3 3" opacity=".35" />
      <path d={vPath(t, travel)} fill="none" stroke="var(--accent)" strokeWidth="1.5" strokeDasharray="3 3" opacity=".4" />
      {t > 0 && <path d={xPath(0, t)} fill="none" stroke="var(--ink)" strokeWidth="2" strokeLinecap="round" />}
      {t > 0 && <path d={vPath(0, t)} fill="none" stroke="var(--accent)" strokeWidth="2" strokeLinecap="round" />}
      {/* The canvas's equal-time dots, on the x(t) curve: growing rises for equal steps of t. */}
      {Array.from({ length: 8 }, (_, index) => { const time = (index + 1) / 8 * travel; return time <= t + 1e-6 ? <circle key={index} cx={X(time)} cy={Y(X_PLOT, kinematics(a, time).x, end.x)} r="2.5" fill="var(--muted)" stroke="var(--panel)" strokeWidth="1" /> : null; })}
      <path d={`M${cursor} ${X_PLOT.top - 6} V${V_PLOT.bottom}`} stroke="var(--accent)" strokeWidth="1" opacity=".5" />
      <circle cx={cursor} cy={Y(X_PLOT, now.x, end.x)} r="4.5" fill="var(--ink)" stroke="var(--panel)" strokeWidth="2" />
      <circle cx={cursor} cy={Y(V_PLOT, now.v, end.v)} r="4.5" fill="var(--accent)" stroke="var(--panel)" strokeWidth="2" />
    </svg>
  </div>;
}

/** The time track and its linked graphs, for an answer that moves, once the gauge has drawn. */
export function TimeControls({ analyze }: { analyze: AnalyzeScene }) {
  const { playback, barStart, analyzeLayout } = analyze;
  if (!playback.answer?.supported || !analyzeLayout.track || playback.elapsed < barStart) return null;
  return <><TimeTrack analyze={analyze} /><TimeGraphs analyze={analyze} /></>;
}
