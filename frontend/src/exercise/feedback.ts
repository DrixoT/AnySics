export function nextFeedbackStep(current: number, sameFlag: boolean) {
  if (!sameFlag) return { active: true, step: 1 };
  if (current >= 3) return { active: false, step: 0 };
  return { active: true, step: current + 1 };
}
