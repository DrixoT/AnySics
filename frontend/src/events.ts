import type { Event } from "./analyze/api";

const sessionId = globalThis.crypto?.randomUUID?.() ?? Math.random().toString(36).slice(2);
const MAX_QUEUE = 200;
const queue: Event[] = [];

export function flush() {
  if (!queue.length) return;
  const batch = queue.splice(0, queue.length);
  const body = new Blob([JSON.stringify(batch)], { type: "application/json" });
  if (navigator.sendBeacon?.("/api/events", body)) return;
  fetch("/api/events", { method: "POST", headers: { "Content-Type": "application/json" }, body, keepalive: true }).catch(() => { queue.unshift(...batch); queue.splice(MAX_QUEUE); });
}

if (typeof document !== "undefined") {
  setInterval(flush, 2000);
  document.addEventListener("visibilitychange", () => { if (document.visibilityState === "hidden") flush(); });
  window.addEventListener("pagehide", flush);
}

export function logEvent(kind: string, payload: Record<string, unknown>) {
  queue.push({ ts: Date.now() / 1000, sessionId, kind, payload });
}

export const pendingEvents = () => queue.length;
