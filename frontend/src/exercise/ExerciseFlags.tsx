import { useEffect, useLayoutEffect, useRef, useState } from "react";
import type { CSSProperties } from "react";
import { CaretRight, Check, CircleDashed, FlagPennant } from "@phosphor-icons/react";
import type { StudentForce } from "../analyze/api";
import { forceNames } from "../glyphs/forces";
import { aboutAcceleration, exerciseFindingKey, feedbackMessage, nextFeedbackStep, overlaid } from "./feedback";
import type { FeedbackFlag } from "./feedback";
import { crosses, layoutFlags } from "./flagLayout";
import type { FlagArrow, FlagBody, FlagObstacle, FlagPosition, FlagSegment } from "./flagLayout";

/** The missing-forces flag's name: "3 forces missing on this block", singular for one. */
export const missingLabel = (count: number) => `${count} ${count === 1 ? "force" : "forces"} missing on this block`;
/** The name of the flag for a body's missing acceleration, which has its own flag beside the missing forces'. */
export const ACCELERATION_MISSING = "Acceleration missing on this block";

type PlacedFlag = FeedbackFlag & FlagPosition & { exiting?: boolean };
type PlacedCheck = FlagPosition & { forceId: string; exiting?: boolean };
const noObstacles: FlagObstacle[] = [];
const noSegments: FlagSegment[] = [];
const noCorrect: StudentForce[] = [];

function FlagPopover({ flag, flags, checks, bodies, arrows, segments, reserved, step, size, onPick }: { flag: PlacedFlag; flags: PlacedFlag[]; checks: PlacedCheck[]; bodies: FlagBody[]; arrows: FlagArrow[]; segments: FlagSegment[]; reserved: FlagObstacle[]; step: number; size: { width: number; height: number }; onPick: (step: number) => void }) {
  const ref = useRef<HTMLDivElement>(null), [box, setBox] = useState({ width: 240, height: 80 });
  const maxWidth = Math.min(416, size.width - 32), { width, height } = box, message = feedbackMessage(flag, step);
  useLayoutEffect(() => {
    if (!ref.current) return;
    const measure = () => {
      if (!ref.current) return;
      const w = ref.current.offsetWidth, h = ref.current.offsetHeight;
      setBox((prev) => prev.width === w && prev.height === h ? prev : { width: w, height: h });
    };
    measure();
    const observer = new ResizeObserver(measure);
    observer.observe(ref.current);
    return () => observer.disconnect();
  }, [message, maxWidth]);
  const clampX = (x: number) => Math.max(16, Math.min(size.width - width - 16, x));
  const clampY = (y: number) => Math.max(16, Math.min(size.height - height - 16, y));
  const primary = [
    { x: clampX(flag.x - width / 2), y: flag.y - height - 32 },
    { x: clampX(flag.x - width / 2), y: flag.y + 32 },
    { x: flag.x + 32, y: clampY(flag.y - height / 2) },
    { x: flag.x - width - 32, y: clampY(flag.y - height / 2) },
  ];
  const columns = new Set([
    clampX(flag.x - width / 2),
    clampX(flag.x - width + 24),
    clampX(flag.x - 24),
    clampX(flag.x - width - 32),
    clampX(flag.x + 32),
    16,
    clampX(size.width - width - 16),
  ]);
  for (let x = 16; x + width <= size.width - 16; x += 24) columns.add(x);
  const rows = new Set([clampY(flag.y - height - 32), clampY(flag.y + 32), clampY(flag.y - height / 2)]);
  for (let y = 16; y + height <= size.height - 16; y += 16) rows.add(y);
  const fallback: { x: number; y: number }[] = [];
  for (const x of columns) for (const y of rows) fallback.push({ x, y });
  const boxDist = ({ x, y }: { x: number; y: number }) => Math.hypot(Math.max(0, x - flag.x, flag.x - x - width), Math.max(0, y - flag.y, flag.y - y - height));
  fallback.sort((a, b) => boxDist(a) - boxDist(b));
  const candidates = [...primary, ...fallback];
  // The line must never hide the arrow or body it talks about: sample every arrow, its symbol and every body box as obstacles.
  const obstacles = [
    ...arrows.flatMap(({ start, tip }) => Array.from({ length: 7 }, (_, i) => ({ x: start.x + (tip.x - start.x) * i / 6, y: start.y + (tip.y - start.y) * i / 6, r: 10 }))),
    ...bodies.map(({ x, y, halfSize, rotationDeg }) => {
      const rad = rotationDeg * Math.PI / 180;
      return { x, y, r: halfSize * (Math.abs(Math.cos(rad)) + Math.abs(Math.sin(rad))) + 4 };
    }),
    ...arrows.flatMap(({ label }) => label ? [{ x: label.x + label.width / 2, y: label.y + label.height / 2, r: Math.max(label.width, label.height) / 2 + 4 }] : []),
    ...flags.map(({ x, y }) => ({ x, y, r: 24 })),
    ...checks.map(({ x, y }) => ({ x, y, r: 15 })),
    ...reserved.map(({ x, y, radius }) => ({ x, y, r: radius })),
    ...segments.flatMap(({ from, to }) => {
      const n = Math.max(1, Math.ceil(Math.hypot(to.x - from.x, to.y - from.y) / 12));
      return Array.from({ length: n + 1 }, (_, i) => ({ x: from.x + (to.x - from.x) * i / n, y: from.y + (to.y - from.y) * i / n, r: 3 }));
    }),
  ];
  // The bubble's pointer must reach its mark in a straight line that no slope, wall or rope cuts, or it seems to talk about that line.
  const inSight = ({ x, y }: { x: number; y: number }) => {
    const near = { x: Math.max(x, Math.min(x + width, flag.x)), y: Math.max(y, Math.min(y + height, flag.y)) };
    return segments.every(({ from, to }) => !crosses(flag, near, from, to));
  };
  const inside = ({ x, y }: { x: number; y: number }) => x >= 16 && y >= 16 && x + width <= size.width - 16 && y + height <= size.height - 16;
  const free = ({ x, y }: { x: number; y: number }) => obstacles.every((o) => o.x + o.r <= x || o.x - o.r >= x + width || o.y + o.r <= y || o.y - o.r >= y + height);
  // A clear sightline first; a mark enclosed by lines (inside a wedge) may have none, so then any spot that hides nothing.
  // A sightline only wins beside the mark; farther out, the nearest clear spot wins and a leader ties it back.
  // Distance first: it is the cheap test, and it ends the scan of the far grid early.
  const point = candidates.find((spot) => boxDist(spot) <= 48 && inside(spot) && free(spot) && inSight(spot))
    ?? candidates.find((spot) => inside(spot) && free(spot))
    ?? candidates.find(({ x, y }) => inside({ x, y })
      && flags.every((other) => other.x + 24 <= x || other.x - 24 >= x + width || other.y + 24 <= y || other.y - 24 >= y + height));
  if (!point) return null;
  const dx = Math.max(0, point.x - flag.x, flag.x - point.x - width), dy = Math.max(0, point.y - flag.y, flag.y - point.y - height);
  // Farther than a beside-spot (32px), a caret would point at whatever lies between: a dashed leader runs to the mark instead.
  const far = Math.hypot(dx, dy) > 48, near = { x: Math.max(point.x, Math.min(point.x + width, flag.x)), y: Math.max(point.y, Math.min(point.y + height, flag.y)) };
  const gap = Math.hypot(flag.x - near.x, flag.y - near.y) || 1;
  const pointer = far ? "none" : dy >= dx ? (point.y + height / 2 <= flag.y ? "down" : "up") : (point.x + width / 2 >= flag.x ? "left" : "right");
  return <>
  {far && <svg aria-hidden="true" className="exercise-feedback-leader pointer-events-none absolute left-0 top-0 z-30 overflow-visible text-muted" width={1} height={1}>
    <line x1={near.x} y1={near.y} x2={flag.x - (flag.x - near.x) / gap * 22} y2={flag.y - (flag.y - near.y) / gap * 22} stroke="currentColor" strokeWidth={1} strokeDasharray="3 3" strokeLinecap="round" />
  </svg>}
  <div ref={ref} role="status" data-feedback data-pointer={pointer} className="exercise-feedback feedback-popover absolute z-30 rounded-[8px] border border-hairline bg-panel px-3 py-2 font-sans text-[14px] text-ink shadow-sm" style={{ left: point.x, top: point.y, width: "max-content", maxWidth, "--flag-pointer-x": `${Math.max(16, Math.min(width - 24, flag.x - point.x - 4))}px`, "--flag-pointer-y": `${Math.max(16, Math.min(height - 20, flag.y - point.y - 4))}px` } as CSSProperties}>
    {message && <div>{message}</div>}
    <div role="group" aria-label={`Step ${step} of ${flag.steps}`} className="mt-0.5 -mb-1.5 flex justify-center">
      {Array.from({ length: flag.steps }, (_, index) => <button key={index} type="button" aria-label={`Step ${index + 1}`} aria-current={index + 1 === step ? "step" : undefined} onClick={() => onPick(index + 1)} className="group pointer-events-auto flex h-6 w-6 items-center justify-center rounded-full focus-visible:outline focus-visible:outline-2 focus-visible:outline-accent">
        <span aria-hidden="true" className={`h-1.5 w-1.5 rounded-full transition-[transform,background-color] duration-[var(--dur-ui)] group-hover:scale-150 ${index + 1 === step ? "bg-accent" : "bg-muted/60 group-hover:bg-muted"}`} />
      </button>)}
    </div>
  </div>
  </>;
}

/** `behind`: a picker (the force ring, or the choices of who exerts a force) is open, and its buttons must take the tap where a flag sits under them. */
export function ExerciseFlags({ flags, correct = noCorrect, bodies, arrows, obstacles = noObstacles, segments = noSegments, size, activeKey, step, behind = false, onStep }: {
  flags: FeedbackFlag[]; correct?: StudentForce[]; bodies: FlagBody[]; arrows: FlagArrow[]; size: { width: number; height: number };
  obstacles?: FlagObstacle[]; segments?: FlagSegment[];
  activeKey: string | null; step: number; behind?: boolean; onStep: (key: string | null, step: number) => void;
}) {
  const [placed, setPlaced] = useState<{ flags: PlacedFlag[]; checks: PlacedCheck[] }>({ flags: [], checks: [] }), [visited, setVisited] = useState<Set<string>>(() => new Set());
  const geometry = useRef({ bodies, arrows, obstacles, segments, size });
  useEffect(() => {
    const unchanged = geometry.current.bodies === bodies && geometry.current.arrows === arrows && geometry.current.obstacles === obstacles && geometry.current.segments === segments && geometry.current.size === size;
    geometry.current = { bodies, arrows, obstacles, segments, size };
    setPlaced((previous) => {
      const flagAnchors = flags.map((flag) => ({ key: flag.key, bodyId: flag.findings[0].bodyId, studentForceId: flag.findings[0].studentForceId }));
      const checkAnchors = correct.map((force) => ({ key: `correct:${force.id}`, bodyId: force.bodyId, studentForceId: force.id, half: 11 }));
      // Flags come first in layoutFlags so they keep first choice of position over check marks.
      const livingFlags = previous.flags.filter((item) => !item.exiting);
      const allFlagsSurviving = flags.every((flag) => livingFlags.some((old) => old.key === flag.key));
      const prior = unchanged ? [...livingFlags, ...(allFlagsSurviving ? previous.checks.filter((item) => !item.exiting) : [])] : [];
      const positions = layoutFlags([...flagAnchors, ...checkAnchors], bodies, arrows, size, prior, obstacles, segments);
      const byKey = new Map(positions.map((position) => [position.key, position]));
      return {
        flags: [
          ...flags.flatMap((flag) => { const pos = byKey.get(flag.key); return pos ? [{ ...flag, ...pos }] : []; }),
          ...previous.flags.filter((old) => !flags.some(({ key }) => key === old.key)).map((old) => ({ ...old, exiting: true })),
        ],
        checks: [
          ...correct.flatMap((force) => { const pos = byKey.get(`correct:${force.id}`); return pos ? [{ ...pos, forceId: force.id }] : []; }),
          ...previous.checks.filter((old) => !correct.some(({ id }) => `correct:${id}` === old.key)).map((old) => ({ ...old, exiting: true })),
        ],
      };
    });
  }, [flags, correct, bodies, arrows, obstacles, segments, size]);
  useEffect(() => {
    if (!placed.flags.some((flag) => flag.exiting) && !placed.checks.some((check) => check.exiting)) return;
    const timer = setTimeout(() => setPlaced((current) => ({
      flags: current.flags.filter((flag) => !flag.exiting),
      checks: current.checks.filter((check) => !check.exiting),
    })), window.matchMedia("(prefers-reduced-motion: reduce)").matches ? 0 : 180);
    return () => clearTimeout(timer);
  }, [placed]);
  const active = placed.flags.find((flag) => flag.key === activeKey && !flag.exiting), overlay = active && overlaid(active) && step === active.steps;
  const activeFlagOrder = new Map(placed.flags.filter((flag) => !flag.exiting).map((flag, index) => [flag.key, index]));
  const activeCheckOrder = new Map(placed.checks.filter((check) => !check.exiting).map((check, index) => [check.key, activeFlagOrder.size + index]));
  return <>
    <svg aria-hidden="true" className="pointer-events-none absolute inset-0 z-10 h-full w-full overflow-visible">
      {placed.flags.map((flag) => {
        const forceId = flag.findings[0].studentForceId;
        if (!forceId || (overlay && flag.key !== activeKey)) return null;
        const arrow = arrows.find(({ id }) => id === forceId);
        if (!arrow) return null;
        const end = arrow.mark?.tie ?? arrow.tip, dx = flag.x - end.x, dy = flag.y - end.y, dist = Math.hypot(dx, dy);
        if (dist <= 14) return null;
        const optional = flag.findings[0].kind === "optional", muted = optional || flag.findings.every((finding) => visited.has(exerciseFindingKey(finding)));
        const delay = flag.exiting ? undefined : `${(activeFlagOrder.get(flag.key) ?? 0) * 60}ms`;
        return <line key={`leader-${flag.key}`} data-flag-leader={forceId} x1={end.x} y1={end.y} x2={flag.x - dx / dist * 14} y2={flag.y - dy / dist * 14} stroke="currentColor" strokeOpacity={0.6} strokeWidth={1} strokeLinecap="round" className={`exercise-leader ${flag.exiting ? "exercise-leader-exit" : ""} ${muted ? "text-muted" : "text-signal"}`} style={delay ? { animationDelay: delay } : undefined} />;
      })}
    </svg>
    {placed.flags.map((flag) => {
      const missing = flag.findings[0].kind === "missing", optional = flag.findings[0].kind === "optional", count = flag.findings.length, acceleration = aboutAcceleration(flag.findings[0]);
      const delay = flag.exiting ? undefined : `${(activeFlagOrder.get(flag.key) ?? 0) * 60}ms`;
      return <div key={flag.key} className={`absolute ${behind ? "z-20" : "z-40"} h-11 w-11 -translate-x-1/2 -translate-y-1/2`} hidden={!!overlay && flag.key !== activeKey} style={{ left: flag.x, top: flag.y }}>
        <button type="button" aria-label={optional ? `Optional: ${forceNames[flag.findings[0].forceType]}` : missing ? acceleration ? ACCELERATION_MISSING : missingLabel(count) : `Flag: ${forceNames[flag.findings[0].forceType]}`} title={optional ? "Optional" : missing ? "Missing" : "Flag"} aria-expanded={flag.key === activeKey} disabled={flag.exiting} className={`exercise-flag relative flex h-11 w-11 items-center justify-center rounded-full aria-expanded:before:pointer-events-none aria-expanded:before:absolute aria-expanded:before:inset-[5px] aria-expanded:before:rounded-full aria-expanded:before:ring-2 aria-expanded:before:ring-ink aria-expanded:before:content-[''] focus-visible:outline focus-visible:outline-2 focus-visible:outline-accent ${flag.exiting ? "exercise-flag-exit" : ""} ${optional || flag.findings.every((finding) => visited.has(exerciseFindingKey(finding))) ? "text-muted" : "text-signal"}`} style={delay ? { animationDelay: delay } : undefined} onClick={() => {
          const next = nextFeedbackStep(step, activeKey === flag.key, flag.steps);
          if (next.step === flag.steps) setVisited((current) => new Set([...current, ...flag.findings.map(exerciseFindingKey)]));
          onStep(next.active ? flag.key : null, next.step);
        }}>
          {optional && <span aria-hidden="true" className="absolute inset-[5px] rounded-full bg-panel/90" />}
          {optional ? <CircleDashed size={26} className="relative" /> : <FlagPennant size={26} weight={missing ? "regular" : "fill"} />}
          {missing && <span aria-hidden="true" className={`absolute bottom-0 ${(bodies.find(({ id }) => id === flag.findings[0].bodyId)?.x ?? flag.x) > flag.x ? "left-0" : "right-0"} flex h-4 min-w-4 items-center justify-center rounded-full bg-panel px-0.5 font-mono text-[12px] tabular-nums`}>+{acceleration ? "a" : count}</span>}
          <CaretRight className={`absolute right-0 top-1 transition-opacity duration-[var(--dur-ui)] motion-reduce:transition-none ${flag.key === activeKey ? "opacity-0" : ""}`} size={12} weight="bold" />
        </button>
      </div>;
    })}
    {placed.checks.map((check) => {
      const delay = check.exiting ? undefined : `${(activeCheckOrder.get(check.key) ?? 0) * 60}ms`;
      return <div key={check.key} aria-hidden="true" hidden={!!overlay} className="pointer-events-none absolute z-20 flex h-[22px] w-[22px] -translate-x-1/2 -translate-y-1/2 items-center justify-center" style={{ left: check.x, top: check.y }}>
        <span data-force-id={check.forceId} className={`exercise-correct flex h-[22px] w-[22px] items-center justify-center rounded-full bg-success text-on-success ${check.exiting ? "exercise-flag-exit" : ""}`} style={delay ? { animationDelay: delay } : undefined}>
          <Check size={14} weight="bold" />
        </span>
      </div>;
    })}
    {active && <FlagPopover flag={active} flags={placed.flags.filter((flag) => !overlay || flag.key === activeKey)} checks={overlay ? [] : placed.checks.filter((check) => !check.exiting)} bodies={bodies} arrows={arrows} segments={segments} reserved={obstacles} step={step} size={size} onPick={(next) => {
      if (next === active.steps) setVisited((current) => new Set([...current, ...active.findings.map(exerciseFindingKey)]));
      onStep(active.key, next);
    }} />}
  </>;
}
