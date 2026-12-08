import type { Ref } from "react";
import { Check, CircleDashed, FlagPennant } from "@phosphor-icons/react";
import { Tooltip, TooltipContent, TooltipTrigger } from "../components/ui/tooltip";
import type { CheckCounts } from "./feedback";

/** The one-row verdict beside Check: non-zero counts for correct, wrong or missing, and optional findings. */
export function CheckResult({ counts, left, ref }: { counts: CheckCounts; left: number; ref?: Ref<HTMLDivElement> }) {
  const items = [
    ...(counts.correct > 0 ? [{ key: "correct", tip: "Correct", count: counts.correct, icon: <Check size={16} weight="bold" className="text-accent" /> }] : []),
    ...(counts.wrong > 0 ? [{ key: "wrong", tip: "Wrong", count: counts.wrong, icon: <FlagPennant size={16} weight="fill" className="text-signal" /> }] : []),
    ...(counts.optional > 0 ? [{ key: "optional", tip: "Optional", count: counts.optional, icon: <CircleDashed size={16} className="text-muted" /> }] : []),
  ];
  if (!items.length) return null;
  return <div ref={ref} aria-hidden="true" data-check-result className="exercise-result absolute bottom-6 z-30 flex h-11 items-center gap-3 rounded-[8px] border border-hairline bg-panel px-3 shadow-sm" style={{ left }}>
    {items.map(({ key, tip, count, icon }) => <Tooltip key={key}>
      <TooltipTrigger asChild>
        <span data-count={key} className="inline-flex h-full items-center gap-1 font-mono text-[14px] tabular-nums text-ink">{icon}{count}</span>
      </TooltipTrigger>
      <TooltipContent side="top" sideOffset={6}>{tip}</TooltipContent>
    </Tooltip>)}
  </div>;
}
