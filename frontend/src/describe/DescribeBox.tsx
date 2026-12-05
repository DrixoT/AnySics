import { useEffect, useLayoutEffect, useRef } from "react";
import { ArrowRight, ChatCenteredText, Scribble, Square, X } from "@phosphor-icons/react";
import { Skeleton } from "../components/ui/skeleton";
import { MAX_TEXT, sendDescription, stopDescription, useDescribe } from "./describe";

const ghost = "inline-flex h-9 w-9 shrink-0 items-center justify-center rounded-[6px] text-muted transition-colors hover:bg-ink/5 hover:text-ink";

/**
 * Build's bottom-centre action: Describe opens a box where the student writes the situation as a problem would state
 * it; Enter sends it, and the AI's drawing replaces the board (Undo brings the old one back). While the AI works the
 * send button becomes Stop. A description it could not draw leaves the board alone and says why under the text.
 */
export function DescribeBox() {
  const { open, sketching, text, status, error, setOpen, setSketching, setText } = useDescribe();
  const area = useRef<HTMLTextAreaElement>(null), opener = useRef<HTMLButtonElement>(null), wasOpen = useRef(open);
  const sending = status === "sending";

  // Opening puts the cursor in the text with the last description selected, so typing starts a new one.
  useEffect(() => {
    if (open) { area.current?.focus(); area.current?.select(); }
    else if (wasOpen.current) opener.current?.focus({ preventScroll: true });
    wasOpen.current = open;
  }, [open]);
  // The box grows with the text, up to seven lines.
  useLayoutEffect(() => {
    const node = area.current;
    if (!node) return;
    node.style.height = "auto";
    node.style.height = `${Math.min(node.scrollHeight, 160)}px`;
  }, [text, open]);

  if (sketching) return null;
  if (!open) {
    const opening = "flex h-11 items-center gap-2 rounded-[8px] border border-hairline bg-panel px-3 font-sans text-[14px] text-ink shadow-sm transition-colors hover:border-accent focus-visible:outline focus-visible:outline-2 focus-visible:outline-accent active:-translate-y-px";
    return <div className="absolute bottom-6 left-1/2 z-30 flex -translate-x-1/2 gap-2">
      <button ref={opener} type="button" aria-label="Describe" onClick={() => setOpen(true)} title="Describe a situation in words and let the AI draw it" className={opening}>
        <ChatCenteredText size={18} className="text-accent" aria-hidden="true" />Describe
      </button>
      <button type="button" aria-label="Sketch" onClick={() => setSketching(true)} title="Sketch the situation freehand and let the AI turn it into a board" className={opening}>
        <Scribble size={18} className="text-accent" aria-hidden="true" />Sketch
      </button>
    </div>;
  }

  const onKeyDown = (event: React.KeyboardEvent<HTMLTextAreaElement>) => {
    if (event.key === "Enter" && !event.shiftKey && !event.nativeEvent.isComposing) { event.preventDefault(); void sendDescription(); }
    else if (event.key === "Escape") { event.preventDefault(); event.stopPropagation(); if (sending) stopDescription(); else setOpen(false); }
  };
  return <div role="group" aria-label="Describe" className="animate-ui-state absolute bottom-6 left-1/2 z-30 w-[min(640px,calc(100%-32px))] -translate-x-1/2 rounded-[8px] border border-hairline bg-panel p-2 shadow-[0_12px_32px_color-mix(in_srgb,var(--ink)_12%,transparent)]" data-state="open">
    <div className="flex items-end gap-2">
      <textarea ref={area} aria-label="Describe the situation" placeholder="A 2 kg block on a 30° incline, tied over a pulley at the top to a hanging 3 kg block…" value={text} rows={3} maxLength={MAX_TEXT} readOnly={sending} aria-busy={sending}
        onChange={(event) => setText(event.target.value)} onKeyDown={onKeyDown}
        className="min-h-[84px] flex-1 resize-none rounded-[6px] border border-hairline bg-paper px-3 py-2.5 font-sans text-[14px] leading-snug text-ink placeholder:text-muted focus-visible:border-accent focus-visible:outline-none read-only:opacity-70" />
      <div className="flex flex-col items-center gap-1">
        <button type="button" aria-label="Close" title="Close" onClick={() => { stopDescription(); setOpen(false); }} className={ghost}><X size={16} /></button>
        {sending
          ? <button type="button" aria-label="Stop" title="Stop" onClick={stopDescription} className="relative flex h-11 w-11 items-center justify-center rounded-[8px] bg-accent text-on-accent shadow-sm active:-translate-y-px"><Square size={16} weight="fill" /></button>
          : <button type="button" aria-label="Draw it" title="Draw it" disabled={!text.trim()} onClick={() => void sendDescription()} className="flex h-11 w-11 items-center justify-center rounded-[8px] bg-accent text-on-accent shadow-sm transition-opacity active:-translate-y-px disabled:cursor-not-allowed disabled:opacity-40"><ArrowRight size={20} /></button>}
      </div>
    </div>
    <div role="status" aria-live="polite" className={`flex min-h-[24px] items-center px-1 pt-1 font-sans text-[14px] ${error ? "text-signal" : "text-muted"}`}>
      {sending ? <><span className="sr-only">Drawing it…</span><Skeleton aria-hidden="true" className="h-2 w-48 rounded-[4px]" /></> : error || "Enter draws it on the board. Undo brings back what was there."}
    </div>
  </div>;
}
