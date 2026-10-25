import { ArrowClockwise, Check } from "@phosphor-icons/react";
import { Skeleton } from "../components/ui/skeleton";

export function CheckAction({ state, disabled, onCheck }: { state: "idle" | "checking" | "done" | "error"; disabled: boolean; onCheck: () => void }) {
  const checking = state === "checking";
  return <button type="button" aria-label={state === "error" ? "Retry" : "Check"} title={state === "error" ? "Retry" : "Check"} aria-disabled={disabled || checking} aria-busy={checking} className="relative flex h-14 w-14 items-center justify-center rounded-[8px] bg-accent text-on-accent shadow-sm focus-visible:outline focus-visible:outline-2 focus-visible:outline-accent aria-disabled:cursor-not-allowed aria-disabled:opacity-40 active:-translate-y-px" onClick={(event) => { if (disabled || checking) { event.preventDefault(); return; } onCheck(); }}>{checking ? <Skeleton aria-hidden="true" className="absolute inset-0 rounded-[8px] bg-muted/60" /> : state === "error" ? <ArrowClockwise size={26} weight="regular" /> : <Check size={26} weight="bold" />}</button>;
}
