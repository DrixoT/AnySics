import { LockSimple } from "@phosphor-icons/react";
import { useEffect, useRef } from "react";
import type { CSSProperties } from "react";
import { Feedback } from "../canvas/Feedback";

export function NetPullBar({ drive, friction, regime, progress, hint, hintVisible = true, style, tokens, onMeasured }: {
  drive: number;
  friction: number;
  regime: "static" | "moving";
  progress: number;
  hint?: string;
  hintVisible?: boolean;
  style: CSSProperties;
  tokens: { friction: string; applied: string; ink: string };
  onMeasured: (size: { width: number; height: number }) => void;
}) {
  const ref = useRef<HTMLDivElement>(null);
  useEffect(() => {
    const element = ref.current;
    if (!element) return;
    const observer = new ResizeObserver(([entry]) => onMeasured({ width: entry.contentRect.width, height: entry.contentRect.height }));
    observer.observe(element);
    return () => observer.disconnect();
  }, [onMeasured]);
  const fill = Math.max(0, Math.min(1, progress));
  const scale = Math.max(drive, friction, 0.0001), frictionWidth = friction > 0 ? 280 * friction / scale * fill : 0;
  const driveWidth = 280 * drive / scale * fill;
  const excessWidth = Math.max(0, driveWidth - frictionWidth);
  const pulse = regime === "moving" && excessWidth > 0 && progress >= 1;
  return <div ref={ref} className="pointer-events-none absolute z-20" style={{ ...style, width: "max-content" }}>
    <div className="relative h-[10px] w-[280px] overflow-visible rounded-[5px] border border-hairline bg-paper">
      <div className="absolute inset-y-[2px] left-0 rounded-l-[3px]" style={{ width: frictionWidth, background: tokens.friction }} />
      <div className="absolute inset-y-0 left-0 rounded-[4px]" style={{ width: driveWidth, background: tokens.applied }} />
      {pulse && <div className="absolute inset-y-0 rounded-r-[4px] analyze-excess" style={{ left: frictionWidth, width: excessWidth, background: tokens.applied }} />}
      {regime === "static" && <span aria-hidden="true" className="absolute -top-[38px] z-10 flex h-4 w-5 -translate-x-1/2 items-center justify-center rounded-[3px] border border-hairline bg-panel" style={{ left: `${Math.min(280, driveWidth)}px`, color: tokens.ink }}><LockSimple size={14} weight="regular" /></span>}
    </div>
    {friction > 0 && <span className={`absolute -translate-x-full font-mono text-[12px] ${Math.abs(frictionWidth - driveWidth) < 24 ? "top-[14px]" : "-top-[18px]"}`} style={{ left: Math.max(0, frictionWidth), color: tokens.friction }}>f</span>}
    <span className={`absolute -translate-x-full font-mono text-[12px] ${friction > 0 && Math.abs(frictionWidth - driveWidth) < 24 ? "-top-[18px]" : "top-[14px]"}`} style={{ left: Math.max(0, driveWidth), color: tokens.applied }}>F</span>
    {hint && <div style={{ visibility: hintVisible ? "visible" : "hidden", marginTop: 24 }}><Feedback issue={{ code: "analyze-hint", message: hint }} pointer="up" style={{ position: "relative", left: 0, top: 0, width: 320, maxWidth: "52ch", minWidth: 320 }} /></div>}
  </div>;
}
