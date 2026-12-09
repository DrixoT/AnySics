import type { SVGProps } from "react";
import type { StudentForce } from "../analyze/api";
import { forceColor, forceSymbol } from "../canvas/forces";
import { useThemeTokens } from "../theme";

const base = { viewBox: "0 0 44 28", width: 44, height: 28, fill: "none", stroke: "currentColor", strokeWidth: 1.8, strokeLinecap: "round" as const, strokeLinejoin: "round" as const, "aria-hidden": true as const };
export const forceNames: Record<StudentForce["type"], string> = { gravity: "Weight", normal: "Normal force", friction: "Friction", tension: "Tension", applied: "Applied force", spring: "Spring force", buoyancy: "Buoyancy", drag: "Drag", motion: "Force of motion", air: "Air resistance", acceleration: "Acceleration" };

export function ForceGlyph({ type, ...props }: SVGProps<SVGSVGElement> & { type: StudentForce["type"] }) {
  const tokens = useThemeTokens(), ink = forceColor(type, tokens), mark = forceSymbol(type);
  return <svg {...base} {...props} style={{ color: ink, ...props.style }}>
    {/* The acceleration as Analyze draws it: dashed, with an open head, then its a. */}
    {type === "acceleration" ? <><path d="M3 14h22" strokeDasharray="4 3"/><path d="m19 8 7 6-7 6"/><text x="30" y="18" fill="currentColor" stroke="none" fontFamily="Geist Mono Variable, monospace" fontSize="11">{mark}</text></> : type === "motion" ? <g><path d="M4 14h19m-6-5 6 5-6 5"/><path d="M2 7h8M1 14h5M2 21h8"/></g> : type === "air" ? <g><path d="M3 8c6-5 10 5 16 0s10 5 16 0"/><path d="M3 14c6-5 10 5 16 0s10 5 16 0"/><path d="M3 20c6-5 10 5 16 0s10 5 16 0"/></g> : <><path d="M3 14h23m-7-6 7 6-7 6"/><text x="29" y="18" fill="currentColor" stroke="none" fontFamily="Geist Mono Variable, monospace" fontSize="11">{mark}</text></>}
  </svg>;
}
