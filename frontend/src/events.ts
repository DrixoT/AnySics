import type { Event } from "./analyze/api";

const sessionId = crypto.randomUUID();
const queue: Event[] = [];

function flushWithBeacon() {
  if (!queue.length) return;
  const batch = queue.splice(0, queue.length);
  const body = new Blob([JSON.stringify(batch)], { type: "application/json" });
  if (navigator.sendBeacon?.("/api/events", body)) return;
  fetch("/api/events", { method: "POST", headers: { "Content-Type": "application/json" }, body, keepalive: true }).catch(() => queue.unshift(...batch));
}

if (typeof document !== "undefined") {
  setInterval(() => { if (queue.length) flushWithBeacon(); }, 2000);
  document.addEventListener("visibilitychange", () => { if (document.visibilityState === "hidden") flushWithBeacon(); });
  window.addEventListener("pagehide", () => { if (queue.length) flushWithBeacon(); });
}

export function logEvent(kind: string, payload: Record<string, unknown>) {
  queue.push({ ts: Date.now() / 1000, sessionId, kind, payload });
}

export async function flush() {
  if (!queue.length) return;
  const batch = queue.splice(0, queue.length);
  try {
    const response = await fetch("/api/events", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(batch) });
    if (!response.ok) throw new Error(`Event flush failed: ${response.status}`);
  } catch (error) {
    queue.unshift(...batch);
    throw error;
  }
}
