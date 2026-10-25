import { ArrowClockwise, Check } from "@phosphor-icons/react";
import { Skeleton } from "../components/ui/skeleton";

export function CheckAction({ state, disabled, onCheck }: { state: "idle" | "checking" | "done" | "error"; disabled: boolean; onCheck: () => void }) {
  if (state === "checking") return <Skeleton role="status" aria-label="Checking" className="h-14 w-14" />;
  return <button type="button" aria-label={state === "error" ? "Retry" : "Check"} title={state === "error" ? "Retry" : "Check"} disabled={disabled} className="flex h-14 w-14 items-center justify-center rounded-[8px] bg-accent text-on-accent shadow-sm focus-visible:outline focus-visible:outline-2 focus-visible:outline-accent disabled:cursor-not-allowed disabled:opacity-40 active:-translate-y-px" onClick={onCheck}>{state === "error" ? <ArrowClockwise size={26} weight="regular" /> : <Check size={26} weight="bold" />}</button>;
}
