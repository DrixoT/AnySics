import type { Scene } from "../scene/types";

/** `buoyancy` and `drag` come from the fluid a scene is in (exertedBy "fluid"). */
export type ForceType = "gravity" | "normal" | "friction" | "tension" | "applied" | "spring" | "buoyancy" | "drag";
/** `optional`: one way to share a load the solver cannot split on its own (two frictions, say); a drawing may leave it out. */
export type Force = { bodyId: string; type: ForceType; magnitude: number; angleDeg: number; exertedBy: string; regime: "static" | "kinetic" | null; optional?: boolean };
/** `acceleration`: this body's own, in m/s², when bodies move at different rates (a block slipping on another). */
export type Motion = { bodyId: string; directionDeg: number; acceleration?: number | null };
export type Analysis = {
  supported: boolean;
  reason?: string | null;
  forces: Force[];
  drive: number;
  maxStaticFriction: number;
  regime: "static" | "moving";
  acceleration: number;
  tension?: number | null;
  motion: Motion[];
  hint: string;
};
/**
 * A force the student drew. `at`: where it acts, when they set it, in world units in the body's own frame (from its
 * centre, x along its base and y down it, turning with it; see exercise/points.ts); absent, at the centre, and the
 * arrow leaves the edge. `moment`: the student's mark for its moment about the axes' origin (Axes step): out of the
 * page (counter-clockwise), into it, or none (its line passes through the origin).
 */
/**
 * An arrow the student draws on a body: a force, a misconception that is none ("motion", "air"), or the body's
 * acceleration ("acceleration", drawn beside it: no agent, its size in m/s²; see exercise/acceleration.ts).
 */
export type StudentForce = { id: string; bodyId: string; type: ForceType | "motion" | "air" | "acceleration"; exertedBy: string; angleDeg: number; magnitude?: number; at?: { x: number; y: number }; moment?: "out" | "in" | "none" };
/** A verdict of a check. `wrong_moment` is the app's own, on a moment marked in the Axes step (see `momentFindings`). */
export type Finding = { kind: "missing" | "extra" | "optional" | "misdirected" | "wrong_agent" | "wrong_magnitude" | "wrong_moment"; bodyId: string; forceType: StudentForce["type"]; studentForceId: string | null; expectedAngleDeg: number | null; expectedMagnitude: number | null; question: string; explanation: string };
export type Event = { ts: number; sessionId: string; kind: string; payload: Record<string, unknown> };

export class ApiError extends Error {
  readonly status: number;
  readonly detail: string;
  constructor(status: number, detail: string) {
    super(detail);
    this.name = "ApiError";
    this.status = status;
    this.detail = detail;
  }
}

async function request<T>(path: string, init: RequestInit = {}): Promise<T> {
  const headers = new Headers(init.headers);
  const key = localStorage.getItem("anysics.key");
  if (!headers.has("X-Anthropic-Key")) headers.set("X-Anthropic-Key", key ?? "");
  if (init.body) headers.set("Content-Type", "application/json");
  const response = await fetch(path, { ...init, headers });
  if (!response.ok) {
    let detail = response.statusText || "Request failed";
    try {
      const body = await response.json() as { detail?: unknown };
      if (typeof body.detail === "string") detail = body.detail;
    } catch { /* Keep the HTTP status detail. */ }
    throw new ApiError(response.status, detail);
  }
  return response.status === 204 ? undefined as T : await response.json() as T;
}

/** Whether the backend has its own key (ANYSICS_ANTHROPIC_KEY), in which case the student need not paste one. */
export function keyStatus() {
  return request<{ serverKey?: boolean }>("/api/key/status");
}
/**
 * The key as Anthropic issued it. A copy often picks up spaces or a line break, which no key has, so they go.
 * Null when what is left still holds a character no key has (a quote mark, an ellipsis), which a header cannot carry.
 */
export function cleanKey(raw: string): string | null {
  const key = raw.replace(/\s+/g, "");
  return /^[\x21-\x7e]*$/.test(key) ? key : null;
}
export function checkKey(key: string) {
  return request<{ ok?: boolean }>("/api/key/check", { method: "POST", headers: { "X-Anthropic-Key": key } });
}
export function analyze(scene: Scene) {
  return request<{ answer: Analysis }>("/api/analyze", { method: "POST", body: JSON.stringify({ scene }) });
}
/**
 * Who gave the correct forces a check judged against: the solver, or (for a scene the solver cannot settle, with a key)
 * the AI, whose sizes are not judged and which Play cannot play.
 */
export type Judge = "solver" | "ai";
/** `advice`: one line on what to look at next across the whole diagram, written by the AI when there is a key. */
export type CheckResponse = { findings: Finding[]; reference: Analysis; supported: boolean; reason: string | null; advice?: string | null; judge?: Judge | null };
/** `step`: the exercise step checked from; "forces" judges which forces act and which way, never their sizes. */
export function check(scene: Scene, studentForces: StudentForce[], step: "forces" | "sizes" | "axes" = "sizes") {
  return request<CheckResponse>("/api/check", { method: "POST", body: JSON.stringify({ scene, studentForces, step }) });
}
/** What the AI took for granted (assumed), could not draw (left out) or drew more simply (simplified), and on what. */
export type DescribeNote = { kind: "assumed" | "left out" | "simplified"; text: string; elementId: string | null };
/** The board the AI drew from the student's words; `startsFrom` says whether it changed the scene already there. */
export type Described = { drawable: boolean; reason: string | null; scene: Scene | null; notes: DescribeNote[]; startsFrom: "nothing" | "current" };
/** The scene a description gives, drawn by the backend from the AI's sketch. The board goes along so it can be changed. */
export function describe(text: string, scene: Scene | null, signal?: AbortSignal, drawing?: Drawing) {
  const body = drawing ? { text, scene: null, image: drawing.image, strokes: drawing.strokes, labels: drawing.labels ?? [], frame: drawing.frame ?? null } : { text, scene };
  return request<Described>("/api/describe", { method: "POST", body: JSON.stringify(body), signal });
}
/** A freehand drawing made on the board: the drawing as a PNG data URL (what the AI reads), its pen strokes as [x, y]
 * image points and its typed labels (the AI places what it reads with them; without the AI the backend reads them by
 * rules), and where the image sits on the board (its pixel (x, y) is the world point (left + x / scale, top + y /
 * scale)), so the board is built where each element was drawn. */
export type Drawing = {
  image: string; strokes: number[][][]; labels?: { x: number; y: number; text: string }[];
  frame?: { left: number; top: number; scale: number; width: number; height: number };
};
export type RegimeField = "mass" | "angleDeg" | "muS" | "magnitude" | "k";
export type RegimeSegment = { start: number; end: number; regime: "static" | "moving" | "unsupported"; way: string | null };
/** Where, as one value sweeps `low` to `high`, the scene stays at rest or moves (and which way): from the solver. */
export function regimes(scene: Scene, elementId: string, field: RegimeField, low: number, high: number, scale: "linear" | "log", signal?: AbortSignal) {
  return request<{ bodyId: string | null; label: string | null; segments: RegimeSegment[] }>("/api/regimes", { method: "POST", body: JSON.stringify({ scene, elementId, field, low, high, scale }), signal });
}
export function postEvents(events: Event[]) {
  return request<void>("/api/events", { method: "POST", body: JSON.stringify(events) });
}

const plainByStatus: Record<number, string> = {
  422: "This setup cannot be solved yet, so fix it in build mode first.",
  429: "The AI is busy right now, so wait a moment and try again.",
};
/**
 * One plain feedback line for a failed request, by what was being asked. The backend's 401 key lines and its
 * 402 credits line are written for students and stay; a failed check or analysis names what it could not reach.
 */
export function friendlyError(error: unknown, context: "key" | "check" | "analyze" | "describe" = "key"): string {
  if (error instanceof ApiError) {
    if ((error.status === 401 || error.status === 402) && error.detail) return error.detail;
    // The describe route's own lines (an empty or long text, a malformed sketch) are written for the student.
    if (context === "describe" && (error.status === 422 || error.status === 502) && error.detail) return error.detail;
    if (plainByStatus[error.status]) return plainByStatus[error.status];
    if (context === "key" && error.status === 502 && error.detail) return error.detail;
  }
  if (context === "check") return "Couldn't reach the checker. Try again.";
  if (context === "analyze" || context === "describe") return "Couldn't reach the AI. Try again in a moment.";
  return "AnySics could not reach its server, so try again.";
}
