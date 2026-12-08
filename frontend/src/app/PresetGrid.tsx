import { presets } from "../scene/presets";
import type { Scene } from "../scene/types";
import { Popover, PopoverContent, PopoverTrigger } from "../components/ui/popover";
import { Button } from "../components/ui/button";
import { Tooltip, TooltipContent, TooltipTrigger } from "../components/ui/tooltip";
import { SquaresFour } from "@phosphor-icons/react";
import { useState } from "react";
import { Stage as KonvaStage, Layer, Group } from "react-konva";
import { useThemeTokens } from "../theme";
import { SceneDrawing } from "../canvas/SceneDrawing";
import { sceneBounds } from "../scene/geometry";

function SceneSketch({ scene }: { scene: Scene }) {
  const tokens = useThemeTokens();
  const { minX, minY, maxX, maxY } = sceneBounds(scene), width = maxX - minX, height = maxY - minY, scale = Math.min(104 / Math.max(1, width), 64 / Math.max(1, height), .4);
  return <div aria-hidden="true" className="pointer-events-none"><KonvaStage width={120} height={80}><Layer><Group x={(120-(maxX-minX)*scale)/2-minX*scale} y={(80-(maxY-minY)*scale)/2-minY*scale} scaleX={scale} scaleY={scale}><SceneDrawing scene={scene} tokens={tokens} mini /></Group></Layer></KonvaStage></div>;
}

export function PresetGrid({ onLoad }: { onLoad: (scene: Scene, index: number) => void }) {
  const [open, setOpen] = useState(false);
  return <Popover open={open} onOpenChange={setOpen}>
    <Tooltip><TooltipTrigger asChild><PopoverTrigger asChild><Button variant="ghost" size="icon" aria-label="Presets"><SquaresFour size={20} weight="regular" /></Button></PopoverTrigger></TooltipTrigger><TooltipContent>Presets</TooltipContent></Tooltip>
    <PopoverContent align="end" className="w-[528px] rounded-[8px] border-hairline bg-panel p-3 shadow-lg">
      <div className="grid grid-cols-4 gap-2">{presets.map((scene, index) => <Button key={index} variant="outline" className="h-[80px] w-[120px] overflow-hidden p-0" aria-label={`Preset ${index + 1}`} onClick={() => { onLoad(scene, index + 1); setOpen(false); }}><SceneSketch scene={scene} /></Button>)}</div>
    </PopoverContent>
  </Popover>;
}
