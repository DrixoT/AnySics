import { useEffect, useMemo, useState } from "react";
import { regimes, type RegimeSegment } from "../analyze/api";
import type { Scene } from "../scene/types";
import { spec, type Kind } from "./Scrubber";
import { stripKey, stripPosition, stripRange, stripSentence, stripStates } from "./regimeStrip";

type Strip = { segments: RegimeSegment[]; label: string | null };
const cache = new Map<string, Strip>();
const WIDTH = 128;

/**
 * The regime strip under a value in Build: across the value's range, where the scene stays at rest (hatched, friction's
 * colour) and where it moves, and which way (Ink, then Cobalt), from the solver. A triangle marks the current value, and
 * each change of state carries its value, so the student sees how far a mass, an angle or μs is from tipping the scene.
 */
export function RegimeStrip({ scene, elementId, kind, value }: { scene: Scene; elementId: string; kind: Kind; value: number }) {
  const range = stripRange(kind, value), cfg = spec[kind];
  const key = range ? stripKey(scene, elementId, range.field, range.low, range.high, range.scale) : "";
  const [strip, setStrip] = useState<Strip | null>(() => cache.get(key) ?? null);
  const [failed, setFailed] = useState(false);

  useEffect(() => {
    if (!range) return;
    const hit = cache.get(key);
    if (hit) { setStrip(hit); setFailed(false); return; }
    const controller = new AbortController();
    // A drag of another value changes the scene many times a second: ask the solver once it settles.
    const timer = window.setTimeout(() => {
      regimes(scene, elementId, range.field, range.low, range.high, range.scale, controller.signal).then((result) => {
        const next = { segments: result.segments, label: result.label };
        cache.set(key, next); setStrip(next); setFailed(false);
      }, (error) => { if ((error as Error).name !== "AbortError") setFailed(true); });
    }, 220);
    return () => { window.clearTimeout(timer); controller.abort(); };
  }, [key]);

  const states = useMemo(() => strip ? stripStates(strip.segments) : [], [strip]);
  if (!range || failed) return null;
  const at = (number: number) => stripPosition(range, number) * WIDTH;
  const format = (number: number) => `${number.toFixed(cfg.digits)}${cfg.unit === "°" ? "°" : ""}`;
  // Only interior changes are labelled, and one that would crowd the previous label is left to the screen-reader sentence.
  const marks: { x: number; text: string }[] = [];
  for (const segment of strip?.segments.slice(1) ?? []) {
    const x = at(segment.start);
    if (marks.length && x - marks[marks.length - 1].x < 30) continue;
    marks.push({ x, text: format(segment.start) });
  }
  const sentence = strip ? stripSentence(cfg.symbol, cfg.unit, cfg.digits, strip.segments) : "";
  return <div role="group" aria-label={strip ? `Regime strip, ${sentence}` : "Regime strip, loading"} title={sentence} className="regime-strip relative w-36 rounded-[8px] border border-hairline bg-panel px-2 pt-3.5 pb-1.5 shadow-sm">
    <span aria-hidden="true" className="absolute top-0.5 left-2 font-mono text-[10px] leading-none text-muted">{cfg.symbol}</span>
    {!strip ? <div className="h-2 animate-pulse rounded-[3px] bg-hairline" style={{ width: WIDTH }} /> : <>
      <div className="relative h-2 overflow-hidden rounded-[3px] border border-hairline bg-paper" style={{ width: WIDTH }}>
        {strip.segments.map((segment, index) => {
          const state = states.find((item) => item.key === `${segment.regime}:${segment.way ?? ""}`)!;
          return <div key={index} className="absolute inset-y-0" style={{ left: at(segment.start), width: Math.max(1, at(segment.end) - at(segment.start)), background: state.hatched ? `repeating-linear-gradient(135deg, ${state.colour}, ${state.colour} 2px, transparent 2px, transparent 5px)` : state.colour }} />;
        })}
      </div>
      <span aria-hidden="true" className="regime-marker absolute top-1.5 h-0 w-0 border-x-[5px] border-t-[6px] border-x-transparent border-t-ink" style={{ left: 8 + at(value) - 5 }} />
      <div aria-hidden="true" className="relative mt-0.5 h-3 font-mono text-[10px] leading-none text-muted" style={{ width: WIDTH }}>
        {marks.map((mark) => <span key={mark.text} className="absolute -translate-x-1/2" style={{ left: Math.max(12, Math.min(WIDTH - 12, mark.x)) }}>{mark.text}</span>)}
      </div>
      <ul aria-hidden="true" className="mt-1 flex flex-col gap-0.5 font-sans text-[11px] leading-tight text-ink">
        {states.map((state) => <li key={state.key} className="flex items-center gap-1.5">
          <span className="inline-block h-2 w-2 shrink-0 rounded-[2px]" style={{ background: state.hatched ? `repeating-linear-gradient(135deg, ${state.colour}, ${state.colour} 1.5px, transparent 1.5px, transparent 3px)` : state.colour, border: state.hatched ? `1px solid ${state.colour}` : undefined }} />
          {state.words}
        </li>)}
      </ul>
    </>}
  </div>;
}
