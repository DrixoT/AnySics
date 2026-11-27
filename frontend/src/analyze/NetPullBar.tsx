import { LockSimple } from "@phosphor-icons/react";
import { useEffect, useRef, useState } from "react";
import { Feedback } from "../canvas/Feedback";
import { barWidths } from "./barWidths";

type Box = { x: number; y: number };

/**
 * The pull along the motion F∥ (Ink; the drive before friction, not the net force ΣF) against the friction limit
 * μsN (the Friction tick). The part of F∥ inside the hatched capacity is faint; only the excess beyond the tick is
 * solid (and pulses once), because only the excess drives the motion.
 */
/** F with a parallel mark drawn as two strokes: Geist Mono has no U+2225 glyph, and the fallback renders a single bar. */
/** F with a subscript parallel mark: two 0.75px strokes, ~70% of the cap height, standing on the baseline. */
function DriveSymbol() {
  return <span className="whitespace-nowrap">F<svg aria-hidden="true" width="0.36em" height="0.5em" viewBox="0 0 4 6" className="ml-px inline align-baseline"><path d="M1 0v6M3 0v6" stroke="currentColor" strokeWidth="0.75" vectorEffect="non-scaling-stroke" /></svg></span>;
}

export function NetPullBar({ drive, friction, regime, progress, hint, hintVisible = true, gauge, hintAt, tokens, onHintMeasured, full, pulse = true, bar = true }: {
  drive: number;
  friction: number;
  regime: "static" | "moving";
  progress: number;
  hint?: string;
  hintVisible?: boolean;
  gauge: Box;
  hintAt: Box & { pointer: "up" | "left" | "right" };
  tokens: { friction: string; ink: string };
  onHintMeasured: (size: { width: number; height: number }) => void;
  /** The pull the track's full width stands for, held over a live run so the friction capacity never jumps. */
  full?: number;
  /** Whether the excess pulses once as it fills (only at the release of a live run). */
  pulse?: boolean;
  /** False when one pull against one friction limit does not tell the story (a block on another): the hint stands alone. */
  bar?: boolean;
}) {
  const hintRef = useRef<HTMLDivElement>(null);
  const [showValues, setShowValues] = useState(false);
  useEffect(() => {
    const element = hintRef.current;
    if (!element) return;
    const observer = new ResizeObserver(([entry]) => onHintMeasured({ width: entry.contentRect.width, height: entry.contentRect.height }));
    observer.observe(element);
    return () => observer.disconnect();
  }, [onHintMeasured, hint]);
  const { pull, frictionWidth, driveWidth, insideWidth, excessWidth } = barWidths(drive, friction, progress, full);
  return <>
    {bar && <div tabIndex={0} role="button" aria-label={`Pull along the motion ${pull.toFixed(1)} N against friction limit ${friction.toFixed(1)} N`} title="Forces" onFocus={() => setShowValues(true)} onBlur={() => setShowValues(false)} onMouseEnter={() => setShowValues(true)} onMouseLeave={() => setShowValues(false)} onClick={() => setShowValues((value) => !value)} onKeyDown={(event) => { if (event.key === "Enter" || event.key === " ") { event.preventDefault(); setShowValues((value) => !value); } }} className="absolute z-20 min-h-11 cursor-pointer outline-none focus-visible:ring-2 focus-visible:ring-accent" style={{ left: gauge.x, top: gauge.y, width: 248 }}>
      <div className="relative mt-4 h-[10px] w-[240px] overflow-visible rounded-[5px] border border-hairline bg-paper">
        <div className="absolute inset-y-[1px] left-0" style={{ width: frictionWidth, background: `repeating-linear-gradient(135deg, ${tokens.friction}, ${tokens.friction} 2px, transparent 2px, transparent 5px)` }} />
        <div className="absolute inset-y-0 left-0 rounded-l-[4px]" style={{ width: insideWidth, background: tokens.ink, opacity: 0.45 }} />
        {excessWidth > 0 && <div className={`absolute inset-y-0 rounded-r-[4px] ${progress >= 1 && pulse ? "analyze-excess" : ""}`} style={{ left: frictionWidth, width: excessWidth, background: tokens.ink }} />}
        {friction > 0 && <span aria-hidden="true" className="absolute -top-[4px] h-[18px] w-px bg-force-friction" style={{ left: frictionWidth }} />}
        {regime === "static" && <span aria-hidden="true" className="absolute -top-[38px] z-10 flex h-4 w-5 -translate-x-1/2 items-center justify-center rounded-[3px] border border-hairline bg-panel" style={{ left: frictionWidth, color: tokens.ink }}><LockSimple size={14} weight="regular" /></span>}
      </div>
      {friction > 0 && <span className="absolute top-[28px] -translate-x-1/2 font-mono text-[12px] leading-none" style={{ left: Math.max(12, Math.min(228, frictionWidth)), color: tokens.friction }}>μsN</span>}
      <span className="absolute top-0 font-mono text-[12px]" style={{ left: Math.min(230, driveWidth + 3), color: tokens.ink }}><DriveSymbol /></span>
      {showValues && <div className="absolute top-[-24px] left-0 flex gap-2 rounded-[8px] border border-hairline bg-panel px-2 py-1 font-mono text-[11px] tabular-nums"><span style={{ color: tokens.ink }}><DriveSymbol /> = {pull.toFixed(1)} N</span><span style={{ color: tokens.friction }}>μsN = {friction.toFixed(1)} N</span></div>}
    </div>}
    {hint && <div ref={hintRef} className={`absolute ${hintAt.pointer === "right" ? "analyze-hint-right" : ""} ${bar ? "" : "analyze-hint-bare"}`} style={{ left: hintAt.x, top: hintAt.y, width: 320, visibility: hintVisible ? "visible" : "hidden", pointerEvents: "none" }}>
      <Feedback issue={{ code: "analyze-hint", message: hint }} pointer={hintAt.pointer === "up" ? "up" : "left"} style={{ position: "relative", left: 0, top: 0, width: 320, maxWidth: "52ch", minWidth: 320 }} />
    </div>}
  </>;
}
