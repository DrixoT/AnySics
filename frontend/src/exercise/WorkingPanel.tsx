import { useEffect, useMemo, useRef, useState } from "react";
import { ArrowRight, CaretDown, Check, ListNumbers, PencilSimple, Warning } from "@phosphor-icons/react";
import type { Analysis, StudentForce } from "../analyze/api";
import { fmt, type FreeBody, type FreeBodyForce } from "../analyze/freeBody";
import { Diagram } from "../analyze/FreeBodyPanel";
import { logEvent } from "../events";
import { bodyName, bodyNoun } from "../scene/geometry";
import { useSceneStore } from "../scene/store";
import type { Scene } from "../scene/types";
import { workingOf } from "./axes";
import { solutionOf } from "./solution";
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

const VIEWS = [{ key: "yours", label: "Yours", Icon: PencilSimple }, { key: "solution", label: "Solution", Icon: ListNumbers }] as const;
type View = typeof VIEWS[number]["key"];
/** An equation line whose last "= …" stays whole, so a long line breaks before its result and never inside it. */
function Line({ text }: { text: string }) {
  const at = text.lastIndexOf(" = ");
  return at < 0 ? <>{text}</> : <>{text.slice(0, at)} <span className="whitespace-nowrap">{text.slice(at + 1)}</span></>;
}
const switchButton = (on: boolean) => `flex h-10 items-center justify-center rounded-[6px] transition-colors duration-[var(--dur-ui)] focus-visible:outline focus-visible:outline-2 focus-visible:outline-accent ${on ? "bg-accent text-on-accent" : "text-muted hover:bg-ink/5 hover:text-ink"}`;

/**
 * The student's working, while a play of their forces is on screen: their forces on one body resolved along the x and y
 * axes they chose (the gizmo beside the block), Newton's second law written on each axis with their numbers, and each
 * result beside the real motion. Turning the axes turns the diagram and rewrites the rows as it goes. The Solution view
 * writes the solver's answer on the same axes instead: the real forces, both rows balanced, and the steps that give
 * each unknown, shown only when every step reproduced the solver's number.
 */
export function WorkingPanel({ scene, forces, reference, bodyId, onBody, axisDeg, dock }: {
  scene: Scene; forces: StudentForce[]; reference: Analysis; bodyId: string; onBody: (id: string) => void; axisDeg: number; dock: Rect & { compact: boolean };
}) {
  const working = useMemo(() => workingOf(scene, forces, reference, bodyId, axisDeg), [scene, forces, reference, bodyId, axisDeg]);
  const studentAxes = useSceneStore((state) => state.studentAxes);
  const [view, setView] = useState<View>("yours");
  const scrollRef = useRef<HTMLDivElement>(null), stepsRef = useRef<HTMLOListElement>(null);
  const [stepsVisible, setStepsVisible] = useState(false), [moreBelow, setMoreBelow] = useState(false);
  const solution = useMemo(() => view === "solution" ? solutionOf(scene, reference, studentAxes) : null, [view, scene, reference, studentAxes]);
  useEffect(() => { if (scrollRef.current) scrollRef.current.scrollTop = 0; }, [view, bodyId]);
  // Read live on every scroll, resize and change, so a late layout (turning the axes rewrites the steps) never leaves a stale state.
  useEffect(() => {
    const root = scrollRef.current;
    if (!root) return;
    const update = () => {
      setMoreBelow(root.scrollHeight - root.scrollTop > root.clientHeight + 2);
      // The button leaves as soon as the steps' top rule reaches the panel, so it never sits on a step's text.
      const steps = stepsRef.current;
      setStepsVisible(!steps || steps.getBoundingClientRect().top < root.getBoundingClientRect().bottom - 8);
    };
    const resize = new ResizeObserver(update), changes = new MutationObserver(update);
    update();
    root.addEventListener("scroll", update, { passive: true });
    resize.observe(root);
    changes.observe(root, { childList: true, characterData: true, subtree: true });
    return () => { root.removeEventListener("scroll", update); resize.disconnect(); changes.disconnect(); };
  }, [view, bodyId, solution, axisDeg, dock.height]);
  const turned = useTurn(axisDeg, false);
  if (!working) return null;
  const body = scene.bodies.find(({ id }) => id === bodyId)!, name = `${bodyName(body)} ${working.label}`;
  const real = solution?.bodies.find((item) => item.bodyId === bodyId);
  const drawn = real ? real.forces : working.forces.map((force) => ({ bodyId, type: force.type as FreeBodyForce["type"], magnitude: force.magnitude, angleDeg: force.angleDeg, exertedBy: force.id, regime: null, symbol: force.symbol }));
  const diagram: FreeBody = {
    bodyId, label: working.label, shape: bodyNoun(body), mass: working.mass, axisDeg: turned, acrossDeg: turned + 90, slopeDeg: working.slopeDeg, hanging: false,
    accel: real ? real.accel : working.directionDeg === null ? 0 : working.size, rows: [],
    forces: drawn.map((force) => ({ ...force, along: force.magnitude * Math.cos(rad(force.angleDeg - turned)), across: force.magnitude * Math.sin(rad(force.angleDeg - turned)), alongTerm: "", acrossTerm: "" })),
  };
  const described = `${name}: ${drawn.map(({ symbol }) => symbol).join(", ") || "no forces"}; x at ${working.axisDeg}°, y at ${(working.axisDeg + 90) % 360}°`;
  const choose = (next: View) => { if (next === view) return; setView(next); logEvent("working", { view: next }); };
  return <section aria-label={`Working of ${working.noun} ${working.label}`} style={{ left: dock.x, top: dock.y, maxHeight: dock.height, transformOrigin: dock.x > 100 ? "top right" : "top left" }} className="working-panel absolute z-30 flex w-[320px] flex-col overflow-hidden rounded-[8px] border border-hairline bg-panel pt-4 text-ink shadow-[0_12px_32px_color-mix(in_srgb,var(--ink)_12%,transparent)] dark:shadow-[0_12px_32px_rgb(0_0_0/0.4)]">
    <div className="relative z-10 -mt-1.5 -mb-1 flex shrink-0 items-center justify-between gap-2 px-4">
      <h2 className="font-sans text-[14px] font-semibold">{name}<span className="ml-1.5 font-mono font-normal text-muted">{working.mass.toFixed(1)} kg</span></h2>
      <div className="-mr-1 flex gap-1.5">
        <div role="group" aria-label="View" className="flex rounded-[8px] border border-hairline p-0.5">
          {VIEWS.map(({ key, label, Icon }) => <button key={key} type="button" aria-pressed={view === key} aria-label={label} title={label} onClick={() => choose(key)} className={`${switchButton(view === key)} w-9`}><Icon size={18} /></button>)}
        </div>
        {scene.bodies.length > 1 && <div role="group" aria-label="Body" className="flex rounded-[8px] border border-hairline p-0.5">
          {scene.bodies.map((item) => {
            const on = item.id === bodyId;
            return <button key={item.id} type="button" aria-pressed={on} aria-label={`${bodyName(item)} ${item.label}`} title={`${bodyName(item)} ${item.label}`} onClick={() => onBody(item.id)} className={`flex h-10 w-10 items-center justify-center rounded-[6px] font-mono text-[13px] transition-colors duration-[var(--dur-ui)] focus-visible:outline focus-visible:outline-2 focus-visible:outline-accent ${on ? "bg-ink/10 font-semibold text-ink" : "text-muted hover:bg-ink/5 hover:text-ink"}`}>{item.label}</button>;
          })}
        </div>}
      </div>
    </div>
    {/* The body scrolls when the panel meets its dock's height; it takes focus so the keyboard can scroll it too. */}
    <div ref={scrollRef} tabIndex={0} aria-label={real ? "Solution" : "Working"} className="working-scroll min-h-0 overflow-y-auto px-4 focus-visible:outline focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-accent">
      {real && solution && solution.results.length > 0 && <dl aria-label="Results" className="mt-3 grid grid-cols-2 gap-x-4 gap-y-1 font-mono text-[13px] tabular-nums">
        {solution.results.filter(({ bodyIds }) => bodyIds.includes(bodyId)).map(({ symbol, value }) => {
          const unitAt = value.lastIndexOf(" "), number = value.slice(0, unitAt), unit = value.slice(unitAt + 1);
          return <div key={symbol} className="working-settle flex gap-1.5 text-ink"><dt className="font-semibold">{symbol}</dt><dd>{symbol === "a" && real.directionDeg !== null && <ArrowRight aria-hidden="true" size={12} className="mr-1 inline-block" style={{ transform: `rotate(${-real.directionDeg}deg)` }} />}<span>{number} <span className="text-muted">{unit}</span></span>{symbol === "a" && real.directionDeg !== null && <span className="sr-only"> at {real.directionDeg.toFixed(0)}°</span>}</dd></div>;
        })}
      </dl>}
      {!dock.compact && <Diagram view={diagram} height={real ? 164 : undefined} axisNames={["x", "y"]} accelDeg={(real ? real.directionDeg : working.directionDeg) ?? undefined} label={`${real ? "Solution" : "Working"} diagram of ${described}`} />}
      {real && solution ? <div className="mt-2 flex flex-col gap-2 font-mono text-[12px] leading-snug tabular-nums">
        {real.rows.map((row) => <div key={`${row.axis}-${shape(row.terms)}`} className="working-settle">
          {/* No force has a part along this axis and nothing moves along it: one line, ΣF = 0. */}
          {row.terms.endsWith("= 0") && row.rhs === "0" ? <div className="flex items-start gap-1.5 text-ink">
            <span className="flex-1">{row.terms}</span>
            {row.balanced && <span title="Both sides agree" className="mt-0.5 shrink-0"><Check size={14} weight="bold" aria-label="balanced" className="text-muted" /></span>}
          </div> : <>
            <div className="-indent-3 pl-3 text-ink"><Line text={`${row.terms} = ${row.rhs}`} /></div>
            <div className="flex items-start gap-1.5 pl-3 text-muted">
              <div className="flex-1"><div className="-indent-3 pl-3"><Line text={row.sum} /></div>{row.rhs !== "0" && <div className="-indent-3 pl-3"><Line text={`m·a${row.axis} = ${row.product}`} /></div>}</div>
              {row.balanced && <span title="Both sides agree" className="mt-0.5 shrink-0"><Check size={14} weight="bold" aria-label="balanced" className="text-muted" /></span>}
            </div>
          </>}
        </div>)}
        {solution.derived && solution.steps.length > 0 && <ol ref={stepsRef} aria-label="Solution steps" className="mt-1 flex list-decimal flex-col gap-2 border-t border-hairline pt-3 pl-5 marker:text-muted">
          {solution.steps.map((step, index) => <li key={`${index}-${step.from}-${shape(step.lines.join())}`} className={`working-settle ${step.bodyIds.includes(bodyId) ? "text-ink" : "text-muted"}`}>
            <div className="font-sans text-[12px] text-muted">{step.from}</div>
            {step.lines.map((line, lineIndex) => <div key={lineIndex} className="-indent-3 pl-3"><Line text={line} /></div>)}
          </li>)}
        </ol>}
      </div> : <div className="mt-2 flex flex-col gap-2 font-mono text-[12px] leading-snug tabular-nums">
        {working.rows.map((row) => <div key={`${row.axis}-${shape(row.terms)}`} className="working-settle">
          <div className="-indent-3 pl-3 text-ink"><Line text={`${row.terms} = m·a${row.axis}`} /></div>
          <div className="flex items-start gap-1.5 pl-3 text-muted">
            <div className="flex-1"><div className="-indent-3 pl-3"><Line text={row.sum} /></div><div className="-indent-3 pl-3"><Line text={row.accel} /></div>{!row.agrees && <div className="-indent-3 pl-3">real a{row.axis} = {fmt(row.real)} m/s²</div>}</div>
            {row.agrees ? <Check size={14} weight="bold" aria-label="matches the real motion" className="mt-0.5 shrink-0 text-accent" /> : <Warning size={14} weight="bold" aria-label="differs from the real motion" className="mt-0.5 shrink-0 text-signal" />}
          </div>
        </div>)}
        <div key={shape(working.resultant)} className="working-settle text-ink">{working.resultant}</div>
      </div>}
      <p key={working.note} className="working-settle mt-3 font-sans text-[13px] leading-snug text-muted">{working.note}</p>
      <div aria-hidden="true" className={`pointer-events-none sticky bottom-0 z-10 -mx-4 -mt-6 h-6 bg-gradient-to-b from-transparent to-panel ${moreBelow ? "" : "invisible"}`} />
      {!!solution?.derived && solution.steps.length > 0 && !stepsVisible && <div className="sticky bottom-0 z-20 -mx-4 mt-1 flex h-11 justify-end px-4"><button type="button" aria-label="Steps" title="Steps" onClick={() => stepsRef.current?.scrollIntoView({ block: "start", behavior: window.matchMedia("(prefers-reduced-motion: reduce)").matches ? "instant" : "smooth" })} className="relative inline-flex h-8 min-w-8 items-center gap-1 rounded-[8px] border border-hairline bg-panel px-2 font-mono text-[12px] tabular-nums text-muted shadow-sm transition-colors duration-[var(--dur-ui)] hover:border-accent hover:text-ink focus-visible:outline focus-visible:outline-2 focus-visible:outline-accent before:absolute before:inset-x-0 before:-inset-y-1.5 before:content-['']"><CaretDown size={14} />{solution.steps.length}</button></div>}
      {/* The bottom gap is a spacer, not padding: sticky children stop at the padding and would leave a strip under the fade. */}
      <div aria-hidden="true" className="h-4" />
    </div>
  </section>;
}
