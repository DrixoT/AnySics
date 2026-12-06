import { Tooltip, TooltipContent, TooltipTrigger } from "../components/ui/tooltip";
import { Button } from "../components/ui/button";
import { AppliedGlyph, BlockGlyph, PulleyGlyph, RopeGlyph, SpringGlyph, SurfaceGlyph } from "../glyphs/tools";
import { useSceneStore } from "../scene/store";
import { useRef } from "react";
import { beginGesture, useHistory } from "../scene/history";

/** Each tool's name, shown under its glyph, and how to use it, shown on hover and focus. */
export const tools = [
  { value: "block", label: "Block", how: "Drag onto a surface, or into the air to hang it from a rope. Select it to make it a ball, a cylinder or a ring", Glyph: BlockGlyph },
  { value: "surface", label: "Surface", how: "Drag onto the canvas, then drag its end to tilt it, or straight up to make a wall", Glyph: SurfaceGlyph },
  { value: "pulley", label: "Pulley", how: "Drag to the end of a surface. Select it to give it a mass", Glyph: PulleyGlyph },
  { value: "rope", label: "Rope", how: "Click a block, the pulley, then the other block. Click a block twice to tie it to a post", Glyph: RopeGlyph },
  { value: "spring", label: "Spring", how: "Click a block that rests on a surface", Glyph: SpringGlyph },
  { value: "applied", label: "Push", how: "Click a block to push or pull it", Glyph: AppliedGlyph },
] as const;

export function GlyphRail() {
  const press = useRef<{ x: number; y: number; dragged: boolean } | null>(null);
  const suppressClick = useRef(false);
  const tool = useSceneStore((state) => state.tool);
  const mode = useSceneStore((state) => state.mode);
  const setTool = useSceneStore((state) => state.setTool);
  const disabled = mode !== "build";
  return <aside className="flex w-[72px] shrink-0 flex-col items-center gap-1.5 overflow-hidden border-r border-hairline bg-panel pt-3" aria-label="Tools">
    {tools.map(({ value, label, how, Glyph }) => <Tooltip key={value}><TooltipTrigger asChild><Button variant="ghost" size="icon" disabled={disabled} aria-label={label} aria-pressed={tool === value} className={`h-[60px] w-14 flex-col gap-1 touch-none text-muted hover:text-ink ${tool === value ? "outline outline-1 outline-accent text-accent" : ""}`} onPointerDown={(event) => {
      if (event.button !== 0) return;
      suppressClick.current = false; press.current = { x: event.clientX, y: event.clientY, dragged: false };
      event.currentTarget.setPointerCapture(event.pointerId);
    }} onPointerMove={(event) => {
      const start = press.current;
      if (!start || start.dragged && !useHistory.getState().gesture || value === "rope" || value === "spring" || value === "applied" || Math.hypot(event.clientX - start.x, event.clientY - start.y) < 4) return;
      if (!start.dragged) { start.dragged = true; beginGesture(); setTool(value); }
      useSceneStore.getState().setRailDrag({ tool: value, x: event.clientX, y: event.clientY, pointerId: event.pointerId });
    }} onPointerUp={() => { suppressClick.current = press.current?.dragged ?? false; press.current = null; }} onPointerCancel={() => { suppressClick.current = true; press.current = null; }} onClick={() => { if (!suppressClick.current) setTool(tool === value ? null : value); suppressClick.current = false; }}><Glyph className="h-7 w-7" /><span aria-hidden="true" className="tool-label">{label}</span></Button></TooltipTrigger><TooltipContent side="right" sideOffset={8} className="max-w-[220px]">{how}</TooltipContent></Tooltip>)}
  </aside>;
}
