import { useLayoutEffect, useRef, useState } from "react";
import type { CSSProperties } from "react";
import type { ValidationIssue } from "../scene/types";

type Point = { x: number; y: number };
type Size = { width: number; height: number };
export type BubblePointer = "left" | "right" | "up" | "down";

/** Canvas px every bubble keeps from the canvas edge. */
export const GUTTER = 16;

/**
 * Where a feedback bubble whose tail tip points at `anchor` sits inside `canvas` with a 16px gutter: to the right of
 * the anchor (tail on the left), else flipped to its left (tail on the right), else below it (tail on top), then clamped.
 */
export function placeBubble(anchor: Point, bubble: Size, canvas: Size): { left: number; top: number; pointer: BubblePointer } {
  const fits = (left: number, top: number) => left >= GUTTER && top >= GUTTER && left + bubble.width <= canvas.width - GUTTER && top + bubble.height <= canvas.height - GUTTER;
  const candidates = [
    { left: anchor.x + 6, top: anchor.y - 22, pointer: "left" as const },
    { left: anchor.x - 6 - bubble.width, top: anchor.y - 22, pointer: "right" as const },
    { left: anchor.x - 22, top: anchor.y + 6, pointer: "up" as const },
  ];
  const chosen = candidates.find(({ left, top }) => fits(left, top)) ?? candidates[candidates[0].left + bubble.width > canvas.width - GUTTER ? 2 : 0];
  return {
    left: Math.max(GUTTER, Math.min(canvas.width - GUTTER - bubble.width, chosen.left)),
    top: Math.max(GUTTER, Math.min(canvas.height - GUTTER - bubble.height, chosen.top)),
    pointer: chosen.pointer,
  };
}

const pointerClass = { left: "", right: "feedback-pointer-right", up: "feedback-pointer-up", down: "feedback-pointer-down" } as const;

/**
 * One feedback line. With `anchor` and `canvas` it measures itself and places with `placeBubble`; otherwise `style`
 * positions it.
 */
export function Feedback({ issue, style, pointer = "left", anchor, canvas }: { issue: ValidationIssue | null; style?: CSSProperties; pointer?: BubblePointer; anchor?: Point; canvas?: Size }) {
  const ref = useRef<HTMLDivElement>(null), [size, setSize] = useState<Size>({ width: 240, height: 40 });
  const message = issue?.message;
  useLayoutEffect(() => {
    const node = ref.current;
    if (!node || !anchor) return;
    const next = { width: node.offsetWidth, height: node.offsetHeight };
    setSize((current) => current.width === next.width && current.height === next.height ? current : next);
  }, [message, canvas?.width, !!anchor]);
  if (!issue) return null;
  const placed = anchor && canvas ? placeBubble(anchor, size, canvas) : null;
  const shownPointer = placed?.pointer ?? pointer;
  const placedStyle: CSSProperties | undefined = placed && canvas ? { left: placed.left, top: placed.top, width: "max-content", maxWidth: `min(52ch, ${canvas.width - 2 * GUTTER}px)` } : undefined;
  // Held by its bottom edge, a line that wraps grows upward, so its left caret stays by its bottom, on what it points at.
  const low = shownPointer === "left" && !placedStyle && style?.bottom !== undefined;
  return <div ref={ref} role="status" data-feedback className={`feedback-popover ${pointerClass[shownPointer]}${low ? " feedback-pointer-left-low" : ""} absolute z-30 max-w-[52ch] rounded-[8px] border border-hairline bg-panel px-3 py-2 font-sans text-[14px] text-ink shadow-sm`} style={placedStyle ?? style}>{issue.message}</div>;
}

/** One feedback line centred just above the bottom-centre primary action, pointing down at it. */
export function ActionFeedback({ issue }: { issue: ValidationIssue | null }) {
  if (!issue) return null;
  return <div className="pointer-events-none absolute inset-x-0 z-30 flex justify-center px-4" style={{ bottom: 96 }}><Feedback issue={issue} pointer="down" style={{ position: "relative", left: 0, top: 0 }} /></div>;
}
