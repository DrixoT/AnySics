import { useRef, useState } from "react";
import { create } from "zustand";
import { Popover, PopoverContent, PopoverTrigger } from "../components/ui/popover";
import { Tooltip, TooltipContent, TooltipTrigger } from "../components/ui/tooltip";
import { Button } from "../components/ui/button";
import { ToggleGroup, ToggleGroupItem } from "../components/ui/toggle-group";
import { MediumGlyph } from "../glyphs/tools";
import { useSceneStore } from "../scene/store";
import { FLUIDS, MEDIA, MEDIUM_NAMES, mediumOf } from "../scene/fluids";
import type { Medium } from "../scene/types";

/** Whether the rail's fluid picker is open: the canvas's fluid line opens it too. */
export const useMediumPicker = create<{ open: boolean }>(() => ({ open: false }));

/** What each fluid does, on hover and focus. */
const TIPS: Record<Medium, string> = {
  vacuum: "Nothing around the bodies: every body falls the same way, whatever its mass",
  air: "Air: a light drag that grows with the speed, so a light, wide body falls a little slower",
  water: "Water: buoys every body up by the weight of the water it takes the room of, and drags on it as it moves",
  oil: "Olive oil: a little lighter than water and 80 times as thick, so its drag holds bodies back more",
  honey: "Honey: heavier than water and ten thousand times as thick, so bodies creep through it",
};
const HOW = "Fill the scene with air, water, oil or honey: it buoys the bodies up and drags on them as they move. Select a body to set its volume";

/** A fluid's density as the picker shows it: 0 for a vacuum, 1.2 for air, whole kilograms per cubic metre for a liquid. */
export const densityText = (medium: Medium) => { const { density } = FLUIDS[medium]; return density > 0 && density < 10 ? density.toFixed(1) : density.toFixed(0); };

/**
 * The rail's last group: the fluid the whole scene is in, its glyph over its name. It opens a list of the five
 * (vacuum, air, water, oil, honey), each with its swatch and density; a choice is one undo step.
 */
export function MediumPicker({ disabled }: { disabled: boolean }) {
  const open = useMediumPicker((state) => state.open) && !disabled;
  const medium = useSceneStore((state) => mediumOf(state.scene));
  // The trigger's tip stays shut while the list is open, so it never covers the list. A fluid's own tip waits until the
  // pointer moves over the list or a key moves through it, so the fluid the list opens on does not pop one up by itself.
  // Nor does it pop up as the list closes and hands the focus back to the button: the student has just used it.
  const [tip, setTip] = useState(false), [fluidTip, setFluidTip] = useState<Medium | null>(null), armed = useRef(false), closedAt = useRef(-Infinity);
  const close = () => { closedAt.current = performance.now(); useMediumPicker.setState({ open: false }); };
  const choose = (next: Medium) => { useSceneStore.getState().setMedium(next); close(); };
  return <Popover open={open} onOpenChange={(next) => { if (next) { useMediumPicker.setState({ open: true }); setTip(false); } else close(); armed.current = false; setFluidTip(null); }}>
    <Tooltip open={tip && !open} onOpenChange={(next) => setTip(next && performance.now() - closedAt.current > 600)}><TooltipTrigger asChild><PopoverTrigger asChild>
      <Button variant="ghost" size="icon" disabled={disabled} aria-label={`Medium: ${MEDIUM_NAMES[medium]}`} className={`tool-button w-14 shrink-0 flex-col text-muted hover:text-ink ${open ? "outline outline-1 outline-accent text-accent" : ""}`}>
        <MediumGlyph className="tool-glyph" /><span aria-hidden="true" className="tool-label">{MEDIUM_NAMES[medium]}</span>
      </Button>
    </PopoverTrigger></TooltipTrigger><TooltipContent side="right" sideOffset={8} className="max-w-[220px]">{HOW}</TooltipContent></Tooltip>
    <PopoverContent side="right" align="end" sideOffset={8} className="w-[224px] p-1.5" onPointerMoveCapture={() => { armed.current = true; }} onKeyDownCapture={() => { armed.current = true; }}>
      <ToggleGroup type="single" orientation="vertical" value={medium} aria-label="Medium" className="w-full flex-col items-stretch gap-0.5"
        onValueChange={(next: string) => { if (next) choose(next as Medium); else close(); }}>
        {MEDIA.map((item) => <Tooltip key={item} open={fluidTip === item} onOpenChange={(show) => setFluidTip((current) => show && armed.current ? item : current === item ? null : current)}><TooltipTrigger asChild><span className="flex">
          <ToggleGroupItem value={item} aria-label={MEDIUM_NAMES[item]} className="h-11 w-full justify-start gap-3 px-3">
            <span aria-hidden="true" className="fluid-swatch" data-medium={item} />
            <span className="font-sans text-[14px]">{MEDIUM_NAMES[item]}</span>
            <span className="ml-auto font-mono text-[12px] tabular-nums">ρ {densityText(item)} <span className="opacity-70">kg/m³</span></span>
          </ToggleGroupItem>
        </span></TooltipTrigger><TooltipContent side="right" sideOffset={8} className="max-w-[240px]">{TIPS[item]}</TooltipContent></Tooltip>)}
      </ToggleGroup>
    </PopoverContent>
  </Popover>;
}
