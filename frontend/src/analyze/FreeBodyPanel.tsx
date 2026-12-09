import { useEffect, useState } from "react";
import { Check, Warning, X } from "@phosphor-icons/react";
import type { Scene } from "../scene/types";
import type { Analysis } from "./api";
import { freeBodyOf, useFreeBody, type FreeBody, type FreeBodyForce } from "./freeBody";
import { freeBodyAnswerAt } from "./oscillation";
import { CAR_CABIN, CAR_CHASSIS, CAR_WHEELS } from "../scene/geometry";

/** A car as the diagram draws its body: the canvas's own outline, 24 wide like the block, on its two wheels. */
function CarMark({ x, y, tilt }: { x: number; y: number; tilt: number }) {
  const k = 24 / 56, cabin = Array.from({ length: 4 }, (_, index) => `${CAR_CABIN[index * 2] * k} ${CAR_CABIN[index * 2 + 1] * k}`);
  const path = `M${-12} ${CAR_CHASSIS.top * k} L${cabin.join(" L")} L${12} ${CAR_CHASSIS.top * k} L${12} ${CAR_CHASSIS.bottom * k} L${-12} ${CAR_CHASSIS.bottom * k} Z`;
  return <g transform={`translate(${x} ${y}) rotate(${-tilt})`}>
    <path d={path} fill="var(--panel)" stroke="var(--ink)" strokeWidth={1.6} strokeLinejoin="round" />
    {[-1, 1].map((side) => <circle key={side} cx={side * CAR_WHEELS.x * k} cy={CAR_WHEELS.y * k} r={CAR_WHEELS.radius * k} fill="var(--panel)" stroke="var(--ink)" strokeWidth={1.4} />)}
  </g>;
}

const W = 288, H = 208, C = { x: W / 2, y: H / 2 }, MARGIN = 10;
const rad = (deg: number) => deg * Math.PI / 180;
/** A direction in the physical frame (y up) as an SVG step (y down). */
export const step = (deg: number, length: number) => ({ x: Math.cos(rad(deg)) * length, y: -Math.sin(rad(deg)) * length });
/** A force's colour; a force no real body feels (the force of motion) draws muted, as on the canvas. */
const colour = (force: FreeBodyForce) => `var(--force-${force.type}, var(--muted))`;
/** How far from the centre a direction can go and stay inside the drawing, with a margin for its label. */
function room(deg: number) {
  const d = step(deg, 1), reach = (delta: number, low: number, high: number) => delta > 1e-9 ? (high - MARGIN) / delta : delta < -1e-9 ? (low + MARGIN) / delta : Infinity;
  return Math.min(reach(d.x, -C.x, W - C.x), reach(d.y, -C.y, H - C.y));
}

export function ArrowLine({ from, to, color, dashed = false, width = 2.5, opacity = 1 }: { from: { x: number; y: number }; to: { x: number; y: number }; color: string; dashed?: boolean; width?: number; opacity?: number }) {
  const angle = Math.atan2(to.y - from.y, to.x - from.x), head = 8, wing = 4;
  const base = { x: to.x - Math.cos(angle) * head, y: to.y - Math.sin(angle) * head };
  const side = { x: -Math.sin(angle) * wing, y: Math.cos(angle) * wing };
  return <g opacity={opacity}>
    <line x1={from.x} y1={from.y} x2={base.x} y2={base.y} stroke={color} strokeWidth={width} strokeDasharray={dashed ? "4 3" : undefined} strokeLinecap="round" />
    <path d={`M${to.x},${to.y} L${base.x + side.x},${base.y + side.y} L${base.x - side.x},${base.y - side.y} Z`} fill={dashed ? "none" : color} stroke={color} strokeWidth={1.2} />
  </g>;
}

/**
 * The diagram: the block at the centre, its forces from the centre (length by size), the two axes (∥ and ⊥, or the
 * student's x and y), the parts of any force that lies along neither, and `a` (along ∥ unless `accelDeg` says otherwise).
 */
export function Diagram({ view, axisNames = ["∥", "⊥"], accelDeg, label, height = H }: { view: FreeBody; axisNames?: [string, string]; accelDeg?: number; label?: string; height?: number }) {
  const largest = Math.max(...view.forces.map(({ magnitude }) => magnitude), 1e-6);
  // Length by size, never so long that the arrow's label leaves the drawing.
  const reach = (magnitude: number, deg: number) => Math.min(20 + 48 * magnitude / largest, room(deg) - 14);
  const axes = view.hanging ? [{ deg: view.axisDeg, name: "" }] : [{ deg: view.axisDeg, name: axisNames[0] }, { deg: view.acrossDeg, name: axisNames[1] }];
  const tilt = view.slopeDeg ?? 0;
  return <svg width={W} height={height} viewBox={`0 0 ${W} ${H}`} role="img" aria-label={label ?? `Free-body diagram of ${view.shape} ${view.label}: ${view.forces.map((force) => `${force.symbol} ${force.magnitude.toFixed(1)} N`).join(", ")}`} className="block">
    {axes.map(({ deg, name }) => {
      const out = step(deg, room(deg) - 12), back = step(deg + 180, room(deg + 180)), label = step(deg, room(deg) - 2);
      return <g key={name || "vertical"}>
        <line x1={C.x + back.x} y1={C.y + back.y} x2={C.x + out.x} y2={C.y + out.y} stroke="var(--hairline)" strokeWidth={1.2} strokeDasharray="3 3" />
        {name && <text x={C.x + label.x} y={C.y + label.y + 4} textAnchor="middle" className="fill-muted font-mono text-[12px]">{name}</text>}
      </g>;
    })}
    {view.forces.map((force, index) => {
      const split = Math.abs(force.along) > 0.05 && Math.abs(force.across) > 0.05;
      if (!split) return null;
      const scale = reach(force.magnitude, force.angleDeg) / force.magnitude;
      const along = step(view.axisDeg, force.along * scale), across = step(view.acrossDeg, force.across * scale);
      return <g key={`parts-${index}`}>
        <ArrowLine from={C} to={{ x: C.x + along.x, y: C.y + along.y }} color={colour(force)} dashed width={1.5} opacity={.7} />
        <ArrowLine from={C} to={{ x: C.x + across.x, y: C.y + across.y }} color={colour(force)} dashed width={1.5} opacity={.7} />
      </g>;
    })}
    {view.shape === "block"
      ? <rect x={C.x - 12} y={C.y - 12} width={24} height={24} rx={3} transform={`rotate(${-tilt} ${C.x} ${C.y})`} fill="var(--panel)" stroke="var(--ink)" strokeWidth={1.6} />
      : view.shape === "car" ? <CarMark x={C.x} y={C.y} tilt={tilt} />
      : <circle cx={C.x} cy={C.y} r={12} fill="var(--panel)" stroke="var(--ink)" strokeWidth={1.6} />}
    {view.forces.map((force, index) => {
      const length = reach(force.magnitude, force.angleDeg), tip = step(force.angleDeg, length), label = step(force.angleDeg, length + 12);
      return <g key={`force-${index}`}>
        <ArrowLine from={C} to={{ x: C.x + tip.x, y: C.y + tip.y }} color={colour(force)} />
        <text x={C.x + label.x} y={C.y + label.y + 4} textAnchor="middle" fill={colour(force)} paintOrder="stroke" stroke="var(--panel)" strokeWidth={4} strokeLinejoin="round" className="font-mono text-[12px]">{force.symbol}</text>
      </g>;
    })}
    {Math.abs(view.accel) >= 0.005 && (() => {
      const deg = accelDeg ?? view.axisDeg, side = step(deg + 90, view.hanging ? 30 : -30), from = { x: C.x + side.x + step(deg, 16).x, y: C.y + side.y + step(deg, 16).y }, to = { x: from.x + step(deg, 40).x, y: from.y + step(deg, 40).y };
      return <g><ArrowLine from={from} to={to} color="var(--accent)" dashed width={2} /><text x={to.x + step(deg, 10).x} y={to.y + step(deg, 10).y + 4} textAnchor="middle" className="fill-accent font-mono text-[12px]">a</text></g>;
    })()}
  </svg>;
}

/**
 * The free-body view, opened by clicking a block in Analyze: the block on its own with its forces, and ΣF = m·a written
 * out along and across its line of motion with the answer's numbers. A tick says the numbers add up; when they do not,
 * the answer the AI gave breaks Newton's second law, and the view says so.
 */
export function FreeBodyPanel({ scene, answer, t }: { scene: Scene; answer: Analysis | null; t: number }) {
  const bodyId = useFreeBody((state) => state.bodyId), close = useFreeBody((state) => state.close);
  // A new answer or scene closes the view; it belongs to the answer it was opened on.
  useEffect(() => { close(); }, [answer, scene, close]);
  if (!bodyId || !answer?.supported) return null;
  const shown = freeBodyAnswerAt(scene, answer, t);
  const view = freeBodyOf(scene, shown, bodyId);
  if (!view) return null;
  const balanced = view.rows.every(({ balanced }) => balanced) && (view.roll?.balanced ?? true);
  return <section aria-label={`Free-body diagram of ${view.shape} ${view.label}`} className="free-body absolute top-4 left-4 z-30 w-[320px] rounded-[8px] border border-hairline bg-panel p-4 text-ink shadow-[0_12px_32px_color-mix(in_srgb,var(--ink)_12%,transparent)]">
    <div className="flex items-center justify-between">
      <h2 className="font-sans text-[14px] font-semibold">{view.shape[0].toUpperCase() + view.shape.slice(1)} {view.label} <span className="font-mono font-normal text-muted">{view.mass.toFixed(view.mass >= 1000 ? 0 : 1)} kg</span></h2>
      <button type="button" aria-label="Close the free-body diagram" onClick={close} className="-mr-2 inline-flex h-11 w-11 items-center justify-center rounded-[8px] text-muted hover:bg-ink/5 hover:text-ink"><X size={16} /></button>
    </div>
    <Diagram view={view} />
    <div className="mt-2 flex flex-col gap-2 font-mono text-[12px] leading-snug tabular-nums">
      {view.rows.map((row) => <div key={row.axis || "vertical"}>
        <div className="text-ink">{row.terms} = {row.rhs}</div>
        <div className="flex items-start gap-1.5 pl-3 text-muted">
          <span className="flex-1">{row.sum}<br />{row.rhs === "0" ? "should be 0 N" : `m·a = ${row.product}`}</span>
          {row.balanced ? <Check size={14} weight="bold" aria-label="adds up" className="mt-0.5 text-accent" /> : <Warning size={14} weight="bold" aria-label="does not add up" className="mt-0.5 text-signal" />}
        </div>
      </div>)}
      {view.roll && <div>
        <div className="text-ink">{view.roll.law}</div>
        <div className="flex items-start gap-1.5 pl-3 text-muted">
          <span className="flex-1">{view.roll.product}<br />{view.roll.friction}</span>
          {view.roll.balanced ? <Check size={14} weight="bold" aria-label="adds up" className="mt-0.5 text-accent" /> : <Warning size={14} weight="bold" aria-label="does not add up" className="mt-0.5 text-signal" />}
        </div>
      </div>}
    </div>
    <p className={`mt-3 font-sans text-[13px] leading-snug ${balanced ? "text-muted" : "text-signal"}`}>
      {balanced ? "The forces add up to m·a, so this answer obeys Newton's second law." : "These numbers do not add up, so the AI's answer breaks Newton's second law here."}
    </p>
  </section>;
}

const FBD_HINT_KEY = "anysics.coach.freebody";

/**
 * Once, after the first answer: where the free-body view is. It goes for good once the view has been opened. `noun` names
 * what to click: a block, or a body when a ball, a cylinder or a ring is on the board.
 */
export function FreeBodyHint({ show, noun = "block" }: { show: boolean; noun?: string }) {
  const bodyId = useFreeBody((state) => state.bodyId);
  const [seen, setSeen] = useState(() => { try { return localStorage.getItem(FBD_HINT_KEY) !== null; } catch { return true; } });
  useEffect(() => {
    if (!bodyId || seen) return;
    setSeen(true);
    try { localStorage.setItem(FBD_HINT_KEY, "1"); } catch { /* storage unavailable */ }
  }, [bodyId, seen]);
  if (!show || seen || bodyId) return null;
  return <div role="note" data-coach className="pointer-events-none absolute top-4 left-4 z-20 rounded-[8px] border border-hairline bg-panel px-3 py-2 font-sans text-[13px] text-ink shadow-sm">Click a {noun} to see its free-body diagram and ΣF = m·a.</div>;
}
