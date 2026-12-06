import { useEffect, useRef, useState } from "react";
import type { CSSProperties } from "react";
import { useSceneStore } from "../scene/store";
import { beginGesture, cancelGesture, endGesture, useHistory } from "../scene/history";
import type { Scene } from "../scene/types";
import { isWall } from "../scene/geometry";
export type Kind = "mass" | "pulleyMass" | "angle" | "muS" | "muK" | "force" | "k" | "g";
export const spec: Record<Kind, { symbol: string; unit: string; label: string; tip: string; step: number; min: number; max: number; digits: number }> = {
  mass: { symbol: "m", unit: "kg", label: "Mass in kilograms", tip: "Mass", step: .1, min: .1, max: 1000, digits: 1 },
  pulleyMass: { symbol: "M", unit: "kg", label: "Pulley mass in kilograms, 0 for a massless pulley", tip: "Pulley mass: 0 is massless, more makes it a disc the rope turns", step: .1, min: 0, max: 1000, digits: 1 }, angle: { symbol: "θ", unit: "°", label: "Angle in degrees", tip: "Angle", step: 1, min: -75, max: 75, digits: 0 },
  muS: { symbol: "μs", unit: "", label: "Static friction", tip: "Static", step: .01, min: 0, max: 1.5, digits: 2 }, muK: { symbol: "μk", unit: "", label: "Kinetic friction", tip: "Kinetic", step: .01, min: 0, max: 1.5, digits: 2 },
  force: { symbol: "F", unit: "N", label: "Force in newtons", tip: "Force", step: .5, min: 0, max: 1000, digits: 1 }, k: { symbol: "k", unit: "N/m", label: "Spring constant in newtons per metre", tip: "Stiffness", step: 1, min: 1, max: 2000, digits: 0 }, g: { symbol: "g", unit: "m/s²", label: "Gravity", tip: "Gravity", step: .1, min: 0, max: 100, digits: 1 },
};
export function Scrubber({ kind, id, value, style, onCommit, open = false, editable = true }: { kind: Kind; id?: string; value: number; style: CSSProperties; onCommit?: (value: number) => void; open?: boolean; editable?: boolean }) {
  const [editing, setEditing] = useState(false), [draft, setDraft] = useState(value.toFixed(spec[kind].digits));
  const start = useRef<{ x: number; value: number; moved: boolean } | null>(null), input = useRef<HTMLInputElement>(null), cfg = spec[kind];
  const update = (next: number) => { let clamped = Number(Math.min(cfg.max, Math.max(cfg.min, Math.round(next / cfg.step) * cfg.step)).toFixed(cfg.digits)); const holder = id ? useSceneStore.getState().scene.surfaces.find((item) => item.id === id) ?? useSceneStore.getState().scene.bodies.find((item) => item.id === id) : undefined; if (id && kind === "muS") clamped = Math.max(clamped, holder?.muK ?? 0); if (id && kind === "muK") clamped = Math.min(clamped, holder?.muS ?? 1.5); if (id) useSceneStore.getState().update(id, kind === "mass" || kind === "pulleyMass" ? { mass: clamped } : kind === "angle" ? { angleDeg: clamped } : kind === "force" ? { magnitude: clamped } : { [kind]: clamped }); else if (kind === "g") useSceneStore.getState().setGravity(clamped); onCommit?.(clamped); };
  useEffect(() => () => { if (start.current) endGesture(); }, []);
  useEffect(() => { if (editing) input.current?.focus(); }, [editing]);
  useEffect(() => { if (open && editable) { setDraft(value.toFixed(cfg.digits)); setEditing(true); } }, [open, editable]);
  const commit = () => { const parsed = Number(draft); if (!Number.isFinite(parsed) || parsed < cfg.min || parsed > cfg.max) return; update(parsed); setEditing(false); };
  const outOfRange = editing && (!Number.isFinite(Number(draft)) || Number(draft) < cfg.min || Number(draft) > cfg.max);
  const finish = () => { start.current = null; endGesture(); };
  return <div role="button" tabIndex={editable ? 0 : -1} title={cfg.tip} aria-label={cfg.label} aria-disabled={!editable}
    className={`build-scrubber absolute z-20 flex h-11 min-w-[120px] items-center gap-2 rounded-[8px] border bg-panel px-3 font-mono text-[13px] tabular-nums text-ink shadow-sm select-none focus-visible:outline focus-visible:outline-2 focus-visible:outline-accent active:-translate-y-px ${outOfRange ? "border-signal" : editing ? "border-accent" : "border-hairline"} cursor-ew-resize hover:border-accent`} style={style}
    onKeyDown={(event) => {
      if (!editable) return;
      if (event.key === "Escape" && start.current) { event.preventDefault(); event.stopPropagation(); start.current = null; cancelGesture(); return; }
      if (event.key === "Enter" || event.key === " ") { event.preventDefault(); setDraft(value.toFixed(cfg.digits)); setEditing(true); }
      else if (event.key.startsWith("Arrow") && !editing) { event.preventDefault(); update(value + (event.key === "ArrowUp" || event.key === "ArrowRight" ? cfg.step : -cfg.step)); }
    }}
    onPointerDown={(event) => {
      if (!editable || editing || event.button !== 0) return;
      beginGesture(); start.current = { x: event.clientX, value, moved: false }; event.currentTarget.setPointerCapture(event.pointerId);
    }}
    onPointerMove={(event) => {
      if (!editable || !start.current || !useHistory.getState().gesture) return;
      const delta = event.clientX - start.current.x;
      if (Math.abs(delta) >= 4) start.current.moved = true;
      if (start.current.moved) update(start.current.value + delta * cfg.step);
    }}
    onPointerUp={() => {
      if (start.current && !start.current.moved && useHistory.getState().gesture) { setDraft(value.toFixed(cfg.digits)); setEditing(true); }
      finish();
    }} onPointerCancel={finish} onLostPointerCapture={finish}>
    <span>{cfg.symbol}</span>{editing ? <input ref={input} aria-label={cfg.label} className="w-16 bg-transparent outline-none" value={draft} onChange={(event) => setDraft(event.target.value)} onBlur={commit} onKeyDown={(event) => { event.stopPropagation(); if (event.key === "Enter") commit(); if (event.key === "Escape") { setDraft(value.toFixed(cfg.digits)); setEditing(false); onCommit?.(value); } }} /> : <span>{kind === "force" ? String(Number(value.toFixed(1))) : value.toFixed(cfg.digits)}</span>}{cfg.unit && <span className="text-muted">{cfg.unit}</span>}
  </div>;
}
export function scrubberSpecs(scene: Scene, id: string | null) {
  const body = scene.bodies.find((item) => item.id === id), surface = scene.surfaces.find((item) => item.id === id), force = scene.appliedForces.find((item) => item.id === id);
  const spring = scene.springs.find((item) => item.id === id), pulley = scene.pulleys.find((item) => item.id === id);
  // A block on another block also carries the friction between the two.
  if (body?.onBodyId) return [{ kind: "mass" as const, id, value: body.mass }, { kind: "muS" as const, id, value: body.muS ?? 0 }, { kind: "muK" as const, id, value: body.muK ?? 0 }];
  if (body) return [{ kind: "mass" as const, id, value: body.mass }];
  // A wall has no angle to scrub: its end handle stands it up or tilts it back into a slope.
  if (surface) return [...(isWall(surface) ? [] : [{ kind: "angle" as const, id, value: surface.angleDeg }]), { kind: "muS" as const, id, value: surface.muS }, { kind: "muK" as const, id, value: surface.muK }];
  if (force) return [{ kind: "force" as const, id, value: force.magnitude }];
  if (spring) return [{ kind: "k" as const, id, value: spring.k }];
  if (pulley) return [{ kind: "pulleyMass" as const, id, value: pulley.mass ?? 0 }];
  return [];
}
