export function easeOutExpo(t: number) { const progress = Math.max(0, Math.min(1, t)); return progress === 1 ? 1 : 1 - 2 ** (-10 * progress); }

export function start(durationMs: number, onFrame: (elapsedMs: number) => void) {
  let frame = 0;
  let cancelled = false;
  let startTime: number | null = null;
  const tick = (time: number) => {
    if (cancelled) return;
    startTime ??= time;
    const t01 = Math.min(1, Math.max(0, (time - startTime) / durationMs));
    onFrame(Math.min(durationMs, Math.max(0, time - startTime)));
    if (t01 < 1) frame = requestAnimationFrame(tick);
  };
  frame = requestAnimationFrame(tick);
  return () => { cancelled = true; cancelAnimationFrame(frame); };
}
