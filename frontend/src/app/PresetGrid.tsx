import { presets } from "../scene/presets";
import type { Scene } from "../scene/types";
import { Popover, PopoverContent, PopoverTrigger } from "../components/ui/popover";
import { Button } from "../components/ui/button";
import { Tooltip, TooltipContent, TooltipTrigger } from "../components/ui/tooltip";
import { SquaresFour } from "@phosphor-icons/react";
import { useState } from "react";

function SceneSketch({ scene }: { scene: Scene }) {
  const surface = scene.surfaces[0];
  const angle = (surface?.angleDeg ?? 0) * Math.PI / 180;
  const endX = 36 + Math.cos(angle) * 90;
  const endY = 64 - Math.sin(angle) * 38;
  return <svg viewBox="0 0 120 80" className="h-full w-full" aria-hidden="true">
    {surface && <><path d={`M20 64 L${endX} ${endY}`} stroke="var(--ink)" strokeWidth="2" />{[0, 1, 2, 3, 4, 5].map((n) => { const x = 27 + n * 13; const y = 64 - Math.tan(angle) * (x - 20); return <path key={n} d={`M${x} ${y + 2}l-4 6`} stroke="var(--muted)" strokeWidth="1" />; })}</>}
    {scene.bodies.map((body, index) => <rect key={body.id} x={38 + index * 22} y={39 - Math.min(index, 1) * 8} width="15" height="15" rx="2" fill="var(--panel)" stroke="var(--ink)" strokeWidth="1.5" />)}
    {scene.pulleys.map((pulley) => <g key={pulley.id}><path d="M86 23v6h7" stroke="var(--ink)" strokeWidth="1.5" fill="none" /><circle cx="86" cy="34" r="7" fill="var(--panel)" stroke="var(--ink)" strokeWidth="1.5" /><circle cx="86" cy="34" r="1.5" fill="var(--ink)" /></g>)}
    {scene.ropes.length > 0 && <path d="M52 45L80 34" stroke="var(--muted)" strokeWidth="1.5" />}
  </svg>;
}

export function PresetGrid({ onLoad }: { onLoad: (scene: Scene) => void }) {
  const [open, setOpen] = useState(false);
  return <Popover open={open} onOpenChange={setOpen}>
    <Tooltip><TooltipTrigger asChild><PopoverTrigger asChild><Button variant="ghost" size="icon" aria-label="Presets"><SquaresFour size={20} weight="regular" /></Button></PopoverTrigger></TooltipTrigger><TooltipContent>Presets</TooltipContent></Tooltip>
    <PopoverContent align="end" className="w-[404px] rounded-[8px] border-hairline bg-panel p-3 shadow-lg">
      <div className="grid grid-cols-3 gap-2">{presets.map((scene, index) => <Button key={index} variant="outline" className="h-[80px] w-[120px] overflow-hidden p-0" aria-label={`Preset ${index + 1}`} onClick={() => { onLoad(scene); setOpen(false); }}><SceneSketch scene={scene} /></Button>)}</div>
    </PopoverContent>
  </Popover>;
}
