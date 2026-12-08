import { useEffect, useLayoutEffect, useRef, useState } from "react";
import type { CSSProperties } from "react";
import { CaretRight, CircleDashed, FlagPennant } from "@phosphor-icons/react";
import { forceNames } from "../glyphs/forces";
import { exerciseFindingKey, feedbackMessage, nextFeedbackStep } from "./feedback";
import type { FeedbackFlag } from "./feedback";
import { layoutFlags } from "./flagLayout";
import type { FlagArrow, FlagBody, FlagObstacle, FlagPosition } from "./flagLayout";

/** The missing-forces flag's name: "3 forces missing on this block", singular for one. */
export const missingLabel = (count: number) => `${count} ${count === 1 ? "force" : "forces"} missing on this block`;

type PlacedFlag = FeedbackFlag & FlagPosition & { exiting?: boolean };
const noObstacles: FlagObstacle[] = [];

function FlagPopover({ flag, flags, bodies, arrows, step, size }: { flag: PlacedFlag; flags: PlacedFlag[]; bodies: FlagBody[]; arrows: FlagArrow[]; step: number; size: { width: number; height: number } }) {
  const ref = useRef<HTMLDivElement>(null), [box, setBox] = useState({ width: 240, height: 80 });
  const maxWidth = Math.min(416, size.width - 32), { width, height } = box, message = feedbackMessage(flag, step);
  useLayoutEffect(() => {
    if (!ref.current) return;
    const observer = new ResizeObserver(([entry]) => setBox({ width: entry.borderBoxSize[0]?.inlineSize ?? entry.contentRect.width, height: entry.borderBoxSize[0]?.blockSize ?? entry.contentRect.height }));
    observer.observe(ref.current);
    return () => observer.disconnect();
  }, []);
  const clampX = (x: number) => Math.max(16, Math.min(size.width - width - 16, x));
  const candidates = [
    { x: clampX(flag.x - width / 2), y: flag.y - height - 32 },
    { x: clampX(flag.x - width / 2), y: flag.y + 32 },
    { x: flag.x + 32, y: flag.y - height / 2 },
    { x: flag.x - width - 32, y: flag.y - height / 2 },
  ];
  for (let y = 16; y + height <= size.height - 16; y += 24) candidates.push({ x: clampX(flag.x - width / 2), y });
  // The line must never hide the arrow or body it talks about: sample every arrow and body box as obstacles.
  const obstacles = [
    ...arrows.flatMap(({ start, tip }) => Array.from({ length: 7 }, (_, i) => ({ x: start.x + (tip.x - start.x) * i / 6, y: start.y + (tip.y - start.y) * i / 6, r: 10 }))),
    ...bodies.map(({ x, y, halfSize }) => ({ x, y, r: halfSize * 1.42 })),
    ...flags.map(({ x, y }) => ({ x, y, r: 24 })),
  ];
  const point = candidates.find(({ x, y }) => x >= 16 && y >= 16 && x + width <= size.width - 16 && y + height <= size.height - 16
    && obstacles.every((o) => o.x + o.r <= x || o.x - o.r >= x + width || o.y + o.r <= y || o.y - o.r >= y + height))
    ?? candidates.find(({ x, y }) => x >= 16 && y >= 16 && x + width <= size.width - 16 && y + height <= size.height - 16
      && flags.every((other) => other.x + 24 <= x || other.x - 24 >= x + width || other.y + 24 <= y || other.y - 24 >= y + height));
  if (!point) return null;
  const pointer = point.y + height <= flag.y ? "down" : point.y >= flag.y ? "up" : point.x > flag.x ? "left" : "right";
  return <div ref={ref} role="status" data-feedback data-pointer={pointer} className="exercise-feedback feedback-popover absolute z-30 rounded-[8px] border border-hairline bg-panel px-3 py-2 font-sans text-[14px] text-ink shadow-sm" style={{ left: point.x, top: point.y, width: "max-content", maxWidth, "--flag-pointer-x": `${Math.max(16, Math.min(width - 24, flag.x - point.x))}px`, "--flag-pointer-y": `${Math.max(16, Math.min(height - 16, flag.y - point.y))}px` } as CSSProperties}>
    {message && <div>{message}</div>}
    <div role="img" aria-label={`Step ${step} of ${flag.steps}`} className="mt-2 flex justify-center gap-2">
      {Array.from({ length: flag.steps }, (_, index) => <span key={index} aria-hidden="true" className={`h-1.5 w-1.5 rounded-full ${index + 1 === step ? "bg-accent" : "bg-hairline"}`} />)}
    </div>
  </div>;
}

/** `behind`: a picker (the force ring, or the choices of who exerts a force) is open, and its buttons must take the tap where a flag sits under them. */
export function ExerciseFlags({ flags, bodies, arrows, obstacles = noObstacles, size, activeKey, step, behind = false, onStep }: {
  flags: FeedbackFlag[]; bodies: FlagBody[]; arrows: FlagArrow[]; size: { width: number; height: number };
  obstacles?: FlagObstacle[];
  activeKey: string | null; step: number; behind?: boolean; onStep: (key: string | null, step: number) => void;
}) {
  const [placed, setPlaced] = useState<PlacedFlag[]>([]), [visited, setVisited] = useState<Set<string>>(() => new Set());
  const geometry = useRef({ bodies, arrows, obstacles, size });
  useEffect(() => {
    const unchanged = geometry.current.bodies === bodies && geometry.current.arrows === arrows && geometry.current.obstacles === obstacles && geometry.current.size === size;
    geometry.current = { bodies, arrows, obstacles, size };
    setPlaced((previous) => {
      const positions = layoutFlags(flags.map((flag) => ({ key: flag.key, bodyId: flag.findings[0].bodyId, studentForceId: flag.findings[0].studentForceId })), bodies, arrows, size, unchanged ? previous : [], obstacles);
      return [...positions.map((position) => ({ ...flags.find(({ key }) => key === position.key)!, ...position })), ...previous.filter((old) => !flags.some(({ key }) => key === old.key)).map((old) => ({ ...old, exiting: true }))];
    });
  }, [flags, bodies, arrows, obstacles, size]);
  useEffect(() => {
    if (!placed.some((flag) => flag.exiting)) return;
    const timer = setTimeout(() => setPlaced((current) => current.filter((flag) => !flag.exiting)), window.matchMedia("(prefers-reduced-motion: reduce)").matches ? 0 : 180);
    return () => clearTimeout(timer);
  }, [placed]);
  const active = placed.find((flag) => flag.key === activeKey && !flag.exiting), overlay = active && active.findings[0].kind !== "optional" && step === active.steps;
  return <>
    {placed.map((flag) => {
      const missing = flag.findings[0].kind === "missing", optional = flag.findings[0].kind === "optional", count = flag.findings.length;
      return <div key={flag.key} className={`absolute ${behind ? "z-20" : "z-40"} h-11 w-11 -translate-x-1/2 -translate-y-1/2`} hidden={!!overlay && flag.key !== activeKey} style={{ left: flag.x, top: flag.y }}>
        <button type="button" aria-label={optional ? `Optional: ${forceNames[flag.findings[0].forceType]}` : missing ? missingLabel(count) : `Flag: ${forceNames[flag.findings[0].forceType]}`} title={optional ? "Optional" : missing ? "Missing" : "Flag"} aria-expanded={flag.key === activeKey} disabled={flag.exiting} className={`exercise-flag relative flex h-11 w-11 items-center justify-center rounded-full focus-visible:outline focus-visible:outline-2 focus-visible:outline-accent ${flag.exiting ? "exercise-flag-exit" : ""} ${optional || flag.findings.every((finding) => visited.has(exerciseFindingKey(finding))) ? "text-muted" : "text-signal"}`} onClick={() => {
          const next = nextFeedbackStep(step, activeKey === flag.key, flag.steps);
          if (next.step === flag.steps) setVisited((current) => new Set([...current, ...flag.findings.map(exerciseFindingKey)]));
          onStep(next.active ? flag.key : null, next.step);
        }}>
          {optional ? <CircleDashed size={26} /> : <FlagPennant size={26} weight={missing ? "regular" : "fill"} />}
          {missing && count >= 2 && <span aria-hidden="true" className="absolute bottom-0 right-0 flex h-4 min-w-4 items-center justify-center rounded-full bg-panel px-0.5 font-mono text-[12px] tabular-nums">+{count}<svg aria-hidden="true" width="8" height="6" viewBox="0 0 8 6" className="ml-px"><path d="M0.5 3h6M4.5 1l2 2-2 2" fill="none" stroke="currentColor" strokeWidth="1.25" strokeLinecap="round" strokeLinejoin="round" /></svg></span>}
          <CaretRight className="absolute right-0 top-1" size={12} weight="bold" />
        </button>
      </div>;
    })}
    {active && <FlagPopover flag={active} flags={placed.filter((flag) => !overlay || flag.key === activeKey)} bodies={bodies} arrows={arrows} step={step} size={size} />}
  </>;
}
