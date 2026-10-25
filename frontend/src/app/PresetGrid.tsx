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

function SceneSketch({ scene }: { scene: Scene }) {
  const tokens = useThemeTokens();
  return <KonvaStage width={120} height={80} aria-hidden="true"><Layer><Group x={5} y={5} scaleX={.1} scaleY={.1}><SceneDrawing scene={scene} tokens={tokens} mini /></Group></Layer></KonvaStage>;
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
