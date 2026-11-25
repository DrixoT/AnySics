import type { SVGProps } from "react";

type GlyphProps = SVGProps<SVGSVGElement>;
const base = { viewBox: "0 0 28 28", width: 28, height: 28, fill: "none", stroke: "currentColor", strokeWidth: 2, strokeLinecap: "round" as const, strokeLinejoin: "round" as const, "aria-hidden": true as const };

export function BlockGlyph(props: GlyphProps) {
  return <svg {...base} {...props}><rect x="5" y="5" width="18" height="18" rx="2" /></svg>;
}
export function SurfaceGlyph(props: GlyphProps) {
  return <svg {...base} {...props}><path d="M3 12h22M6 15l-3 4m9-4-3 4m9-4-3 4m9-4-3 4" /></svg>;
}
export function PulleyGlyph(props: GlyphProps) {
  return <svg {...base} {...props}><path d="M7 3h14M10 3v4m8-4v4" /><circle cx="14" cy="16" r="8" /><circle cx="14" cy="16" r="1" /></svg>;
}
export function RopeGlyph(props: GlyphProps) {
  return <svg {...base} {...props}><path d="M4 7c7 0 5 14 12 14 4 0 5-3 8-3" /><circle cx="4" cy="7" r="1.5" /><circle cx="24" cy="18" r="1.5" /></svg>;
}
export function AppliedGlyph(props: GlyphProps) {
  return <svg {...base} {...props}><path d="M4 14h18m-6-6 6 6-6 6" /><path d="M4 11v6c0 1 .7 1.7 1.6 1.7.5 0 .9-.2 1.2-.6.4 1 1.9 1.1 2.5.1.8.7 2.1.2 2.1-.9v-5.1c0-1.3-1.1-2.2-2.4-2.2H4Z" /></svg>;
}
/** The textbook spring: a wall post, a short lead, the zigzag, a short lead (the canvas draws the same shape). */
export function SpringGlyph(props: GlyphProps) {
  return <svg {...base} {...props}><path d="M4 7v14M4 14h3l2-5 3 10 3-10 3 10 3-10 2 5h3" /></svg>;
}
