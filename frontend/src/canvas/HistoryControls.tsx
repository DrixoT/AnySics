import { ArrowUUpLeft, ArrowUUpRight } from "@phosphor-icons/react";
import { redo, undo, useHistory } from "../scene/history";

const historyButton = "flex h-11 w-11 items-center justify-center rounded-[8px] text-ink transition-[color,background-color,transform] duration-120 hover:bg-paper active:-translate-y-px disabled:opacity-40 focus-visible:outline focus-visible:outline-2 focus-visible:outline-accent";

/** Undo and redo for the current mode's steps. */
export function HistoryControls({ mode }: { mode: "build" | "exercise" }) {
  const undoCount = useHistory((state) => mode === "build" ? state.build.length : state.exercise.length);
  const redoCount = useHistory((state) => mode === "build" ? state.buildFuture.length : state.exerciseFuture.length);
  return <div role="group" aria-label="History" className="absolute left-4 top-4 z-30 flex rounded-[8px] border border-hairline bg-panel shadow-sm">
    <button type="button" aria-label="Undo" title="Undo" disabled={!undoCount} onClick={() => undo(mode)} className={historyButton}><ArrowUUpLeft size={22} /></button>
    <button type="button" aria-label="Redo" title="Redo" disabled={!redoCount} onClick={() => redo(mode)} className={historyButton}><ArrowUUpRight size={22} /></button>
  </div>;
}
