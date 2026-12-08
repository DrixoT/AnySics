import { useEffect, useRef, useState } from "react";
import type { CSSProperties } from "react";
import { ArrowsHorizontal, ArrowsVertical } from "@phosphor-icons/react";
import { useSceneStore } from "../scene/store";
import { beginGesture, cancelGesture, endGesture, useHistory } from "../scene/history";
import type { Scene } from "../scene/types";
import { PENDULUM_REACH, PX_PER_METRE, isPendulum, isSeesaw, isWall, tiltSeesaw } from "../scene/geometry";
import { PIECE_LIMITS, SEESAW_TILT, TOP_SPEED, WIDEST_SWING, seesawTilt, swingOf } from "../scene/validate";
import { alongSurface, canMove, mostPieces, piecesSpot, speedAlong } from "./placement";
import { VOLUME_RANGE, inFluid, litres } from "../scene/fluids";

export type Kind = "mass" | "pulleyMass" | "angle" | "muS" | "muK" | "force" | "k" | "g" | "speed" | "vx" | "vy" | "swing" | "ropeLength" | "plankMass" | "pivot" | "tilt" | "count" | "rows" | "pieceMass" | "volume";
/**
 * A value's symbol and unit, what the screen reader and the tooltip call it, its step and range, (`perStep`) how many
 * pixels a drag moves it one step, and (`log`) for a value whose range spans powers of ten, the value from which its
 * line spreads them evenly: below it the line runs about even, above it each power of ten takes as much of the line.
 */
type Spec = { symbol: string; unit: string; label: string; tip: string; step: number; min: number; max: number; digits: number; perStep?: number; log?: number };
/** The heaviest a body, a pulley or a seesaw's plank may be (kg): 100 t. */
export const MOST_MASS = 100000;
/** The heaviest each domino or brick may be (kg). */
export const MOST_PIECE_MASS = 1000;
export const spec: Record<Kind, Spec> = {
  mass: { symbol: "m", unit: "kg", label: "Mass in kilograms", tip: "Mass", step: .1, min: .1, max: MOST_MASS, digits: 1, log: .1 },
  pulleyMass: { symbol: "M", unit: "kg", label: "Pulley mass in kilograms, 0 for a massless pulley", tip: "Pulley mass: 0 is massless, more makes it a disc the rope turns", step: .1, min: 0, max: MOST_MASS, digits: 1, log: .1 }, angle: { symbol: "θ", unit: "°", label: "Angle in degrees", tip: "Angle", step: 1, min: -75, max: 75, digits: 0 },
  muS: { symbol: "μs", unit: "", label: "Static friction", tip: "Static", step: .01, min: 0, max: 1.5, digits: 2 }, muK: { symbol: "μk", unit: "", label: "Kinetic friction", tip: "Kinetic", step: .01, min: 0, max: 1.5, digits: 2 },
  force: { symbol: "F", unit: "N", label: "Force in newtons", tip: "Force", step: .5, min: 0, max: 1000, digits: 1, log: 1 }, k: { symbol: "k", unit: "N/m", label: "Spring constant in newtons per metre", tip: "Stiffness", step: 1, min: 1, max: 2000, digits: 0, log: 1 }, g: { symbol: "g", unit: "m/s²", label: "Gravity", tip: "Gravity", step: .1, min: 0, max: 100, digits: 1 },
  speed: { symbol: "v", unit: "m/s", label: "Starting speed along the surface in metres per second, negative back toward its start", tip: "Starting speed along the surface: negative runs the other way", step: .1, min: -TOP_SPEED, max: TOP_SPEED, digits: 1 },
  vx: { symbol: "vx", unit: "m/s", label: "Starting speed to the right in metres per second, negative to the left", tip: "Starting speed across: negative to the left", step: .1, min: -TOP_SPEED, max: TOP_SPEED, digits: 1 },
  vy: { symbol: "vy", unit: "m/s", label: "Starting speed upward in metres per second, negative downward", tip: "Starting speed up: negative down", step: .1, min: -TOP_SPEED, max: TOP_SPEED, digits: 1 },
  swing: { symbol: "θ", unit: "°", label: "Pendulum angle from straight down in degrees, negative to the left", tip: "Pulled out from straight down", step: 1, min: -WIDEST_SWING, max: WIDEST_SWING, digits: 0 },
  ropeLength: { symbol: "L", unit: "m", label: "Pendulum length in metres, from the hook to the ball's centre", tip: "Length, from the hook to the ball's centre", step: .1, min: PENDULUM_REACH.min / PX_PER_METRE, max: PENDULUM_REACH.max / PX_PER_METRE, digits: 1 },
  plankMass: { symbol: "M", unit: "kg", label: "Plank mass in kilograms, 0 for a light plank", tip: "Plank mass: 0 is a light plank", step: .1, min: 0, max: MOST_MASS, digits: 1, log: .1 },
  pivot: { symbol: "d", unit: "m", label: "Pivot distance from the plank's left end in metres", tip: "Pivot, from the plank's left end", step: .1, min: 0, max: 100, digits: 1 },
  tilt: { symbol: "θ", unit: "°", label: "Starting tilt in degrees, positive with the plank's right end up", tip: "Starting tilt: positive raises its right end, as far as its low end resting on the ground", step: 1, min: -SEESAW_TILT, max: SEESAW_TILT, digits: 0 },
  count: { symbol: "n", unit: "", label: "Number of dominoes", tip: "How many", step: 1, min: 1, max: PIECE_LIMITS.dominoes.count, digits: 0, perStep: 12 },
  rows: { symbol: "n", unit: "", label: "Courses of bricks, one above the other", tip: "How high", step: 1, min: 1, max: PIECE_LIMITS.bricks.rows, digits: 0, perStep: 12 },
  pieceMass: { symbol: "m", unit: "kg", label: "Each piece's mass in kilograms", tip: "Each piece's mass", step: .01, min: .01, max: MOST_PIECE_MASS, digits: 2, log: .01 },
  volume: { symbol: "V", unit: "L", label: "Volume in litres, which sets how hard the fluid buoys the body up and drags on it", tip: "Volume: the fluid buoys it up by the weight of fluid this big, and drags harder on a bigger body", step: .01, min: VOLUME_RANGE.min, max: VOLUME_RANGE.max, digits: 2, log: .01 },
};

/** One value chip of the selected element: its kind and value, and where the element narrows the kind's range or says it its own way. */
export type Chip = { kind: Kind; id: string; value: number; min?: number; max?: number; label?: string; tip?: string; icon?: "along" | "up" };

/** How tall a value chip stands (px): its value, and under it the line its range runs along. */
export const CHIP_HEIGHT = 60;
/** How much taller a value chip stands than the 44px controls around it. */
export const LINE_ROOM = CHIP_HEIGHT - 44;

const lineScale = (kind: Kind) => { const { log } = spec[kind]; return (value: number) => log ? Math.log1p(Math.max(0, value) / log) : value; };

/** Where a value sits along its chip's line, from 0 at `min` to 1 at `max` (logarithmically for a value with `log`). */
export function lineAt(kind: Kind, value: number, min: number, max: number) {
  const scale = lineScale(kind), low = scale(min), high = scale(max);
  return high > low ? Math.max(0, Math.min(1, (scale(value) - low) / (high - low))) : 0;
}

/** The value at `t` (0 to 1) along a chip's line; on a logarithmic line, to two significant figures, so a drag lands on round values. */
export function lineValue(kind: Kind, t: number, min: number, max: number) {
  const { log } = spec[kind], scale = lineScale(kind), low = scale(min), high = scale(max), at = low + Math.max(0, Math.min(1, t)) * (high - low);
  if (!log) return at;
  const value = log * Math.expm1(at);
  if (value <= 0) return 0;
  const unit = 10 ** (Math.floor(Math.log10(value)) - 1);
  return Math.min(max, Math.max(min, Math.round(value / unit) * unit));
}

/** A value as its chip shows it: with its kind's digits, whole from 1000 up, and a force without trailing zeros. */
export const chipText = (kind: Kind, value: number) => Math.abs(value) >= 1000 ? value.toFixed(0) : kind === "force" ? String(Number(value.toFixed(1))) : value.toFixed(spec[kind].digits);
/** A line's end as it is printed under it: as short as its digits allow (`0.1`, `100000`, `-75`). */
const endText = (kind: Kind, value: number) => String(Number(value.toFixed(spec[kind].digits)));

/**
 * Writes a value into the scene for the element `id` (gravity without one): what the value means for that element, a
 * friction kept in order with the other one, a pendulum's ball moved along its swing, a row of pieces kept clear of what
 * stands beside it. Returns the value kept.
 */
export function writeValue(kind: Kind, id: string | undefined, value: number) {
  const store = useSceneStore.getState(), scene = store.scene;
  if (!id) { if (kind === "g") store.setGravity(value); return value; }
  const body = scene.bodies.find((item) => item.id === id), surface = scene.surfaces.find((item) => item.id === id);
  if (kind === "muS" || kind === "muK") {
    const holder = surface ?? body, kept = kind === "muS" ? Math.max(value, holder?.muK ?? 0) : Math.min(value, holder?.muS ?? 1.5);
    store.update(id, kind === "muS" ? { muS: kept } : { muK: kept });
    return kept;
  }
  if (kind === "mass" || kind === "pulleyMass" || kind === "plankMass" || kind === "pieceMass") store.update(id, { mass: value });
  else if (kind === "angle") store.update(id, { angleDeg: value });
  else if (kind === "volume") store.update(id, { volume: value });
  else if (kind === "force") store.update(id, { magnitude: value });
  else if (kind === "k") store.update(id, { k: value });
  else if (kind === "vx") store.update(id, { vx: value });
  else if (kind === "vy") store.update(id, { vy: value });
  else if (kind === "speed" && body) {
    const support = scene.surfaces.find((item) => item.id === body.surfaceId);
    if (support) store.update(id, alongSurface(support, value));
  } else if (kind === "swing" || kind === "ropeLength") {
    // The hook stays; the ball moves along its swing, or along its rope.
    const tether = scene.tethers.find((item) => item.id === id), bob = tether && scene.bodies.find((item) => item.id === tether.bodyId);
    if (tether && bob && isPendulum(tether)) {
      const reach = kind === "ropeLength" ? value * PX_PER_METRE : Math.hypot(bob.x - tether.hookX!, bob.y - tether.hookY!);
      const angle = (kind === "swing" ? value : swingOf(scene, tether) ?? 0) * Math.PI / 180;
      store.update(bob.id, { x: tether.hookX! + reach * Math.sin(angle), y: tether.hookY! + reach * Math.cos(angle) });
    }
  } else if (kind === "tilt" && surface && isSeesaw(surface)) store.update(id, tiltSeesaw(surface, value));
  else if (kind === "pivot" && surface) {
    // A tilted plank keeps its tilt about its new pivot, as far as its ground there allows.
    const pivot = value * PX_PER_METRE / surface.length, moved = { ...surface, pivot };
    store.update(id, { pivot, ...(isSeesaw(surface) && surface.angleDeg !== 0 ? tiltSeesaw(moved, surface.angleDeg) : {}) });
  }
  else if (kind === "count" || kind === "rows") {
    const pieces = scene.pieces?.find((item) => item.id === id);
    if (pieces) {
      const next = kind === "count" ? { ...pieces, count: value } : { ...pieces, rows: value };
      store.update(id, { ...(kind === "count" ? { count: value } : { rows: value }), s: piecesSpot(scene, next, pieces.s) });
    }
  }
  return value;
}

export function Scrubber({ kind, id, value, style, onCommit, open = false, editable = true, min, max, label, tip, icon }: {
  kind: Kind; id?: string; value: number; style: CSSProperties; onCommit?: (value: number) => void; open?: boolean; editable?: boolean;
  min?: number; max?: number; label?: string; tip?: string; icon?: Chip["icon"];
}) {
  const [editing, setEditing] = useState(false), [draft, setDraft] = useState(value.toFixed(spec[kind].digits));
  const start = useRef<{ x: number; value: number; moved: boolean } | null>(null), input = useRef<HTMLInputElement>(null), cfg = spec[kind];
  const line = useRef<HTMLDivElement>(null), sliding = useRef(false);
  const lowest = min ?? cfg.min, highest = max ?? cfg.max, name = label ?? cfg.label;
  const update = (next: number) => { const clamped = Number(Math.min(highest, Math.max(lowest, Math.round(next / cfg.step) * cfg.step)).toFixed(cfg.digits)); onCommit?.(writeValue(kind, id, clamped)); };
  useEffect(() => () => { if (start.current || sliding.current) endGesture(); }, []);
  useEffect(() => { if (editing) input.current?.focus(); }, [editing]);
  useEffect(() => { if (open && editable) { setDraft(value.toFixed(cfg.digits)); setEditing(true); } }, [open, editable]);
  const commit = () => { const parsed = Number(draft); if (!Number.isFinite(parsed) || parsed < lowest || parsed > highest) return; update(parsed); setEditing(false); };
  const outOfRange = editing && (!Number.isFinite(Number(draft)) || Number(draft) < lowest || Number(draft) > highest);
  const finish = () => { start.current = null; endGesture(); };
  // The line: pressed anywhere along it, the value jumps there and follows the pointer until it lets go (one undo step).
  const slideTo = (clientX: number) => { const rect = line.current?.getBoundingClientRect(); if (rect && rect.width > 0) update(lineValue(kind, (clientX - rect.left) / rect.width, lowest, highest)); };
  const stopSliding = () => { if (!sliding.current) return; sliding.current = false; endGesture(); };
  const at = lineAt(kind, value, lowest, highest), zero = lineAt(kind, Math.min(highest, Math.max(lowest, 0)), lowest, highest);
  const Icon = icon === "along" ? ArrowsHorizontal : icon === "up" ? ArrowsVertical : null;
  return <div role="button" tabIndex={editable ? 0 : -1} title={tip ?? cfg.tip} aria-label={name} aria-disabled={!editable} aria-description={`From ${endText(kind, lowest)} to ${endText(kind, highest)}${cfg.unit ? ` ${cfg.unit}` : ""}`}
    className={`build-scrubber absolute z-20 flex h-[60px] min-w-[120px] flex-col justify-center rounded-[8px] border bg-panel px-3 py-[5px] font-mono text-[13px] tabular-nums text-ink shadow-sm select-none focus-visible:outline focus-visible:outline-2 focus-visible:outline-accent active:-translate-y-px ${outOfRange ? "border-signal" : editing ? "border-accent" : "border-hairline"} cursor-ew-resize hover:border-accent`} style={style}
    onKeyDown={(event) => {
      if (!editable) return;
      if (event.key === "Escape" && (start.current || sliding.current)) { event.preventDefault(); event.stopPropagation(); start.current = null; sliding.current = false; cancelGesture(); return; }
      if (event.key === "Enter" || event.key === " ") { event.preventDefault(); setDraft(value.toFixed(cfg.digits)); setEditing(true); }
      else if (event.key.startsWith("Arrow") && !editing) { event.preventDefault(); update(value + (event.key === "ArrowUp" || event.key === "ArrowRight" ? cfg.step : -cfg.step)); }
      // Along the line: a tenth of it at a time, or to either end.
      else if ((event.key === "PageUp" || event.key === "PageDown") && !editing) { event.preventDefault(); update(lineValue(kind, at + (event.key === "PageUp" ? .1 : -.1), lowest, highest)); }
      else if ((event.key === "Home" || event.key === "End") && !editing) { event.preventDefault(); update(event.key === "Home" ? lowest : highest); }
    }}
    onPointerDown={(event) => {
      if (!editable || editing || event.button !== 0) return;
      beginGesture(); start.current = { x: event.clientX, value, moved: false }; event.currentTarget.setPointerCapture(event.pointerId);
    }}
    onPointerMove={(event) => {
      if (!editable || !start.current || !useHistory.getState().gesture) return;
      const delta = event.clientX - start.current.x;
      if (Math.abs(delta) >= 4) start.current.moved = true;
      if (start.current.moved) update(start.current.value + delta / (cfg.perStep ?? 1) * cfg.step);
    }}
    onPointerUp={() => {
      if (start.current && !start.current.moved && useHistory.getState().gesture) { setDraft(value.toFixed(cfg.digits)); setEditing(true); }
      if (start.current) finish();
    }} onPointerCancel={() => { if (start.current) finish(); }} onLostPointerCapture={() => { if (start.current) finish(); }}>
    <div className="flex h-[26px] items-center gap-2">
      <span>{cfg.symbol}</span>{Icon && <Icon size={14} aria-hidden="true" className="-ml-1 shrink-0 text-muted" />}{editing ? <input ref={input} aria-label={name} className="w-16 bg-transparent outline-none" value={draft} onChange={(event) => setDraft(event.target.value)} onBlur={commit} onKeyDown={(event) => { event.stopPropagation(); if (event.key === "Enter") commit(); if (event.key === "Escape") { setDraft(value.toFixed(cfg.digits)); setEditing(false); onCommit?.(value); } }} /> : <span>{chipText(kind, value)}</span>}{cfg.unit && <span className="text-muted">{cfg.unit}</span>}
    </div>
    <div ref={line} aria-hidden="true" className={`value-line relative h-[22px] ${editable && highest > lowest ? "cursor-pointer" : ""}`}
      onPointerDown={(event) => {
        event.stopPropagation();
        if (!editable || event.button !== 0 || !(highest > lowest)) return;
        if (editing) setEditing(false);
        beginGesture(); sliding.current = true; event.currentTarget.setPointerCapture(event.pointerId); slideTo(event.clientX);
      }}
      onPointerMove={(event) => { event.stopPropagation(); if (sliding.current && useHistory.getState().gesture) slideTo(event.clientX); }}
      onPointerUp={(event) => { event.stopPropagation(); stopSliding(); }} onPointerCancel={(event) => { event.stopPropagation(); stopSliding(); }} onLostPointerCapture={(event) => { event.stopPropagation(); stopSliding(); }}>
      <div className="absolute inset-x-0 top-[5px] h-[2px] rounded-[1px] bg-hairline" />
      <div className="absolute top-[5px] h-[2px] rounded-[1px] bg-accent" style={{ left: `${Math.min(at, zero) * 100}%`, width: `${Math.abs(at - zero) * 100}%` }} />
      <div className="value-thumb absolute top-0 h-3 w-2 -translate-x-1/2 rounded-[2px] border border-panel bg-accent" style={{ left: `${at * 100}%` }} />
      <span className="absolute bottom-0 left-0 font-mono text-[10px] leading-none text-muted">{endText(kind, lowest)}</span>
      <span className="absolute right-0 bottom-0 font-mono text-[10px] leading-none text-muted">{endText(kind, highest)}</span>
    </div>
  </div>;
}

/**
 * The values the selected element offers, in its cluster: a body's mass (and the friction under a stacked block), its
 * volume in a fluid, and the speed a body free to move starts with (along its surface, or across and up in the air); a surface's angle and
 * friction, a seesaw's starting tilt, plank mass and pivot; a push's F, a spring's k, a pulley's M; a pendulum's
 * angle and length; how many dominoes, how long and how high a wall of bricks, and each piece's mass.
 */
export function scrubberSpecs(scene: Scene, id: string | null): Chip[] {
  if (!id) return [];
  const body = scene.bodies.find((item) => item.id === id), surface = scene.surfaces.find((item) => item.id === id), force = scene.appliedForces.find((item) => item.id === id);
  const spring = scene.springs.find((item) => item.id === id), pulley = scene.pulleys.find((item) => item.id === id), tether = scene.tethers.find((item) => item.id === id), pieces = scene.pieces?.find((item) => item.id === id);
  // In a fluid every body also has its volume, which sets the fluid's push and drag on it.
  const volume: Chip[] = body && inFluid(scene) ? [{ kind: "volume", id: body.id, value: litres(body) }] : [];
  // A block on another block also carries the friction between the two.
  if (body?.onBodyId) return [{ kind: "mass", id, value: body.mass }, ...volume, { kind: "muS", id, value: body.muS ?? 0 }, { kind: "muK", id, value: body.muK ?? 0 }];
  if (body) {
    const support = scene.surfaces.find((item) => item.id === body.surfaceId);
    const speed: Chip[] = !canMove(scene, body) ? [] : support ? [{ kind: "speed", id, value: speedAlong(support, body) }] : [{ kind: "vx", id, value: body.vx ?? 0 }, { kind: "vy", id, value: body.vy ?? 0 }];
    return [{ kind: "mass", id, value: body.mass }, ...volume, ...speed];
  }
  if (surface && isSeesaw(surface)) {
    // Its tilt as it is let go (about its pivot, at most until its low end rests on its ground), its own mass and where its pivot stands along it.
    const metres = surface.length / PX_PER_METRE, tilt = seesawTilt(surface);
    return [{ kind: "tilt", id, value: surface.angleDeg, min: tilt.min, max: tilt.max }, { kind: "plankMass", id, value: surface.mass ?? 0 }, { kind: "pivot", id, value: surface.pivot! * metres, min: Math.ceil(.5 * metres) / 10, max: Math.floor(9.5 * metres) / 10 },
      { kind: "muS", id, value: surface.muS }, { kind: "muK", id, value: surface.muK }];
  }
  // A wall has no angle to scrub: its end handle stands it up or tilts it back into a slope.
  if (surface) return [...(isWall(surface) ? [] : [{ kind: "angle" as const, id, value: surface.angleDeg }]), { kind: "muS", id, value: surface.muS }, { kind: "muK", id, value: surface.muK }];
  if (force) return [{ kind: "force", id, value: force.magnitude }];
  if (spring) return [{ kind: "k", id, value: spring.k }];
  if (pulley) return [{ kind: "pulleyMass", id, value: pulley.mass ?? 0 }];
  if (tether && isPendulum(tether)) {
    const bob = scene.bodies.find((item) => item.id === tether.bodyId);
    return bob ? [{ kind: "swing", id, value: swingOf(scene, tether) ?? 0 }, { kind: "ropeLength", id, value: Math.hypot(bob.x - tether.hookX!, bob.y - tether.hookY!) / PX_PER_METRE }] : [];
  }
  if (pieces) {
    const holder = scene.surfaces.find((item) => item.id === pieces.surfaceId), most = holder ? mostPieces(pieces.kind, holder.length) : PIECE_LIMITS[pieces.kind].count;
    const mass: Chip = { kind: "pieceMass", id, value: pieces.mass, label: pieces.kind === "dominoes" ? "Each domino's mass in kilograms" : "Each brick's mass in kilograms", tip: pieces.kind === "dominoes" ? "Each domino's mass" : "Each brick's mass" };
    if (pieces.kind === "dominoes") return [{ kind: "count", id, value: pieces.count, max: Math.max(most, pieces.count) }, mass];
    return [{ kind: "count", id, value: pieces.count, max: Math.max(most, pieces.count), label: "Bricks along the wall", tip: "How long", icon: "along" }, { kind: "rows", id, value: pieces.rows ?? 1, icon: "up" }, mass];
  }
  return [];
}
