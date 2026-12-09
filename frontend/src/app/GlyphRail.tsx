import { Tooltip, TooltipContent, TooltipTrigger } from "../components/ui/tooltip";
import { Button } from "../components/ui/button";
import { AppliedGlyph, BlockGlyph, BricksGlyph, CarGlyph, DominoesGlyph, PendulumGlyph, PulleyGlyph, RopeGlyph, SeesawGlyph, SpringGlyph, SurfaceGlyph } from "../glyphs/tools";
import { useSceneStore } from "../scene/store";
import { Fragment, useRef, useState } from "react";
import { beginGesture, useHistory } from "../scene/history";
import { MediumPicker } from "./MediumPicker";

/** Each tool's name, shown under its glyph, and how to use it, shown on hover and focus. */
export const tools = [
  { value: "block", label: "Block", how: "Drag onto a surface, or into the air to hang it from a rope or let it fall. Select it to make it a ball, a cylinder or a ring, or to give it a starting speed", Glyph: BlockGlyph },
  { value: "surface", label: "Surface", how: "Drag onto the canvas, then drag its end to tilt it, or straight up to make a wall. Brought end to end with another surface, it joins it", Glyph: SurfaceGlyph },
  { value: "pulley", label: "Pulley", how: "Drag to the end of a surface. Select it to give it a mass", Glyph: PulleyGlyph },
  { value: "rope", label: "Rope", how: "Click a block, the pulley, then the other block. Click a block twice to tie it to a post", Glyph: RopeGlyph },
  { value: "spring", label: "Spring", how: "Click a block that rests on a surface", Glyph: SpringGlyph },
  { value: "applied", label: "Push", how: "Click a block to push or pull it", Glyph: AppliedGlyph },
  // The setups the physics engine plays out in Analyze.
  { value: "car", label: "Car", how: "Drag onto a surface: a car already driving at 5 m/s, its wheels turning freely. Select it to set its mass and its speed", Glyph: CarGlyph },
  { value: "pendulum", label: "Pendulum", how: "Drag onto the canvas: a ball on a rope from a stand, pulled out 30°. Drag the ball, or select the rope to set its angle and length", Glyph: PendulumGlyph },
  { value: "seesaw", label: "Seesaw", how: "Drag onto the canvas, then put blocks or balls on its plank. Drag its end to tilt it, drag its pivot along it, or select it to set its starting tilt and the plank's mass", Glyph: SeesawGlyph },
  { value: "dominoes", label: "Dominoes", how: "Drag onto a surface: a row a moving body can knock over. Select it to set how many", Glyph: DominoesGlyph },
  { value: "bricks", label: "Bricks", how: "Drag onto a surface: a wall a moving body can knock down. Select it to set how long and how high", Glyph: BricksGlyph },
] as const;
/** The first tool of the second group, which a hairline sets apart from the first six. */
const SECOND_GROUP = "car";
/** Tools that pick an element instead of being placed, so they are never dragged onto the canvas. */
const PICK_TOOLS = new Set(["rope", "spring", "applied"]);

export function GlyphRail() {
  const press = useRef<{ x: number; y: number; dragged: boolean } | null>(null);
  const suppressClick = useRef(false);
  // The tool whose tip shows. A tool held down or dragged onto the canvas keeps its tip shut, so it does not pop up mid-drag.
  const [tip, setTip] = useState<string | null>(null);
  const tool = useSceneStore((state) => state.tool);
  const mode = useSceneStore((state) => state.mode);
  const setTool = useSceneStore((state) => state.setTool);
  const disabled = mode !== "build";
  return <aside className="tool-rail flex w-[72px] shrink-0 flex-col items-center overflow-y-auto overflow-x-hidden border-r border-hairline bg-panel" aria-label="Tools">
    {tools.map(({ value, label, how, Glyph }) => <Fragment key={value}>
      {value === SECOND_GROUP && <div aria-hidden="true" className="tool-divider" />}
      <Tooltip open={tip === value} onOpenChange={(open) => { const show = open && !press.current; setTip((current) => show ? value : current === value ? null : current); }}><TooltipTrigger asChild><Button variant="ghost" size="icon" disabled={disabled} aria-label={label} aria-pressed={tool === value} className={`tool-button w-14 shrink-0 flex-col touch-none text-muted hover:text-ink ${tool === value ? "outline outline-1 outline-accent text-accent" : ""}`} onPointerDown={(event) => {
        if (event.button !== 0) return;
        suppressClick.current = false; press.current = { x: event.clientX, y: event.clientY, dragged: false };
        event.currentTarget.setPointerCapture(event.pointerId);
      }} onPointerMove={(event) => {
        const start = press.current;
        if (!start || start.dragged && !useHistory.getState().gesture || PICK_TOOLS.has(value) || Math.hypot(event.clientX - start.x, event.clientY - start.y) < 4) return;
        if (!start.dragged) { start.dragged = true; beginGesture(); setTool(value); }
        useSceneStore.getState().setRailDrag({ tool: value, x: event.clientX, y: event.clientY, pointerId: event.pointerId });
      }} onPointerUp={() => { suppressClick.current = press.current?.dragged ?? false; press.current = null; }} onPointerCancel={() => { suppressClick.current = true; press.current = null; }} onClick={() => { if (!suppressClick.current) setTool(tool === value ? null : value); suppressClick.current = false; }}><Glyph className="tool-glyph" /><span aria-hidden="true" className="tool-label">{label}</span></Button></TooltipTrigger><TooltipContent side="right" sideOffset={8} className="max-w-[220px]">{how}</TooltipContent></Tooltip>
    </Fragment>)}
    {/* The third group: what fills the whole scene. */}
    <div aria-hidden="true" className="tool-divider" />
    <MediumPicker disabled={disabled} />
  </aside>;
}
