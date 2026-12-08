import { useMemo } from "react";
import { Check, Warning } from "@phosphor-icons/react";
import type { Analysis, StudentForce } from "../analyze/api";
import { fmt, type FreeBody, type FreeBodyForce } from "../analyze/freeBody";
import { Diagram } from "../analyze/FreeBodyPanel";
import { bodyName, bodyNoun } from "../scene/geometry";
import type { Scene } from "../scene/types";
import { workingOf } from "./axes";
import { useTurn } from "./AxesGizmo";
import type { PlayPlan } from "./playForces";
import type { Rect } from "./axesLayout";

const rad = (deg: number) => deg * Math.PI / 180;
/** A line's shape without its numbers: it changes when a term does (a snap to the slope), not on every degree of a turn. */
const shape = (text: string) => text.replace(/\d+(\.\d+)?/g, "#");

/** The body a play's working opens on: the one whose played motion is furthest from the real one, else the first with forces. */
export function defaultWorkingBody(plan: PlayPlan, forces: StudentForce[]) {
  const miss = (body: PlayPlan["bodies"][number]) => Math.hypot(body.mine.x - body.real.x, body.mine.y - body.real.y);
  const worst = plan.bodies.reduce<PlayPlan["bodies"][number] | null>((best, body) => !best || miss(body) > miss(best) ? body : best, null);
  if (worst && !plan.matches && miss(worst) > 0) return worst.bodyId;
  return plan.bodies.find(({ bodyId }) => forces.some((force) => force.bodyId === bodyId))?.bodyId ?? plan.bodies[0]?.bodyId ?? null;
}

/**
 * The student's working, while a play of their forces is on screen: their forces on one body resolved along the x and y
 * axes they chose (the gizmo beside the block), Newton's second law written on each axis with their numbers, and each
 * result beside the real motion. Turning the axes turns the diagram and rewrites the rows as it goes.
 */
export function WorkingPanel({ scene, forces, reference, bodyId, onBody, axisDeg, dock }: {
  scene: Scene; forces: StudentForce[]; reference: Analysis; bodyId: string; onBody: (id: string) => void; axisDeg: number; dock: Rect & { compact: boolean };
}) {
  const working = useMemo(() => workingOf(scene, forces, reference, bodyId, axisDeg), [scene, forces, reference, bodyId, axisDeg]);
  const turned = useTurn(axisDeg, false);
  if (!working) return null;
  const body = scene.bodies.find(({ id }) => id === bodyId)!, name = `${bodyName(body)} ${working.label}`;
  const view: FreeBody = {
    bodyId, label: working.label, shape: bodyNoun(body), mass: working.mass, axisDeg: turned, acrossDeg: turned + 90, slopeDeg: working.slopeDeg, hanging: false,
    accel: working.directionDeg === null ? 0 : working.size, rows: [],
    forces: working.forces.map((force) => ({
      bodyId, type: force.type as FreeBodyForce["type"], magnitude: force.magnitude, angleDeg: force.angleDeg, exertedBy: force.id, regime: null, symbol: force.symbol,
      along: force.magnitude * Math.cos(rad(force.angleDeg - turned)), across: force.magnitude * Math.sin(rad(force.angleDeg - turned)), alongTerm: "", acrossTerm: "",
    })),
  };
  const described = `${name}: ${working.forces.map(({ symbol }) => symbol).join(", ") || "no forces"}; x at ${working.axisDeg}°, y at ${(working.axisDeg + 90) % 360}°`;
  return <section aria-label={`Working of ${working.noun} ${working.label}`} style={{ left: dock.x, top: dock.y, transformOrigin: dock.x > 100 ? "top right" : "top left" }} className="working-panel absolute z-30 w-[320px] rounded-[8px] border border-hairline bg-panel p-4 text-ink shadow-[0_12px_32px_color-mix(in_srgb,var(--ink)_12%,transparent)]">
    <div className={`flex items-center justify-between gap-3 ${scene.bodies.length > 1 ? "-mt-1.5 -mb-1" : ""}`}>
      <h2 className="font-sans text-[14px] font-semibold">{name} <span className="font-mono font-normal text-muted">{working.mass.toFixed(1)} kg</span></h2>
      {scene.bodies.length > 1 && <div role="group" aria-label="Body" className="-mr-1 flex rounded-[8px] border border-hairline p-0.5">
        {scene.bodies.map((item) => {
          const on = item.id === bodyId;
          return <button key={item.id} type="button" aria-pressed={on} aria-label={`${bodyName(item)} ${item.label}`} title={`${bodyName(item)} ${item.label}`} onClick={() => onBody(item.id)}
            className={`flex h-10 w-10 items-center justify-center rounded-[6px] font-mono text-[13px] transition-colors duration-[var(--dur-ui)] focus-visible:outline focus-visible:outline-2 focus-visible:outline-accent ${on ? "bg-accent text-on-accent" : "text-muted hover:bg-ink/5 hover:text-ink"}`}>{item.label}</button>;
        })}
      </div>}
    </div>
    {!dock.compact && <Diagram view={view} axisNames={["x", "y"]} accelDeg={working.directionDeg ?? undefined} label={`Working diagram of ${described}`} />}
    <div className="mt-2 flex flex-col gap-2 font-mono text-[12px] leading-snug tabular-nums">
      {working.rows.map((row) => <div key={`${row.axis}-${shape(row.terms)}`} className="working-settle">
        <div className="text-ink">{row.terms} = m·a{row.axis}</div>
        <div className="flex items-start gap-1.5 pl-3 text-muted">
          <span className="flex-1">{row.sum}<br />{row.accel}{!row.agrees && <><br />real a{row.axis} = {fmt(row.real)} m/s²</>}</span>
          {row.agrees ? <Check size={14} weight="bold" aria-label="matches the real motion" className="mt-0.5 shrink-0 text-accent" /> : <Warning size={14} weight="bold" aria-label="differs from the real motion" className="mt-0.5 shrink-0 text-signal" />}
        </div>
      </div>)}
      <div key={shape(working.resultant)} className="working-settle text-ink">{working.resultant}</div>
    </div>
    <p key={working.note} className="working-settle mt-3 font-sans text-[13px] leading-snug text-muted">{working.note}</p>
  </section>;
}
