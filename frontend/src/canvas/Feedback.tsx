import type { CSSProperties } from "react";
import type { ValidationIssue } from "../scene/types";
export function Feedback({ issue, style }: { issue: ValidationIssue | null; style: CSSProperties }) {
  if (!issue) return null;
  return <div role="status" className="feedback-popover absolute z-30 max-w-[52ch] rounded-[8px] border border-hairline bg-panel px-3 py-2 font-sans text-[14px] text-ink shadow-sm" style={style}>{issue.message}</div>;
}
