import { useEffect, useRef } from "react";
import { Play, X } from "@phosphor-icons/react";
import type { Analysis } from "../analyze/api";
import { start } from "../analyze/animate";
import { ActionFeedback } from "../canvas/Feedback";
import { logEvent } from "../events";
import { useSceneStore } from "../scene/store";
import type { Scene } from "../scene/types";
import { planPlay, usePlayForces } from "./playForces";

/**
 * The Play my forces button, left of Check. It plays the student's own forces on the canvas (see PlayedBlocks) against
 * the real motion; pressed before a check, it checks first and plays once the solver's answer is back. After the play
 * one line says how the two motions compare, and a small key tells the two blocks apart.
 */
export function PlayForcesAction({ scene, reference, checkState, unsupported, allCorrect = false, runCheck, centre }: {
  scene: Scene; reference: Analysis | null; checkState: "idle" | "checking" | "done" | "error"; unsupported: boolean; allCorrect?: boolean; runCheck: () => void; centre: number;
}) {
  const plan = usePlayForces((state) => state.plan), playing = usePlayForces((state) => state.playing), waiting = usePlayForces((state) => state.waiting);
  const hasForces = useSceneStore((state) => state.studentForces.length > 0);
  const cancel = useRef<(() => void) | null>(null);
  const ready = checkState === "done" && !!reference && !unsupported;

  const play = (answer: Analysis) => {
    cancel.current?.();
    const next = planPlay(scene, useSceneStore.getState().studentForces, answer), store = usePlayForces.getState();
    store.show(next);
    logEvent("play_forces", { matches: next.matches, seconds: next.seconds });
    if (window.matchMedia("(prefers-reduced-motion: reduce)").matches) { store.at(next.seconds, false); return; }
    const total = next.seconds * 1000;
    cancel.current = start(total, (ms) => usePlayForces.getState().at(ms / 1000, ms < total));
  };

  // Pressed before a check: play as soon as the check brings the solver's answer; give up if the check cannot.
  useEffect(() => {
    if (!waiting) return;
    if (ready && reference) play(reference);
    else if (checkState === "error" || (checkState === "done" && !ready)) usePlayForces.getState().clear();
  }, [waiting, ready, reference, checkState]);
  // Leaving Exercise ends the play.
  useEffect(() => () => { cancel.current?.(); usePlayForces.getState().clear(); }, []);
  useEffect(() => { if (!plan) { cancel.current?.(); cancel.current = null; } }, [plan]);

  if (!hasForces) return null;
  const busy = playing || waiting || checkState === "checking";
  const primary = allCorrect && !plan && !waiting;
  const onClick = () => {
    if (busy) return;
    if (ready && reference) play(reference);
    else { usePlayForces.getState().wait(); runCheck(); }
  };
  return <>
    <div className="absolute bottom-6 z-30 flex items-center gap-3 max-[959px]:flex-col max-[959px]:items-end" style={{ right: centre + 40 }}>
      {plan && !playing && <div className="flex items-center gap-1 rounded-[8px] border border-hairline bg-panel py-1 pr-1 pl-2 font-sans text-[12px] leading-none text-ink">
        <div aria-hidden="true" className="flex flex-col gap-1">
          <span className="flex items-center gap-1.5"><span className="inline-block h-2.5 w-2.5 rounded-[2px] border-2 border-ink bg-panel" />your forces</span>
          <span className="flex items-center gap-1.5 text-muted"><span className="inline-block h-2.5 w-2.5 rounded-[2px] border border-dashed border-muted" />real motion</span>
        </div>
        <button type="button" aria-label="Close the play" title="Close the play" onClick={() => usePlayForces.getState().clear()} className="inline-flex h-9 w-9 items-center justify-center rounded-[6px] text-muted hover:bg-ink/5 hover:text-ink"><X size={14} /></button>
      </div>}
      <button type="button" onClick={onClick} aria-disabled={busy} aria-busy={busy} data-primary={primary ? "true" : undefined} title="Play the motion your forces would give, beside the real one" className={`relative flex h-11 items-center gap-2 rounded-[8px] border px-3 font-sans text-[14px] shadow-sm transition-colors focus-visible:outline focus-visible:outline-2 focus-visible:outline-accent active:-translate-y-px aria-disabled:opacity-60 ${primary ? "border-accent bg-accent text-on-accent" : "border-hairline bg-panel text-ink hover:border-accent"}`}>
        {primary && <span aria-hidden="true" className="force-pulse pointer-events-none absolute inset-0 rounded-[8px] border-2 border-accent" />}
        <Play size={18} weight="fill" className={primary ? "text-on-accent" : "text-accent"} />Play my forces
      </button>
    </div>
    {/* Below 960px the key stacks above Play, so the verdict rises over it. */}
    {plan && !playing && <div role="status" aria-label="Play result"><ActionFeedback issue={{ code: "play", message: plan.verdict }} className="max-[959px]:bottom-[148px]!" /></div>}
  </>;
}
