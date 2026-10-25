import type { CSSProperties } from "react";
import type { ValidationIssue } from "../scene/types";
export function Feedback({ issue, style, pointer = "left" }: { issue: ValidationIssue | null; style: CSSProperties; pointer?: "left" | "up" }) {
  if (!issue) return null;
  return <div role="status" data-feedback className={`feedback-popover ${pointer === "up" ? "feedback-pointer-up" : ""} absolute z-30 max-w-[52ch] rounded-[8px] border border-hairline bg-panel px-3 py-2 font-sans text-[14px] text-ink shadow-sm`} style={style}>{issue.message}</div>;
}
