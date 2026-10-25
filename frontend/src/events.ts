import { postEvents, type Event } from "./analyze/api";

const sessionId = crypto.randomUUID();
const queue: Event[] = [];

export function logEvent(kind: string, payload: Record<string, unknown>) {
  queue.push({ ts: new Date().toISOString(), sessionId, kind, payload });
}

export async function flush() {
  if (!queue.length) return;
  const batch = queue.splice(0, queue.length);
  try {
    await postEvents(batch);
  } catch (error) {
    queue.unshift(...batch);
    throw error;
  }
}
