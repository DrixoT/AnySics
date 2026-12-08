import { useEffect, useMemo, useRef, useState } from "react";
import { easeOutExpo, start } from "../analyze/animate";
import { ArrowLine, step } from "../analyze/FreeBodyPanel";
import { logEvent } from "../events";
import { beginGesture, cancelGesture, endGesture } from "../scene/history";
import { bodyNoun } from "../scene/geometry";
import { useSceneStore } from "../scene/store";
import type { Body, Scene } from "../scene/types";
import { axisChoices, nextAxisChoice, snapAxis, type AxisChoice } from "./axes";
import { keyboardAngle } from "./useExerciseState";
import type { Point } from "./flagLayout";

const reducedMotion = () => window.matchMedia("(prefers-reduced-motion: reduce)").matches;

/**
 * An angle that turns to `target` the short way round, over the arrow duration with expo-out, from wherever it is now
 * (a new target mid-turn carries on from there). `instant` (a drag) and reduced motion jump straight to it.
 */
export function useTurn(target: number, instant: boolean) {
  const [shown, setShown] = useState(target), current = useRef(target);
  useEffect(() => {
    const from = current.current, to = from + ((((target - from) % 360) + 540) % 360 - 180);
    const set = (value: number) => { current.current = value; setShown(value); };
    if (instant || reducedMotion() || Math.abs(to - from) < 0.01) { set(to); return; }
    return start(400, (ms) => set(from + (to - from) * easeOutExpo(ms / 400)));
  }, [target, instant]);
  return shown;
}

/** What the student's axes are: a preset (level or along the slope, either way round) or turned freely. */
function axisKind(deg: number, choices: AxisChoice[]) {
  return choices.find((choice) => ((((deg - choice.deg) % 90) + 90) % 90) === 0)?.kind ?? "free";
}

const R = 32, ARROW = 28;
const pointerAngle = (event: React.PointerEvent, origin: Point) => Math.atan2(origin.y - event.clientY, event.clientX - origin.x) * 180 / Math.PI;

/**
 * A body's x and y axes, beside it in Exercise: the axes the student resolves its forces on. A tap flips between level
 * and along the slope; dragging either arrow turns them freely, snapping to those two; arrow keys turn them by 5° (1°
 * with Shift). Muted at rest, Ink once turned, Cobalt while turning and while its working is shown.
 */
export function AxesGizmo({ scene, body, at, centre, deg, linked, hidden }: {
  scene: Scene; body: Body; at: Point; centre: Point; deg: number; linked: boolean; hidden: boolean;
}) {
  const choices = useMemo(() => axisChoices(scene, body), [scene, body]);
  const [drag, setDrag] = useState(false), [turning, setTurning] = useState(false), [nudge, setNudge] = useState(0), [snap, setSnap] = useState(0);
  const press = useRef<{ x: number; y: number; origin: Point; offset: number | null; moved: boolean } | null>(null), dragged = useRef(false);
  const settle = useRef<ReturnType<typeof setTimeout> | undefined>(undefined), logKey = useRef<ReturnType<typeof setTimeout> | undefined>(undefined);
  const shown = useTurn(deg, drag);
  const turnTo = (next: number) => {
    const before = useSceneStore.getState().studentAxes[body.id] ?? 0;
    if (next !== before && axisKind(next, choices) !== "free" && axisKind(before, choices) === "free") setSnap((count) => count + 1);
    useSceneStore.getState().setStudentAxis(body.id, next);
  };
  const log = () => { const now = useSceneStore.getState().studentAxes[body.id] ?? 0; logEvent("axes", { deg: now, choice: axisKind(now, choices) }); };
  // The angle and the accent stay a moment after a tap or a key, so the turn can be read.
  const flash = () => { setTurning(true); clearTimeout(settle.current); settle.current = setTimeout(() => setTurning(false), 900); };
  useEffect(() => () => { clearTimeout(settle.current); clearTimeout(logKey.current); }, []);
  const stopDrag = (cancel: boolean) => {
    press.current = null;
    if (cancel) cancelGesture(); else { endGesture(); log(); }
    setDrag(false); flash();
  };
  // Escape mid-drag puts the axes back, before the canvas hears it (which would also close a play).
  useEffect(() => {
    if (!drag) return;
    const onKey = (event: KeyboardEvent) => { if (event.key !== "Escape") return; event.preventDefault(); event.stopImmediatePropagation(); stopDrag(true); };
    window.addEventListener("keydown", onKey, true);
    return () => window.removeEventListener("keydown", onKey, true);
  });

  const tap = () => {
    const next = nextAxisChoice(deg, choices);
    if (next === deg) { if (!reducedMotion()) setNudge((count) => count + 1); }
    else { turnTo(next); flash(); }
    logEvent("axes", { deg: next, choice: axisKind(next, choices) });
  };
  const onPointerDown = (event: React.PointerEvent<HTMLButtonElement>) => {
    if (event.button !== 0) return;
    event.stopPropagation();
    const box = event.currentTarget.getBoundingClientRect(), origin = { x: box.left + box.width / 2, y: box.top + box.height / 2 };
    // Grabbed away from the origin, the axes keep their offset from the pointer, so nothing jumps; at the origin it is set on the first move.
    const far = Math.hypot(event.clientX - origin.x, event.clientY - origin.y) > 12;
    press.current = { x: event.clientX, y: event.clientY, origin, offset: far ? pointerAngle(event, origin) - deg : null, moved: false };
    dragged.current = false;
    event.currentTarget.setPointerCapture(event.pointerId);
  };
  const onPointerMove = (event: React.PointerEvent<HTMLButtonElement>) => {
    const pressed = press.current;
    if (!pressed) return;
    if (!pressed.moved) {
      if (Math.hypot(event.clientX - pressed.x, event.clientY - pressed.y) < 4) return;
      pressed.moved = true; dragged.current = true;
      beginGesture(); setDrag(true); setTurning(true); clearTimeout(settle.current);
    }
    const angle = pointerAngle(event, pressed.origin);
    pressed.offset ??= angle - (useSceneStore.getState().studentAxes[body.id] ?? 0);
    turnTo(snapAxis(angle - pressed.offset, choices));
  };
  const onPointerUp = () => { if (press.current?.moved) stopDrag(false); else press.current = null; };
  const onPointerCancel = () => { if (press.current?.moved) stopDrag(true); else press.current = null; };
  const onKeyDown = (event: React.KeyboardEvent) => {
    if (event.metaKey || event.ctrlKey || event.altKey) return;
    const next = keyboardAngle(deg, event.key, event.shiftKey);
    if (next === null) return;
    // The canvas would aim a selected force with these keys: here they turn the axes, one undo step each.
    event.preventDefault(); event.stopPropagation();
    turnTo(next); flash();
    clearTimeout(logKey.current); logKey.current = setTimeout(log, 600);
  };

  const name = `${bodyNoun(body)} ${body.label}`, tone = turning || linked ? "text-accent" : deg !== 0 ? "text-ink" : "text-muted hover:text-ink focus-visible:text-ink";
  const x = step(shown, ARROW), y = step(shown + 90, ARROW), xLabel = step(shown, ARROW + 10), yLabel = step(shown + 90, ARROW + 10);
  // The angle is read in the quarter the axes leave open behind them, so it covers neither arrow, their letters nor the block.
  const offset = { x: at.x - centre.x, y: at.y - centre.y }, angleSpot = step(shown + 225, 28);
  return <div aria-hidden={hidden || undefined} className={`axes-gizmo pointer-events-none absolute z-20 ${hidden ? "opacity-0" : "opacity-100"}`} style={{ left: centre.x, top: centre.y }}>
    <button type="button" tabIndex={hidden ? -1 : 0} aria-label={`Axes of ${name}, x at ${deg}°`} aria-description="Enter picks the next axes; left and right arrows turn them, Shift for 1°" aria-keyshortcuts="Enter ArrowLeft ArrowRight Shift+ArrowLeft Shift+ArrowRight" title="Tap to flip the axes, drag to turn them"
      className={`axes-gizmo-button absolute flex h-16 w-16 touch-none items-center justify-center rounded-full ${tone} ${hidden ? "" : "pointer-events-auto"} ${drag ? "cursor-grabbing" : "cursor-grab"} focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-[10px] focus-visible:outline-accent`}
      style={{ "--gizmo-x": `${offset.x}px`, "--gizmo-y": `${offset.y}px` } as React.CSSProperties}
      onPointerDown={onPointerDown} onPointerMove={onPointerMove} onPointerUp={onPointerUp} onPointerCancel={onPointerCancel} onKeyDown={onKeyDown}
      onClick={(event) => { if (dragged.current && event.detail) { dragged.current = false; return; } tap(); }}>
      <svg width={R * 2} height={R * 2} viewBox={`0 0 ${R * 2} ${R * 2}`} aria-hidden="true" className="overflow-visible">
        {snap > 0 && <circle key={snap} cx={R} cy={R} r={14} className="axes-snap" fill="none" stroke="var(--accent)" strokeWidth={1.5} />}
        <g key={nudge} className={nudge ? "axes-nudge" : undefined} style={{ transformOrigin: `${R}px ${R}px` }}>
          <ArrowLine from={{ x: R, y: R }} to={{ x: R + y.x, y: R + y.y }} color="currentColor" width={1.75} />
          <ArrowLine from={{ x: R, y: R }} to={{ x: R + x.x, y: R + x.y }} color="currentColor" width={1.75} />
          <circle cx={R} cy={R} r={2.5} fill="currentColor" />
          {([["x", xLabel], ["y", yLabel]] as const).map(([text, spot]) => <text key={text} x={R + spot.x} y={R + spot.y + 4} textAnchor="middle" fill="currentColor" stroke="var(--paper)" strokeWidth={3} paintOrder="stroke" className="font-mono text-[12px]">{text}</text>)}
        </g>
      </svg>
      {turning && <span aria-hidden="true" className="axes-angle pointer-events-none absolute -translate-x-1/2 -translate-y-1/2 rounded-[6px] bg-panel px-1.5 font-mono text-[12px] leading-5 tabular-nums text-accent shadow-sm" style={{ left: R + angleSpot.x, top: R + angleSpot.y }}>{deg}°</span>}
    </button>
  </div>;
}
