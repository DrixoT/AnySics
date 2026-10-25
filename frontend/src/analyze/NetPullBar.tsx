import { LockSimple } from "@phosphor-icons/react";
import type { CSSProperties } from "react";

export function NetPullBar({ drive, friction, regime, progress, hint, style, tokens }: {
  drive: number;
  friction: number;
  regime: "static" | "moving";
  progress: number;
  hint?: string;
  style: CSSProperties;
  tokens: { friction: string; applied: string; ink: string; muted: string; panel: string; hairline: string };
}) {
  const scale = Math.max(drive, friction, 0.0001), frictionWidth = friction > 0 ? 280 * friction / scale : 0;
  const driveWidth = 280 * drive / scale * Math.max(0, Math.min(1, progress));
  const excessWidth = Math.max(0, driveWidth - frictionWidth);
  const pulse = regime === "moving" && excessWidth > 0 && progress >= 1;
  return <div className="pointer-events-none absolute z-20" style={{ ...style, width: 280 }}>
    {hint && <div role="status" className="feedback-popover absolute bottom-[22px] left-0 w-[340px] max-w-[min(340px,calc(100vw-32px))] rounded-[8px] border border-hairline bg-panel px-3 py-2 font-sans text-[14px] text-ink shadow-sm">{hint}</div>}
    <div className="relative h-[10px] w-[280px] overflow-visible rounded-[5px] border border-hairline bg-paper">
      <div className="absolute inset-y-0 left-0 rounded-l-[4px]" style={{ width: frictionWidth, background: tokens.friction }} />
      <div className="absolute inset-y-0 rounded-r-[4px]" style={{ left: 0, width: driveWidth, background: tokens.applied, opacity: 0.7 }} />
      {pulse && <div className="absolute inset-y-0 rounded-r-[4px]" style={{ left: frictionWidth, width: excessWidth, background: tokens.applied, animation: "analyze-excess 400ms ease-in-out 1" }} />}
      {regime === "static" && <span aria-hidden="true" className="absolute top-1/2 z-10 flex h-6 w-6 -translate-x-1/2 -translate-y-1/2 items-center justify-center" style={{ left: `${Math.min(280, driveWidth)}px`, color: tokens.ink }}><LockSimple size={16} weight="regular" /></span>}
    </div>
    {friction > 0 && <span className="absolute top-[14px] font-mono text-[12px]" style={{ left: Math.min(266, frictionWidth - 4), color: tokens.friction }}>f</span>}
    <span className="absolute top-[14px] font-mono text-[12px]" style={{ left: Math.max(0, Math.min(266, driveWidth - 6)), color: tokens.applied }}>F</span>
    <style>{"@keyframes analyze-excess{0%,100%{opacity:1}50%{opacity:.5}}"}</style>
  </div>;
}
