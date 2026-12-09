import { useCallback, useEffect, useId, useLayoutEffect, useRef, useState } from "react";
import { ArrowCounterClockwise, ArrowRight, CaretDown, PencilSimple, Square, TextT, Trash, X } from "@phosphor-icons/react";
import { Popover, PopoverAnchor, PopoverContent, PopoverTrigger } from "../components/ui/popover";
import { Skeleton } from "../components/ui/skeleton";
import { useCameraView, type StageTransform } from "../canvas/camera";
import { useSceneStore } from "../scene/store";
import { MAX_TEXT, sendDrawing, stopDescription, useDescribe } from "./describe";
import { FONT_FAMILY, LABEL_FONT, paint, thin, toDrawing, useFingerDraws, useSketchPad, type Label, type Point } from "./sketchPage";

const ghost = "inline-flex h-9 w-9 shrink-0 items-center justify-center rounded-[6px] text-muted transition-colors hover:bg-ink/5 hover:text-ink disabled:cursor-not-allowed disabled:opacity-40 focus-visible:outline focus-visible:outline-2 focus-visible:outline-accent";
const toolButton = "inline-flex h-9 items-center gap-1.5 rounded-[6px] px-2.5 font-sans text-[14px] transition-colors focus-visible:outline focus-visible:outline-2 focus-visible:outline-accent";
/** Sketch's one line: how a drawing is read. */
const HOW_TO_DRAW = "Draw on the board: a line is a surface (an upright one a wall), a box a block, a circle on a line a ball (a dot in it makes a cylinder, a circle in it a ring), any other circle a pulley, an arrow from a block a push, a line from a block to its surface's end (or the ceiling) a rope tied there, a zigzag a spring. Text writes values: 2 kg (in a pulley, its own mass), 30°, μ = 0.2.";
/** How long a drawing's ink stays over the board built from it, fading out (ms). */
const INK_FADE = 900;

/**
 * Sketch turns Build's board into the page: the scene steps back, and the student draws the situation freehand right
 * on the canvas, as on paper (a line for a table or an incline, a box for each block, a circle for a pulley, an arrow
 * from a block for a push, a zigzag for a spring), and writes values next to them with the text tool. The ink lives in
 * world units, so it stays put on the board. The AI reads the drawing and says where each element was drawn; the board
 * it gives replaces the board right under the ink (Undo brings the old one back), the ink fades out over it, and the
 * notes card says what it assumed. The drawing is kept for the next time Sketch opens, until it is cleared.
 */
export function SketchLayer({ transform, size }: { transform: StageTransform; size: { width: number; height: number } }) {
  const { sketching, status, error, inkFading, setSketching } = useDescribe();
  const { strokes, labels, order, caption, addStroke, addLabel, undo, clear, setCaption } = useSketchPad();
  const sceneEpoch = useSceneStore((state) => state.sceneEpoch);
  const [tool, setTool] = useState<"pen" | "text">("pen");
  const [penMenu, setPenMenu] = useState(false);
  const fingerLabelId = useId(), fingerHintId = useId();
  /** A label being typed: where it starts on the board, in world units. */
  const [draft, setDraft] = useState<{ x: number; y: number; text: string } | null>(null);
  /** Visible stage height when an on-screen keyboard shrinks the visual viewport during label entry. */
  const [viewH, setViewH] = useState<number | null>(null);
  const canvas = useRef<HTMLCanvasElement>(null), panel = useRef<HTMLDivElement>(null), root = useRef<HTMLDivElement>(null);
  const live = useRef<{ id: number; type: string; points: Point[] } | null>(null), pen = useRef<number | null>(null), frame = useRef(0), touches = useRef(new Set<number>());
  const lastEpoch = useRef(sceneEpoch);
  const finger = useFingerDraws();
  const sending = status === "sending", empty = !strokes.length && !labels.length, shown = sketching || inkFading;

  const redraw = useCallback(() => {
    const node = canvas.current, context = node?.getContext("2d");
    if (!node || !context) return;
    const ratio = window.devicePixelRatio || 1;
    context.setTransform(1, 0, 0, 1, 0, 0);
    context.clearRect(0, 0, node.width, node.height);
    const ink = getComputedStyle(node).getPropertyValue("--ink").trim() || "#1C1F1D";
    paint(context, live.current ? [...strokes, live.current.points] : strokes, labels, ink,
      { scale: transform.scale * ratio, x0: transform.offsetX * ratio, y0: transform.offsetY * ratio }, 3 * ratio);
  }, [strokes, labels, transform]);

  // The canvas covers the stage, in device pixels so the pen stays sharp, and follows the camera.
  useLayoutEffect(() => {
    const node = canvas.current, ratio = window.devicePixelRatio || 1;
    if (!node || !size.width) return;
    const width = Math.round(size.width * ratio), height = Math.round(size.height * ratio);
    if (node.width !== width || node.height !== height) { node.width = width; node.height = height; }
    redraw();
  }, [size, redraw, shown]);
  // The theme changes the ink.
  useEffect(() => {
    const observer = new MutationObserver(() => redraw());
    observer.observe(document.documentElement, { attributes: true, attributeFilter: ["class", "data-theme"] });
    return () => observer.disconnect();
  }, [redraw]);
  // A drawing that turned into the board fades out over it, then goes, and the view is free to fit the new board.
  useEffect(() => {
    if (!inkFading) return;
    const timer = window.setTimeout(() => useDescribe.setState({ inkFading: false }), INK_FADE);
    return () => { window.clearTimeout(timer); useSceneStore.getState().releaseFrame(); };
  }, [inkFading]);
  useEffect(() => {
    if (sketching) panel.current?.focus({ preventScroll: true });
    else { live.current = null; pen.current = null; touches.current.clear(); cancelAnimationFrame(frame.current); setDraft(null); setPenMenu(false); }
  }, [sketching]);
  // Loading another scene (such as a preset) closes Sketch and drops its old ink; Make the board keeps its frame and fades.
  useEffect(() => {
    if (sceneEpoch === lastEpoch.current) return;
    lastEpoch.current = sceneEpoch;
    if (useSceneStore.getState().keptEpoch === sceneEpoch) return;
    const { sketching: open, inkFading: fading } = useDescribe.getState();
    if (open) { stopDescription(); setDraft(null); setSketching(false); }
    else if (fading) useDescribe.setState({ inkFading: false });
    clear();
  }, [sceneEpoch, setSketching, clear]);
  // Keep a typed label's input inside the visible stage when an on-screen keyboard shrinks the viewport.
  const drafting = draft !== null;
  useEffect(() => {
    const viewport = window.visualViewport;
    if (!drafting || !viewport) { setViewH(null); return; }
    const sync = () => setViewH(Math.max(0, viewport.offsetTop + viewport.height - (root.current?.getBoundingClientRect().top ?? 0)));
    sync();
    viewport.addEventListener("resize", sync);
    viewport.addEventListener("scroll", sync);
    return () => { viewport.removeEventListener("resize", sync); viewport.removeEventListener("scroll", sync); };
  }, [drafting]);

  const commitDraft = useCallback(() => {
    if (draft) addLabel({ ...draft, size: LABEL_FONT / transform.scale });
    setDraft(null);
  }, [draft, addLabel, transform.scale]);
  const close = useCallback(() => { stopDescription(); setDraft(null); setPenMenu(false); setSketching(false); }, [setSketching]);
  const send = useCallback(() => {
    if (sending) return;
    if (draft?.text.trim()) addLabel({ ...draft, size: LABEL_FONT / transform.scale });
    setDraft(null);
    const { strokes: all, labels: written } = useSketchPad.getState();
    if (!all.length && !written.length) return;
    const context = document.createElement("canvas").getContext("2d");
    const measure = (label: Label) => {
      if (!context) return label.text.length * label.size * 0.6;
      context.font = `${label.size}px ${FONT_FAMILY}`;
      return context.measureText(label.text).width;
    };
    // The drawing is read at the fit's scale, however far the student has zoomed, so the reader's sizes keep their meaning.
    void sendDrawing(toDrawing(all, written, measure, transform.scale / useCameraView.getState().zoom), useSketchPad.getState().caption);
  }, [sending, draft, addLabel, transform.scale]);

  // Keys while sketching, wherever the focus is: Ctrl+Z takes back the last stroke or value (not the board's last
  // edit), Escape stops the AI or closes. Typing in a field keeps its own keys.
  useEffect(() => {
    if (!sketching) return;
    const onKey = (event: KeyboardEvent) => {
      const typing = event.target instanceof HTMLInputElement || event.target instanceof HTMLTextAreaElement;
      if ((event.metaKey || event.ctrlKey) && event.key.toLowerCase() === "z" && !typing) {
        event.preventDefault();
        if (!sending) undo();
      } else if (event.key === "Escape" && !penMenu && !(event.target instanceof HTMLInputElement && event.target.dataset.label !== undefined)) {
        event.preventDefault();
        if (sending) stopDescription(); else close();
      }
    };
    const onPenEnd = (event: PointerEvent) => { if (pen.current === event.pointerId) pen.current = null; };
    window.addEventListener("keydown", onKey);
    window.addEventListener("pointerup", onPenEnd);
    window.addEventListener("pointercancel", onPenEnd);
    return () => { window.removeEventListener("keydown", onKey); window.removeEventListener("pointerup", onPenEnd); window.removeEventListener("pointercancel", onPenEnd); };
  }, [sketching, sending, undo, close, penMenu]);

  if (!shown) return null;

  const at = (event: React.PointerEvent | PointerEvent): Point => {
    const box = canvas.current!.getBoundingClientRect(), point = transform.screenToWorld(event.clientX - box.left, event.clientY - box.top);
    return [point.x, point.y];
  };
  const onPointerDown = (event: React.PointerEvent<HTMLCanvasElement>) => {
    if (penMenu) { setPenMenu(false); return; }
    if (event.pointerType === "pen") pen.current = event.pointerId;
    if (event.pointerType === "touch") {
      // A finger draws only when Finger is on, and a second finger turns the stroke into a pinch: the board takes it.
      // A gesture's first finger starts the count afresh (a pan the board took ends where this layer doesn't hear it).
      // A touch never disturbs a pen or mouse stroke already under way.
      if (event.isPrimary) touches.current.clear();
      touches.current.add(event.pointerId);
      if (pen.current !== null || live.current && live.current.type !== "touch") return;
      if (!finger.on || touches.current.size > 1) {
        if (live.current?.type === "touch") { live.current = null; cancelAnimationFrame(frame.current); redraw(); }
        return;
      }
    }
    if (event.button !== 0 || sending || !sketching) return;
    event.preventDefault();
    if (tool === "text") { commitDraft(); const [x, y] = at(event); setDraft({ x, y, text: "" }); return; }
    event.currentTarget.setPointerCapture(event.pointerId);
    cancelAnimationFrame(frame.current);
    live.current = { id: event.pointerId, type: event.pointerType, points: [at(event)] };
    redraw();
  };
  const onPointerMove = (event: React.PointerEvent<HTMLCanvasElement>) => {
    if (live.current?.id !== event.pointerId) return;
    const samples = event.nativeEvent.getCoalescedEvents?.() ?? [];
    for (const sample of samples.length ? samples : [event.nativeEvent]) live.current.points.push(at(sample));
    cancelAnimationFrame(frame.current);
    frame.current = requestAnimationFrame(redraw);
  };
  const onPointerUp = (event: React.PointerEvent<HTMLCanvasElement>) => {
    touches.current.delete(event.pointerId);
    if (pen.current === event.pointerId) pen.current = null;
    if (live.current?.id !== event.pointerId) return;
    // A frame still waiting from the last move would paint the page as it was before this stroke.
    cancelAnimationFrame(frame.current);
    const stroke = thin(live.current.points, 2 / transform.scale);
    live.current = null;
    if (stroke.length >= 2) addStroke(stroke); else redraw();
  };
  const onPointerCancel = (event: React.PointerEvent<HTMLCanvasElement>) => {
    touches.current.delete(event.pointerId);
    if (pen.current === event.pointerId) pen.current = null;
    if (live.current?.id !== event.pointerId) return;
    cancelAnimationFrame(frame.current);
    live.current = null;
    redraw();
  };
  const draftAt = draft && transform.worldToScreen(draft.x, draft.y);
  const maxH = viewH === null ? size.height : Math.min(size.height, viewH);
  const draftLeft = draftAt && Math.max(8, Math.min(draftAt.x - 4, Math.max(8, size.width - 136)));
  const draftTop = draftAt && Math.max(8, Math.min(draftAt.y - LABEL_FONT / 2 - 5, Math.max(8, maxH - 40)));

  const touch = navigator.maxTouchPoints > 0;
  return <div ref={root} className={`absolute inset-0 z-40 ${sketching ? "" : "pointer-events-none"}`}>
    <canvas ref={canvas} aria-label="Drawing area" role="img" onPointerDown={onPointerDown} onPointerMove={onPointerMove} onPointerUp={onPointerUp} onPointerCancel={onPointerCancel}
      className={`absolute inset-0 h-full w-full touch-none ${sketching ? "pointer-events-auto" : "sketch-ink-out pointer-events-none"} ${tool === "text" ? "cursor-text" : "cursor-crosshair"}`} />
    {sketching && draft && draftAt && <input data-label="" autoFocus aria-label="Label" value={draft.text} placeholder="2 kg" maxLength={40}
      onChange={(event) => setDraft({ ...draft, text: event.target.value })}
      onKeyDown={(event) => {
        if (event.key === "Enter") { event.preventDefault(); event.stopPropagation(); commitDraft(); }
        else if (event.key === "Escape") { event.preventDefault(); event.stopPropagation(); setDraft(null); }
      }}
      onBlur={commitDraft}
      style={{ left: draftLeft!, top: draftTop!, font: `${LABEL_FONT}px ${FONT_FAMILY}` }}
      className="pointer-events-auto absolute w-32 rounded-[4px] border border-accent bg-panel px-1 py-0.5 text-ink outline-none" />}
    {sketching && <div ref={panel} role="dialog" aria-label="Sketch" aria-modal="false" tabIndex={-1}
      className="animate-ui-state pointer-events-auto absolute top-4 left-1/2 flex w-[min(760px,calc(100%-32px))] -translate-x-1/2 flex-col gap-1 rounded-[8px] border border-hairline bg-panel p-1.5 shadow-[0_12px_32px_color-mix(in_srgb,var(--ink)_12%,transparent)] outline-none" data-state="open">
      <div className="flex items-center gap-1">
        <div role="radiogroup" aria-label="Tool" className="flex items-center gap-1 rounded-[8px] border border-hairline p-0.5">
          <Popover open={touch && penMenu} onOpenChange={setPenMenu}>
            <PopoverAnchor asChild>
              <div className={`inline-flex h-9 items-center rounded-[6px] transition-colors ${tool === "pen" ? "bg-accent text-on-accent" : "text-ink"}`}>
                <button type="button" role="radio" aria-checked={tool === "pen"} onClick={() => { commitDraft(); setTool("pen"); }}
                  className={`${toolButton} ${touch ? "rounded-r-none pr-1.5" : ""} ${tool === "pen" ? "" : "hover:bg-ink/5"}`}><PencilSimple size={16} aria-hidden="true" />Pen</button>
                {touch && <>
                  <span aria-hidden="true" className={`h-4 w-px shrink-0 ${tool === "pen" ? "bg-on-accent/25" : "bg-hairline"}`} />
                  {/* Separate 44px-tall hit target inside the Pen segment for touch devices; the inner span keeps the 36px visual pill aligned with Text. */}
                  <PopoverTrigger asChild>
                    <button type="button" aria-label="Pen options"
                      className="group relative -my-1 inline-flex h-11 w-8 items-center justify-center rounded-r-[6px] focus-visible:outline-none">
                      <span className={`relative inline-flex h-9 w-full items-center justify-center rounded-r-[6px] transition-colors group-focus-visible:outline group-focus-visible:outline-2 group-focus-visible:outline-offset-0 group-focus-visible:outline-accent ${tool === "pen" ? "group-hover:bg-on-accent/15 group-data-[state=open]:bg-on-accent/15" : "group-hover:bg-ink/5 group-data-[state=open]:bg-ink/5"}`}>
                        <CaretDown size={12} weight="bold" aria-hidden="true" className={`transition-transform duration-[var(--dur-ui)] ease-[var(--ease-out-expo)] ${penMenu ? "rotate-180" : ""}`} />
                        {finger.on && <span aria-hidden="true" data-finger-dot="" className={`absolute top-1.5 right-1 h-1.5 w-1.5 rounded-full ${tool === "pen" ? "bg-on-accent" : "bg-accent"}`} />}
                      </span>
                    </button>
                  </PopoverTrigger>
                </>}
              </div>
            </PopoverAnchor>
            {touch && <PopoverContent side="bottom" align="start" sideOffset={8}
              onPointerDown={(event) => event.stopPropagation()}
              onEscapeKeyDown={(event) => event.stopPropagation()}
              className="w-[344px] max-w-[calc(100vw-32px)] origin-[var(--radix-popover-content-transform-origin)] p-1.5 shadow-[var(--shadow-panel)]">
              <button type="button" role="switch" aria-checked={finger.on} aria-labelledby={fingerLabelId} aria-describedby={fingerHintId}
                onClick={() => finger.set(!finger.on)}
                className="flex min-h-11 w-full items-center justify-between gap-3 rounded-[6px] px-2.5 py-2 text-left transition-colors hover:bg-ink/5 focus-visible:outline focus-visible:outline-2 focus-visible:outline-accent">
                <span className="min-w-0 flex-1">
                  <span id={fingerLabelId} className="block font-sans text-[14px] font-medium leading-tight text-ink">Draw with finger</span>
                  <span id={fingerHintId} className="mt-0.5 block font-sans text-[12px] leading-snug text-muted">
                    {finger.on ? "Two fingers still move the board" : "Only the pencil draws; fingers move the board"}
                  </span>
                </span>
                <span aria-hidden="true" className={`relative inline-flex h-6 w-10 shrink-0 items-center rounded-[6px] border p-0.5 transition-[background-color,border-color] duration-[var(--dur-ui)] ease-[var(--ease-out-expo)] ${finger.on ? "border-accent bg-accent" : "border-hairline bg-paper"}`}>
                  <span className={`block h-[18px] w-[18px] rounded-[4px] transition-transform duration-[var(--dur-ui)] ease-[var(--ease-out-expo)] ${finger.on ? "translate-x-4 bg-on-accent" : "translate-x-0 bg-muted"}`} />
                </span>
              </button>
            </PopoverContent>}
          </Popover>
          <button type="button" role="radio" aria-checked={tool === "text"} onClick={() => { commitDraft(); setTool("text"); }}
            className={`${toolButton} ${tool === "text" ? "bg-accent text-on-accent" : "text-ink hover:bg-ink/5"}`}><TextT size={16} aria-hidden="true" />Text</button>
        </div>
        <button type="button" aria-label="Undo the last stroke" title="Undo the last stroke (Ctrl+Z)" disabled={!order.length || sending} onClick={undo} className={ghost}><ArrowCounterClockwise size={16} /></button>
        <button type="button" aria-label="Clear the drawing" title="Clear the drawing" disabled={empty || sending} onClick={() => { clear(); setDraft(null); }} className={ghost}><Trash size={16} /></button>
        <input aria-label="Anything to add" placeholder="Anything to add, such as “μ = 0.3 on the incline” (optional)" value={caption} maxLength={MAX_TEXT} readOnly={sending}
          onChange={(event) => setCaption(event.target.value)}
          onKeyDown={(event) => { if (event.key === "Enter" && !event.nativeEvent.isComposing) { event.preventDefault(); send(); } }}
          className="h-11 min-w-0 flex-1 rounded-[6px] border border-hairline bg-paper px-3 font-sans text-[14px] text-ink placeholder:text-muted focus-visible:border-accent focus-visible:outline-none read-only:opacity-70" />
        {sending
          ? <button type="button" aria-label="Stop" title="Stop" onClick={stopDescription} className="flex h-11 w-11 shrink-0 items-center justify-center rounded-[8px] bg-accent text-on-accent shadow-sm active:-translate-y-px"><Square size={16} weight="fill" /></button>
          : <button type="button" aria-label="Make the board" title="Make the board from the drawing" disabled={empty} onClick={send} className="flex h-11 w-11 shrink-0 items-center justify-center rounded-[8px] bg-accent text-on-accent shadow-sm transition-opacity active:-translate-y-px disabled:cursor-not-allowed disabled:opacity-40"><ArrowRight size={20} /></button>}
        <button type="button" aria-label="Close" title="Close (the drawing stays)" onClick={close} className={ghost}><X size={16} /></button>
      </div>
      <div role="status" aria-live="polite" className={`flex min-h-[24px] items-center px-1.5 font-sans text-[14px] ${error ? "text-signal" : "text-muted"}`}>
        {sending ? <><span className="sr-only">Reading the drawing…</span><Skeleton aria-hidden="true" className="h-2 w-48 rounded-[4px]" /></> : error || HOW_TO_DRAW}
      </div>
    </div>}
  </div>;
}
