import type { SVGProps } from "react";
import type { Shape } from "../scene/types";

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
/** A body's axes as the canvas draws them: x and y from an origin, z out of the page (a dot in a ring) at the origin. */
export function AxesGlyph(props: GlyphProps) {
  return <svg {...base} {...props}><path d="M7 21h16m-4-3.5 4 3.5-4 3.5M7 21V5m-3.5 4L7 5l3.5 4" /><circle cx="7" cy="21" r="2.5" strokeWidth="1.5" /><circle cx="7" cy="21" r=".6" fill="currentColor" /></svg>;
}
/** The textbook spring: a wall post, a short lead, the zigzag, a short lead (the canvas draws the same shape). */
export function SpringGlyph(props: GlyphProps) {
  return <svg {...base} {...props}><path d="M4 7v14M4 14h3l2-5 3 10 3-10 3 10 3-10 2 5h3" /></svg>;
}
/** A ball: its outline and its shine at the upper left, as the canvas draws it. */
export function BallGlyph(props: GlyphProps) {
  return <svg {...base} {...props}><circle cx="14" cy="14" r="9" /><path d="M8.4 12a6 6 0 0 1 3.6-3.6" strokeWidth="1.5" opacity=".6" /></svg>;
}
/** A cylinder seen end on: its outline and the rim of its end face. */
export function CylinderGlyph(props: GlyphProps) {
  return <svg {...base} {...props}><circle cx="14" cy="14" r="9" /><circle cx="14" cy="14" r="6.5" strokeWidth="1.25" opacity=".6" /></svg>;
}
/** A ring: a thick rim around a hollow centre. */
export function RingGlyph(props: GlyphProps) {
  return <svg {...base} {...props}><circle cx="14" cy="14" r="7.25" strokeWidth="3.5" opacity=".3" /><circle cx="14" cy="14" r="9" /><circle cx="14" cy="14" r="5.5" /></svg>;
}
/** A car: a chassis with a cabin on two wheels, as the canvas draws it. */
export function CarGlyph(props: GlyphProps) {
  return <svg {...base} {...props}><path d="M8 13.5 10.5 9h7l3 4.5" strokeWidth="1.75" /><rect x="4" y="13.5" width="20" height="5" rx="1.5" /><circle cx="9" cy="20.5" r="2.5" fill="currentColor" strokeWidth="1" /><circle cx="19" cy="20.5" r="2.5" fill="currentColor" strokeWidth="1" /></svg>;
}
/** A pendulum on its stand: the foot, the post and the arm out to the hook, and a ball pulled out on its rope. */
export function PendulumGlyph(props: GlyphProps) {
  return <svg {...base} {...props}><path d="M3 25h8M7 25V4h12" /><path d="M19 4l3 11" strokeWidth="1.5" /><circle cx="23" cy="19" r="4" /></svg>;
}
/** A seesaw: its plank tipped on a fulcrum that stands on its own ground. */
export function SeesawGlyph(props: GlyphProps) {
  return <svg {...base} {...props}><path d="M3 15 25 9.5" /><path d="M14 13l-4.5 8h9Z" /><path d="M4 21h20" /></svg>;
}
/** The fluid a scene is in: a tank's walls and floor with waves across it, a body sinking in it. */
export function MediumGlyph(props: GlyphProps) {
  return <svg {...base} {...props}><path d="M4 5v18c0 .6.4 1 1 1h18c.6 0 1-.4 1-1V5" /><path d="M7 10c2.3-1.6 4.7-1.6 7 0s4.7 1.6 7 0" strokeWidth="1.75" /><rect x="11" y="15" width="6" height="6" rx="1" strokeWidth="1.75" /></svg>;
}
/** A row of dominoes standing on end, the first one tipping into the next, each with its middle line. */
export function DominoesGlyph(props: GlyphProps) {
  return <svg {...base} {...props}><path d="M2 24h24" /><g strokeWidth="1.75"><rect x="3.5" y="10" width="4" height="14" rx="1" transform="rotate(24 7.5 24)" /><rect x="12" y="10" width="4" height="14" rx="1" /><rect x="19.5" y="10" width="4" height="14" rx="1" /></g><path d="M12.8 17h2.4M20.3 17h2.4" strokeWidth="1" /></svg>;
}
/** A wall of bricks laid in courses on the ground, each course's joints halfway along the one under it. */
export function BricksGlyph(props: GlyphProps) {
  return <svg {...base} {...props}><path d="M2 24h24" /><rect x="5" y="7" width="18" height="17" rx="1" /><path d="M5 12.7h18M5 18.3h18M14 7v5.7M9.5 12.7v5.6M18.5 12.7v5.6M14 18.3V24" strokeWidth="1.5" /></svg>;
}
/**
 * A block tied to a post at one end of its surface (`end` 0 the surface's start, 1 its far end), tilted as the surface
 * is: the surface line, the post standing at that end, the block and the rope between them, as the canvas draws them.
 */
export function PostEndGlyph({ end, angleDeg, ...props }: GlyphProps & { end: 0 | 1; angleDeg: number }) {
  // Drawn with the post at the start (left); the far end's is its mirror.
  return <svg {...base} {...props}><g transform={`rotate(${-angleDeg} 14 14)`}><g transform={end === 1 ? "matrix(-1 0 0 1 28 0)" : undefined}>
    <path d="M3 20h22M5 20V9M5 16h8" /><path d="M5 11.5 2.5 14M5 15.5 2.5 18" strokeWidth="1.5" /><rect x="13" y="12" width="8" height="8" rx="1" />
  </g></g></svg>;
}
/** A body's glyph by its shape. */
export function ShapeGlyph({ shape, ...props }: GlyphProps & { shape: Shape }) {
  const Glyph = { block: BlockGlyph, ball: BallGlyph, cylinder: CylinderGlyph, ring: RingGlyph, car: CarGlyph }[shape];
  return <Glyph {...props} />;
}
