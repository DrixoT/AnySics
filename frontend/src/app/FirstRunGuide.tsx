import { useEffect, useLayoutEffect, useRef, useState } from "react";
import { X } from "@phosphor-icons/react";
import { Button } from "../components/ui/button";
import { GUIDE_CARD_WIDTH, GUIDE_STEPS, guideSeen, placeCard, useGuide } from "./guide";

type Rect = { left: number; top: number; width: number; height: number };

function measure(selector: string | null): Rect | null {
  if (!selector) return null;
  const element = document.querySelector(selector);
  if (!element) return null;
  const { left, top, width, height } = element.getBoundingClientRect();
  return { left, top, width, height };
}

/**
 * The first-run guide: a few cards that point at the tool rail, the presets, the modes and the help button, over a
 * dimmed screen with the step's target left lit. It opens once on a first visit and again from the help button.
 */
export function FirstRunGuide() {
  const { open, step, start, next, back, close } = useGuide();
  const card = useRef<HTMLDivElement>(null), primary = useRef<HTMLButtonElement>(null);
  const [target, setTarget] = useState<Rect | null>(null);
  const [place, setPlace] = useState({ left: 0, top: 0 });
  const current = GUIDE_STEPS[step], last = step === GUIDE_STEPS.length - 1;

  useEffect(() => { if (!guideSeen()) start(); }, [start]);

  // Measure the target and place the card on every step, resize and layout change (the rail slides, fonts load).
  useLayoutEffect(() => {
    if (!open) return;
    let frame = 0;
    const update = () => {
      const rect = measure(current.target), size = card.current?.getBoundingClientRect();
      const visible = rect && rect.width >= 2 && rect.height >= 2 ? rect : null;
      setTarget(visible);
      setPlace(placeCard(visible, current.side, { width: size?.width ?? GUIDE_CARD_WIDTH, height: size?.height ?? 180 }, { width: window.innerWidth, height: window.innerHeight }));
    };
    const schedule = () => { cancelAnimationFrame(frame); frame = requestAnimationFrame(update); };
    update(); schedule();
    window.addEventListener("resize", schedule);
    const settle = window.setTimeout(update, 320);
    return () => { cancelAnimationFrame(frame); window.clearTimeout(settle); window.removeEventListener("resize", schedule); };
  }, [open, step, current]);

  useEffect(() => { if (open) primary.current?.focus(); }, [open, step]);

  if (!open) return null;
  const onKeyDown = (event: React.KeyboardEvent) => {
    if (event.key === "Escape") { event.preventDefault(); close(); return; }
    if (event.key === "ArrowRight") { event.preventDefault(); next(); return; }
    if (event.key === "ArrowLeft") { event.preventDefault(); back(); return; }
    if (event.key !== "Tab" || !card.current) return;
    // Keep focus inside the card while the guide is open.
    const focusable = [...card.current.querySelectorAll<HTMLElement>("button:not([disabled])")];
    const first = focusable[0], end = focusable[focusable.length - 1];
    if (event.shiftKey && document.activeElement === first) { event.preventDefault(); end?.focus(); }
    else if (!event.shiftKey && document.activeElement === end) { event.preventDefault(); first?.focus(); }
  };
  const pad = 6;
  return <div className="guide-layer fixed inset-0 z-[60]" onKeyDown={onKeyDown}>
    {target
      ? <div aria-hidden="true" className="guide-spotlight" style={{ left: target.left - pad, top: target.top - pad, width: target.width + pad * 2, height: target.height + pad * 2 }} />
      : <div aria-hidden="true" className="guide-dim" />}
    <div ref={card} role="dialog" aria-modal="true" aria-labelledby="guide-title" aria-describedby="guide-body" className="guide-card absolute rounded-key border border-hairline bg-panel p-5 text-ink" style={{ left: place.left, top: place.top, width: GUIDE_CARD_WIDTH }}>
      <button type="button" aria-label="Close the guide" onClick={close} className="absolute top-2 right-2 inline-flex h-11 w-11 items-center justify-center rounded-[8px] text-muted transition-colors hover:bg-ink/5 hover:text-ink"><X size={18} /></button>
      <h2 id="guide-title" className="pr-10 font-sans text-[16px] font-semibold leading-snug">{current.title}</h2>
      <p id="guide-body" className="mt-2 font-sans text-[14px] leading-relaxed text-ink/85">{current.body}</p>
      <div className="mt-4 flex items-center gap-2">
        <div className="mr-auto flex gap-1.5" aria-label={`Step ${step + 1} of ${GUIDE_STEPS.length}`} role="img">
          {GUIDE_STEPS.map((_, index) => <span key={index} className={`h-1.5 w-1.5 rounded-full ${index === step ? "bg-accent" : "bg-hairline"}`} />)}
        </div>
        {step > 0 && <Button type="button" variant="ghost" className="h-11 px-4" onClick={back}>Back</Button>}
        <Button ref={primary} type="button" className="h-11 px-5" onClick={next}>{last ? "Done" : "Next"}</Button>
      </div>
    </div>
  </div>;
}
