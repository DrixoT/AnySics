export function start(durationMs: number, onFrame: (t01: number) => void) {
  let frame = 0;
  let cancelled = false;
  let startTime: number | null = null;
  const tick = (time: number) => {
    if (cancelled) return;
    startTime ??= time;
    const t01 = Math.min(1, Math.max(0, (time - startTime) / durationMs));
    onFrame(t01 === 1 ? 1 : 1 - 2 ** (-10 * t01));
    if (t01 < 1) frame = requestAnimationFrame(tick);
  };
  frame = requestAnimationFrame(tick);
  return () => { cancelled = true; cancelAnimationFrame(frame); };
}
