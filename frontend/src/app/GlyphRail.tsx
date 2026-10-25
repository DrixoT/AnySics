import { Tooltip, TooltipContent, TooltipTrigger } from "../components/ui/tooltip";
import { Button } from "../components/ui/button";
import { AppliedGlyph, BlockGlyph, PulleyGlyph, RopeGlyph, SurfaceGlyph } from "../glyphs/tools";
import { useSceneStore, type Tool } from "../scene/store";

const tools = [
  { value: "block", label: "Block", Glyph: BlockGlyph },
  { value: "surface", label: "Surface", Glyph: SurfaceGlyph },
  { value: "pulley", label: "Pulley", Glyph: PulleyGlyph },
  { value: "rope", label: "Rope", Glyph: RopeGlyph },
  { value: "applied", label: "Push", Glyph: AppliedGlyph },
] as const;

export function GlyphRail() {
  const tool = useSceneStore((state) => state.tool);
  const mode = useSceneStore((state) => state.mode);
  const setTool = useSceneStore((state) => state.setTool);
  const disabled = mode !== "build";
  return <aside className="flex w-[72px] shrink-0 flex-col items-center gap-2 overflow-hidden border-r border-hairline bg-panel pt-3" aria-label="Tools">
    {tools.map(({ value, label, Glyph }) => <Tooltip key={value}><TooltipTrigger asChild><Button variant="ghost" size="icon" draggable={!disabled} onDragStart={(event) => { event.dataTransfer.setData("application/anysics-tool", value); setTool(value as Tool); }} onDragEnd={() => setTool(null)} disabled={disabled} aria-label={label} aria-pressed={tool === value} className={`h-14 w-14 text-muted hover:text-ink ${tool === value ? "outline outline-1 outline-accent text-accent" : ""}`} onClick={() => setTool(tool === value ? null : value as Tool)}><Glyph className="h-7 w-7" /></Button></TooltipTrigger><TooltipContent>{label}</TooltipContent></Tooltip>)}
  </aside>;
}
