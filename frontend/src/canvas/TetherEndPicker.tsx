import { useSceneStore } from "../scene/store";
import type { Scene, Tether } from "../scene/types";
import { ToggleGroup, ToggleGroupItem } from "../components/ui/toggle-group";
import { Tooltip, TooltipContent, TooltipTrigger } from "../components/ui/tooltip";
import { PostEndGlyph } from "../glyphs/tools";
import { endNames, tetherEnds } from "./tether";

/**
 * Which end of its block's surface the selected rope is tied to, as two glyphs of the block tied at either end (tilted
 * as the surface is), one undo step a change. An end with a block or a pulley in the way, or too close to the block,
 * cannot be chosen.
 */
export function TetherEndPicker({ scene, tether }: { scene: Scene; tether: Tether }) {
  const body = scene.bodies.find(({ id }) => id === tether.bodyId), surface = body && scene.surfaces.find(({ id }) => id === body.surfaceId);
  if (!body || !surface || tether.end === "hook") return null;
  const names = endNames(surface).map((name) => name.toLowerCase()), clear = tetherEnds({ ...scene, tethers: scene.tethers.filter(({ id }) => id !== tether.id) }, body);
  return <ToggleGroup type="single" value={String(tether.end)} aria-label="Post" className="h-11 w-36 gap-0.5 rounded-[8px] border border-hairline bg-panel p-0.5 shadow-sm"
    onValueChange={(next: string) => { const end = next === "1" ? 1 : 0; if (next && end !== tether.end) useSceneStore.getState().update(tether.id, { end }); }}>
    {([0, 1] as const).map((end) => {
      const open = end === tether.end || clear.includes(end);
      return <Tooltip key={end}><TooltipTrigger asChild><span className="inline-flex h-full min-w-0 flex-1"><ToggleGroupItem value={String(end)} disabled={!open} aria-label={`Post at the ${names[end]}`} className="h-full min-w-0 flex-1 p-0 [&_svg]:size-7"><PostEndGlyph end={end} angleDeg={surface.angleDeg} /></ToggleGroupItem></span></TooltipTrigger><TooltipContent>{open ? `Tie it to a post at the ${names[end]}` : `A block or a pulley is in the way at the ${names[end]}`}</TooltipContent></Tooltip>;
    })}
  </ToggleGroup>;
}
