import { ArrowsInSimple, EyeSlash, Question, X } from "@phosphor-icons/react";
import type { DescribeNote } from "../analyze/api";
import { useHistory } from "../scene/history";
import { useSceneStore } from "../scene/store";
import type { Scene } from "../scene/types";
import { useDescribe, visibleNotes } from "./describe";

const glyphs: Record<DescribeNote["kind"], { Glyph: typeof Question; name: string; tone: string }> = {
  assumed: { Glyph: Question, name: "Assumed", tone: "text-accent" },
  "left out": { Glyph: EyeSlash, name: "Left out", tone: "text-signal" },
  simplified: { Glyph: ArrowsInSimple, name: "Simplified", tone: "text-muted" },
};

/**
 * What the AI took for granted while drawing the description, at the canvas's top right in Build: one line per value it
 * chose, thing it left out or drew more simply. A line about an element selects it, so its value is one drag away.
 * The card stays while the board comes from that description, and its close glyph puts it away.
 */
export function DescribeNotes({ scene }: { scene: Scene }) {
  const state = useDescribe(), sceneEpoch = useSceneStore((store) => store.sceneEpoch), selectionId = useSceneStore((store) => store.selectionId);
  const history = useHistory((store) => store.build);
  const notes = visibleNotes(state, scene, sceneEpoch, history);
  if (!notes.length) return null;
  const known = new Set([scene.surfaces, scene.bodies, scene.pulleys, scene.ropes, scene.appliedForces, scene.springs, scene.tethers].flatMap((group) => group.map(({ id }) => id)));
  return <section aria-label="What the AI assumed" className="animate-ui-state absolute top-4 right-4 z-30 max-h-[45%] w-[320px] overflow-y-auto rounded-[8px] border border-hairline bg-panel py-1 pr-10 pl-1 shadow-sm" data-state="open">
    <button type="button" aria-label="Close the notes" title="Close" onClick={() => state.dismissNotes()} className="absolute top-1 right-1 inline-flex h-9 w-9 items-center justify-center rounded-[6px] text-muted transition-colors hover:bg-ink/5 hover:text-ink"><X size={16} /></button>
    <ul className="flex flex-col">
      {notes.map((note, index) => {
        const { Glyph, name, tone } = glyphs[note.kind] ?? glyphs.assumed, target = note.elementId && known.has(note.elementId) ? note.elementId : null;
        const body = <><Glyph size={16} weight="bold" className={`mt-0.5 shrink-0 ${tone}`} aria-hidden="true" /><span className="sr-only">{name}: </span><span>{note.text}</span></>;
        return <li key={index}>{target
          ? <button type="button" onClick={() => useSceneStore.getState().select(target)} aria-pressed={selectionId === target} className={`flex w-full items-start gap-2 rounded-[6px] px-2 py-1.5 text-left font-sans text-[14px] leading-snug text-ink transition-colors hover:bg-ink/5 focus-visible:outline focus-visible:outline-2 focus-visible:outline-accent ${selectionId === target ? "bg-accent/10" : ""}`}>{body}</button>
          : <div className="flex items-start gap-2 px-2 py-1.5 font-sans text-[14px] leading-snug text-ink">{body}</div>}</li>;
      })}
    </ul>
  </section>;
}
