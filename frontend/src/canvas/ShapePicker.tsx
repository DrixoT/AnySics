import { useSceneStore } from "../scene/store";
import type { Body, Shape } from "../scene/types";
import { ToggleGroup, ToggleGroupItem } from "../components/ui/toggle-group";
import { Tooltip, TooltipContent, TooltipTrigger } from "../components/ui/tooltip";
import { ShapeGlyph } from "../glyphs/tools";

const CHOICES: { shape: Shape; name: string; tip: string }[] = [
  { shape: "block", name: "Block", tip: "Block: slides" },
  { shape: "ball", name: "Ball", tip: "Ball: rolls, I = 2/5 m r²" },
  { shape: "cylinder", name: "Cylinder", tip: "Cylinder: rolls, I = 1/2 m r²" },
  { shape: "ring", name: "Ring", tip: "Ring: rolls, I = m r²" },
];

/** The selected body's shape, one undo step a change: a block slides, a ball, a cylinder or a ring rolls. */
export function ShapePicker({ body }: { body: Body }) {
  const value = body.shape ?? "block";
  return <ToggleGroup type="single" value={value} aria-label="Shape" className="h-11 w-36 gap-0.5 rounded-[8px] border border-hairline bg-panel p-0.5 shadow-sm"
    onValueChange={(next: string) => { if (next && next !== value) useSceneStore.getState().update(body.id, { shape: next === "block" ? undefined : next as Shape }); }}>
    {CHOICES.map(({ shape, name, tip }) => <Tooltip key={shape}><TooltipTrigger asChild><span className="inline-flex h-full min-w-0 flex-1"><ToggleGroupItem value={shape} aria-label={name} className="h-full min-w-0 flex-1 p-0"><ShapeGlyph shape={shape} /></ToggleGroupItem></span></TooltipTrigger><TooltipContent>{tip}</TooltipContent></Tooltip>)}
  </ToggleGroup>;
}
