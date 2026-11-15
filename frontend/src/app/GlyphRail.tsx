import { Tooltip, TooltipContent, TooltipTrigger } from "../components/ui/tooltip";
import { Button } from "../components/ui/button";
import { AppliedGlyph, BlockGlyph, PulleyGlyph, RopeGlyph, SpringGlyph, SurfaceGlyph } from "../glyphs/tools";
import { useSceneStore } from "../scene/store";
import { useRef } from "react";
import { beginGesture, useHistory } from "../scene/history";

const tools = [
  { value: "block", label: "Block", Glyph: BlockGlyph },
  { value: "surface", label: "Surface", Glyph: SurfaceGlyph },
  { value: "pulley", label: "Pulley", Glyph: PulleyGlyph },
  { value: "rope", label: "Rope", Glyph: RopeGlyph },
  { value: "spring", label: "Spring", Glyph: SpringGlyph },
  { value: "applied", label: "Push", Glyph: AppliedGlyph },
] as const;

export function GlyphRail() {
  const press = useRef<{ x: number; y: number; dragged: boolean } | null>(null);
  const suppressClick = useRef(false);
  const tool = useSceneStore((state) => state.tool);
  const mode = useSceneStore((state) => state.mode);
  const setTool = useSceneStore((state) => state.setTool);
  const disabled = mode !== "build";
  return <aside className="flex w-[72px] shrink-0 flex-col items-center gap-2 overflow-hidden border-r border-hairline bg-panel pt-3" aria-label="Tools">
    {tools.map(({ value, label, Glyph }) => <Tooltip key={value}><TooltipTrigger asChild><Button variant="ghost" size="icon" disabled={disabled} aria-label={label} aria-pressed={tool === value} className={`h-14 w-14 touch-none text-muted hover:text-ink ${tool === value ? "outline outline-1 outline-accent text-accent" : ""}`} onPointerDown={(event) => {
      if (event.button !== 0) return;
      suppressClick.current = false; press.current = { x: event.clientX, y: event.clientY, dragged: false };
      event.currentTarget.setPointerCapture(event.pointerId);
    }} onPointerMove={(event) => {
      const start = press.current;
      if (!start || start.dragged && !useHistory.getState().gesture || value === "rope" || value === "spring" || value === "applied" || Math.hypot(event.clientX - start.x, event.clientY - start.y) < 4) return;
      if (!start.dragged) { start.dragged = true; beginGesture(); setTool(value); }
      useSceneStore.getState().setRailDrag({ tool: value, x: event.clientX, y: event.clientY, pointerId: event.pointerId });
    }} onPointerUp={() => { suppressClick.current = press.current?.dragged ?? false; press.current = null; }} onPointerCancel={() => { suppressClick.current = true; press.current = null; }} onClick={() => { if (!suppressClick.current) setTool(tool === value ? null : value); suppressClick.current = false; }}><Glyph className="h-7 w-7" /></Button></TooltipTrigger><TooltipContent side="right" sideOffset={8}>{label}</TooltipContent></Tooltip>)}
  </aside>;
}
