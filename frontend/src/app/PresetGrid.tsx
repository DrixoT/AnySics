import { presets } from "../scene/presets";
import type { Scene } from "../scene/types";
import { Popover, PopoverContent, PopoverTrigger } from "../components/ui/popover";
import { Button } from "../components/ui/button";
import { Tooltip, TooltipContent, TooltipTrigger } from "../components/ui/tooltip";
import { SquaresFour } from "@phosphor-icons/react";
import { useState } from "react";
import { Stage as KonvaStage, Layer, Group } from "react-konva";
import { useThemeTokens } from "../theme";
import { SceneDrawing } from "../canvas/Stage";
import { surfaceEnd } from "../scene/geometry";

function SceneSketch({ scene }: { scene: Scene }) {
  const tokens = useThemeTokens();
  const points = [...scene.surfaces.flatMap((surface) => { const end = surfaceEnd(surface); return [surface.x, surface.y, end.x, end.y, end.x, surface.y]; }), ...scene.bodies.flatMap((body) => [body.x - 32, body.y - 32, body.x + 32, body.y + 32]), ...scene.pulleys.flatMap((pulley) => [pulley.x - 36, pulley.y - 36, pulley.x + 36, pulley.y + 36])];
  const minX = Math.min(...points), maxX = Math.max(...points), minY = Math.min(...points), maxY = Math.max(...points), scale = Math.min(104 / Math.max(1, maxX - minX), 64 / Math.max(1, maxY - minY));
  return <div aria-hidden="true" className="pointer-events-none"><KonvaStage width={120} height={80}><Layer><Group x={(120-(maxX-minX)*scale)/2-minX*scale} y={(80-(maxY-minY)*scale)/2-minY*scale} scaleX={scale} scaleY={scale}><SceneDrawing scene={scene} tokens={tokens} mini /></Group></Layer></KonvaStage></div>;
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
