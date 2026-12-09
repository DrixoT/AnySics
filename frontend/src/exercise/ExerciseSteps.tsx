import { ArrowUpRight, Ruler } from "@phosphor-icons/react";
import { AxesGlyph } from "../glyphs/tools";
import { EXERCISE_STEPS, useSceneStore, type ExerciseStep } from "../scene/store";

const STEPS: Record<ExerciseStep, { name: string; tip: string; glyph: React.ReactNode }> = {
  forces: { name: "Forces", tip: "Draw every force and aim it, and the acceleration a of each body that speeds up or slows down: Check judges which arrows belong and which way, not their sizes", glyph: <ArrowUpRight size={18} /> },
  sizes: { name: "Sizes", tip: "Give each force its size in newtons and each a in m/s²: Check judges the sizes too", glyph: <Ruler size={18} /> },
  axes: { name: "Axes", tip: "Turn the x and y axes, move their origin and mark each force's moment about it: Play my forces writes ΣF = m·a on them", glyph: <AxesGlyph width={18} height={18} /> },
};

/**
 * The exercise's three steps, beside the undo and redo: Forces (draw and aim the forces and each body's acceleration;
 * Check never judges sizes here), Sizes (Check judges the typed sizes too, a's in m/s²) and Axes (the scene's one set of axes, and the moments about their origin, which
 * Check judges; sizes are not). Changing step clears the last check, which belonged to the step it was made in.
 */
export function ExerciseSteps() {
  const step = useSceneStore((state) => state.exerciseStep);
  return <div role="radiogroup" aria-label="Exercise step" className="absolute left-[114px] top-4 z-30 flex gap-0.5 rounded-[8px] border border-hairline bg-panel p-0.5 shadow-sm">
    {EXERCISE_STEPS.map((key) => {
      const { name, tip, glyph } = STEPS[key], on = step === key;
      return <button key={key} type="button" role="radio" aria-checked={on} title={tip} onClick={() => useSceneStore.getState().setExerciseStep(key)}
        className={`flex h-10 items-center gap-1.5 rounded-[6px] px-2.5 font-sans text-[14px] transition-colors duration-[var(--dur-ui)] focus-visible:outline focus-visible:outline-2 focus-visible:outline-accent active:-translate-y-px ${on ? "bg-accent text-on-accent" : "text-ink hover:bg-ink/5"}`}>
        <span aria-hidden="true" className={`flex ${on ? "" : "text-accent"}`}>{glyph}</span>{name}
      </button>;
    })}
  </div>;
}
