import { useCallback, useEffect, useLayoutEffect, useRef, useState } from "react";
import { ArrowCounterClockwise, ArrowRight, PencilSimple, Square, TextT, Trash, X } from "@phosphor-icons/react";
import { Skeleton } from "../components/ui/skeleton";
import { MAX_TEXT, sendDrawing, stopDescription, useDescribe } from "./describe";
import { LABEL_FONT, paint, thin, toDrawing, useSketchPad, type Label, type Point } from "./sketchPage";

const ghost = "inline-flex h-9 w-9 shrink-0 items-center justify-center rounded-[6px] text-muted transition-colors hover:bg-ink/5 hover:text-ink disabled:cursor-not-allowed disabled:opacity-40";
const toolButton = "inline-flex h-9 items-center gap-1.5 rounded-[6px] px-2.5 font-sans text-[14px] transition-colors focus-visible:outline focus-visible:outline-2 focus-visible:outline-accent";
/** The pad's one line: how a drawing is read. */
const HOW_TO_DRAW = "A line is a surface, a box a block, a small circle a pulley, an arrow from a block a push, a zigzag a spring. Text writes values: 2 kg, 30°, μ = 0.2.";
const FONT = `${LABEL_FONT}px "Geist Variable", system-ui, sans-serif`;

/**
 * Build's sketch pad: the student draws the situation freehand, as on paper (a line for a table or an incline, a box
 * for each block, a small circle for a pulley, an arrow from a block for a push, a zigzag for a spring) and writes the
 * values next to them with the text tool. The AI reads the drawing and the board it gives replaces the board (Undo
 * brings the old one back); the notes card says what it assumed. The drawing stays on the pad until it is cleared.
 */
export function SketchPad() {
  const { sketching, status, error, setSketching } = useDescribe();
  const { strokes, labels, order, caption, addStroke, addLabel, undo, clear, setCaption } = useSketchPad();
  const [tool, setTool] = useState<"pen" | "text">("pen");
  const [draft, setDraft] = useState<Label | null>(null);
  const [size, setSize] = useState({ width: 0, height: 0 });
  const page = useRef<HTMLDivElement>(null), canvas = useRef<HTMLCanvasElement>(null), panel = useRef<HTMLDivElement>(null);
  const live = useRef<Point[] | null>(null), frame = useRef(0);
  const sending = status === "sending", empty = !strokes.length && !labels.length;

  const redraw = useCallback(() => {
    const node = canvas.current, context = node?.getContext("2d");
    if (!node || !context) return;
    const ratio = window.devicePixelRatio || 1;
    context.clearRect(0, 0, node.width, node.height);
    const ink = getComputedStyle(node).getPropertyValue("--ink").trim() || "#1C1F1D";
    paint(context, live.current ? [...strokes, live.current] : strokes, labels, ink, ratio);
  }, [strokes, labels]);

  // The canvas follows the page's size, in device pixels so the pen stays sharp.
  useLayoutEffect(() => {
    const node = page.current;
    if (!sketching || !node) return;
    const observer = new ResizeObserver(([entry]) => setSize({ width: Math.round(entry.contentRect.width), height: Math.round(entry.contentRect.height) }));
    observer.observe(node);
    return () => observer.disconnect();
  }, [sketching]);
  useLayoutEffect(() => {
    const node = canvas.current, ratio = window.devicePixelRatio || 1;
    if (!node || !size.width) return;
    node.width = Math.round(size.width * ratio);
    node.height = Math.round(size.height * ratio);
    redraw();
  }, [size, redraw]);
  // The theme changes the ink.
  useEffect(() => {
    const observer = new MutationObserver(() => redraw());
    observer.observe(document.documentElement, { attributes: true, attributeFilter: ["class", "data-theme"] });
    return () => observer.disconnect();
  }, [redraw]);
  useEffect(() => { if (sketching) panel.current?.focus({ preventScroll: true }); }, [sketching]);

  if (!sketching) return null;

  const at = (event: React.PointerEvent): Point => {
    const box = canvas.current!.getBoundingClientRect();
    return [event.clientX - box.left, event.clientY - box.top];
  };
  const onPointerDown = (event: React.PointerEvent<HTMLCanvasElement>) => {
    if (event.button !== 0 || sending) return;
    event.preventDefault();
    if (tool === "text") { commitDraft(); const [x, y] = at(event); setDraft({ x, y, text: "" }); return; }
    event.currentTarget.setPointerCapture(event.pointerId);
    live.current = [at(event)];
    redraw();
  };
  const onPointerMove = (event: React.PointerEvent<HTMLCanvasElement>) => {
    if (!live.current) return;
    const box = canvas.current!.getBoundingClientRect();
    for (const sample of event.nativeEvent.getCoalescedEvents?.() ?? [event.nativeEvent]) live.current.push([sample.clientX - box.left, sample.clientY - box.top]);
    cancelAnimationFrame(frame.current);
    frame.current = requestAnimationFrame(redraw);
  };
  const onPointerUp = () => {
    if (!live.current) return;
    const stroke = thin(live.current);
    live.current = null;
    if (stroke.length >= 2) addStroke(stroke); else redraw();
  };
  const commitDraft = () => { if (draft) addLabel(draft); setDraft(null); };
  const measure = (text: string) => {
    const context = canvas.current?.getContext("2d");
    if (!context) return text.length * LABEL_FONT * 0.6;
    context.font = FONT;
    return context.measureText(text).width;
  };
  const send = () => {
    if (empty || sending) return;
    commitDraft();
    const { strokes: all, labels: written } = useSketchPad.getState();
    void sendDrawing(toDrawing(all, written, measure), caption);
  };
  const close = () => { stopDescription(); setDraft(null); setSketching(false); };
  const onKeyDown = (event: React.KeyboardEvent) => {
    if (event.target instanceof HTMLInputElement && event.target.dataset.label !== undefined) return;
    if ((event.metaKey || event.ctrlKey) && event.key.toLowerCase() === "z") { event.preventDefault(); event.stopPropagation(); if (!sending) undo(); }
    else if (event.key === "Escape") { event.preventDefault(); event.stopPropagation(); if (sending) stopDescription(); else close(); }
    else if (event.key === "Enter" && !event.shiftKey && event.target instanceof HTMLInputElement) { event.preventDefault(); send(); }
  };

  return <div ref={panel} role="dialog" aria-label="Sketch" aria-modal="false" tabIndex={-1} onKeyDown={onKeyDown}
    className="animate-ui-state pointer-events-auto absolute inset-3 z-40 flex flex-col gap-2 rounded-[8px] border border-hairline bg-panel p-2 shadow-[0_12px_32px_color-mix(in_srgb,var(--ink)_12%,transparent)] outline-none" data-state="open">
    <div className="flex items-center gap-1">
      <div role="radiogroup" aria-label="Tool" className="flex items-center gap-1 rounded-[8px] border border-hairline p-0.5">
        {([["pen", "Pen", PencilSimple], ["text", "Text", TextT]] as const).map(([value, name, Glyph]) =>
          <button key={value} type="button" role="radio" aria-checked={tool === value} onClick={() => { commitDraft(); setTool(value); }}
            className={`${toolButton} ${tool === value ? "bg-accent text-on-accent" : "text-ink hover:bg-ink/5"}`}><Glyph size={16} aria-hidden="true" />{name}</button>)}
      </div>
      <div className="ml-auto flex items-center gap-1">
        <button type="button" aria-label="Undo the last stroke" title="Undo the last stroke (Ctrl+Z)" disabled={!order.length || sending} onClick={undo} className={ghost}><ArrowCounterClockwise size={16} /></button>
        <button type="button" aria-label="Clear the drawing" title="Clear the drawing" disabled={empty || sending} onClick={() => { clear(); setDraft(null); }} className={ghost}><Trash size={16} /></button>
        <button type="button" aria-label="Close" title="Close (the drawing stays)" onClick={close} className={ghost}><X size={16} /></button>
      </div>
    </div>
    <div ref={page} className="relative min-h-0 flex-1 overflow-hidden rounded-[6px] border border-hairline bg-paper">
      <canvas ref={canvas} aria-label="Drawing area" role="img" onPointerDown={onPointerDown} onPointerMove={onPointerMove} onPointerUp={onPointerUp} onPointerCancel={onPointerUp}
        className={`absolute inset-0 h-full w-full touch-none ${tool === "text" ? "cursor-text" : "cursor-crosshair"} ${sending ? "opacity-70" : ""}`} />
      {draft && <input data-label="" autoFocus aria-label="Label" value={draft.text} placeholder="2 kg" maxLength={40}
        onChange={(event) => setDraft({ ...draft, text: event.target.value })}
        onKeyDown={(event) => {
          if (event.key === "Enter") { event.preventDefault(); event.stopPropagation(); commitDraft(); }
          else if (event.key === "Escape") { event.preventDefault(); event.stopPropagation(); setDraft(null); }
        }}
        onBlur={commitDraft}
        style={{ left: draft.x - 4, top: draft.y - LABEL_FONT / 2 - 5, font: FONT }}
        className="absolute w-32 rounded-[4px] border border-accent bg-panel px-1 py-0.5 text-ink outline-none" />}
    </div>
    <div className="flex items-center gap-2">
      <input aria-label="Anything to add" placeholder="Anything to add, such as “the incline is rough, μ = 0.3” (optional)" value={caption} maxLength={MAX_TEXT} readOnly={sending}
        onChange={(event) => setCaption(event.target.value)}
        className="h-11 min-w-0 flex-1 rounded-[6px] border border-hairline bg-paper px-3 font-sans text-[14px] text-ink placeholder:text-muted focus-visible:border-accent focus-visible:outline-none read-only:opacity-70" />
      {sending
        ? <button type="button" aria-label="Stop" title="Stop" onClick={stopDescription} className="flex h-11 w-11 items-center justify-center rounded-[8px] bg-accent text-on-accent shadow-sm active:-translate-y-px"><Square size={16} weight="fill" /></button>
        : <button type="button" aria-label="Make the board" title="Make the board from the drawing" disabled={empty} onClick={send} className="flex h-11 w-11 items-center justify-center rounded-[8px] bg-accent text-on-accent shadow-sm transition-opacity active:-translate-y-px disabled:cursor-not-allowed disabled:opacity-40"><ArrowRight size={20} /></button>}
    </div>
    <div role="status" aria-live="polite" className={`flex min-h-[24px] items-center px-1 font-sans text-[14px] ${error ? "text-signal" : "text-muted"}`}>
      {sending ? <><span className="sr-only">Reading the drawing…</span><Skeleton aria-hidden="true" className="h-2 w-48 rounded-[4px]" /></> : error || HOW_TO_DRAW}
    </div>
  </div>;
}
