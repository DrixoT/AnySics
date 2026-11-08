import type { CSSProperties } from "react";
import type { ValidationIssue } from "../scene/types";
export function Feedback({ issue, style, pointer = "left" }: { issue: ValidationIssue | null; style: CSSProperties; pointer?: "left" | "up" | "down" }) {
  if (!issue) return null;
  return <div role="status" data-feedback className={`feedback-popover ${pointer === "up" ? "feedback-pointer-up" : pointer === "down" ? "feedback-pointer-down" : ""} absolute z-30 max-w-[52ch] rounded-[8px] border border-hairline bg-panel px-3 py-2 font-sans text-[14px] text-ink shadow-sm`} style={style}>{issue.message}</div>;
}

/** One feedback line centred just above the bottom-centre primary action, pointing down at it. */
export function ActionFeedback({ issue }: { issue: ValidationIssue | null }) {
  if (!issue) return null;
  return <div className="pointer-events-none absolute inset-x-0 z-30 flex justify-center px-4" style={{ bottom: 96 }}><Feedback issue={issue} pointer="down" style={{ position: "relative", left: 0, top: 0 }} /></div>;
}
