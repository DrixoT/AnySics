import { create } from "zustand";
import { presets } from "./presets";
import { upgradeScene, validScene } from "./validate";
export { upgradeScene, validScene };
import { bodyPose } from "./geometry";
import type { AppliedForce, Body, Medium, Pieces, Pulley, Rope, Scene, Spring, Surface, Tether } from "./types";
import type { Finding, StudentForce } from "../analyze/api";
import { logEvent } from "../events";
import { judgeLive, type CheckRecord, type LiveCheck } from "../exercise/live";

export type Mode = "build" | "exercise" | "analyze";
/** The rail's tools: the six first ones, then the car, the pendulum, the seesaw, a row of dominoes and a wall of bricks. */
export type Tool = "block" | "surface" | "pulley" | "rope" | "applied" | "spring" | "car" | "pendulum" | "seesaw" | "dominoes" | "bricks" | null;
export const editGesture = { active: false };
function logEdit(payload: Record<string, unknown>) { if (!editGesture.active) logEvent("edit", payload); }
export type RailDrag = { tool: Exclude<Tool, null>; x: number; y: number; pointerId: number };
/**
 * The exercise's three steps: draw the forces (Check judges which forces act and which way), give their sizes (Check
 * judges the sizes too), then turn the scene's one set of axes and mark each force's moment about their origin (Check
 * judges the forces and the moments, not the sizes).
 */
export type ExerciseStep = "forces" | "sizes" | "axes";
export const EXERCISE_STEPS: ExerciseStep[] = ["forces", "sizes", "axes"];
/**
 * The one set of axes the student solves the whole scene on: x at `deg` (counter-clockwise from the right, y up; y is
 * x + 90° and z comes out of the page), from `origin`, a point on a body (`at` in its own frame, see exercise/points.ts;
 * its centre when absent). Either left out is where the app places it (see exercise/frame.ts).
 */
export type StudentFrame = { deg?: number; origin?: { bodyId: string; at?: { x: number; y: number } } };
type Element = Surface | Body | Pulley | Rope | AppliedForce | Spring | Tether | Pieces;
/** What `add` adds: an element and the list it goes in. */
export type ElementKind = "surface" | "body" | "pulley" | "rope" | "appliedForce" | "spring" | "tether" | "pieces";
const listOf = (kind: ElementKind) => kind === "appliedForce" ? "appliedForces" : kind === "body" ? "bodies" : kind === "pieces" ? "pieces" : `${kind}s` as "surfaces" | "pulleys" | "ropes" | "springs" | "tethers";
type SceneStore = {
  scene: Scene; mode: Mode; tool: Tool; selectionId: string | null;
  railDrag: RailDrag | null; setRailDrag: (drag: RailDrag | null) => void;
  studentForces: StudentForce[]; studentForcesRevision: number; sceneEpoch: number;
  /** The exercise step shown, and the axes the student turned or moved ({} where the app places them). */
  exerciseStep: ExerciseStep; studentFrame: StudentFrame;
  /** The epoch whose scene is framed in the view it was drawn in (a scene built where it was drawn on the board), until its ink has faded. */
  keptEpoch: number | null; selectedStudentForceId: string | null; findings: Finding[]; checkState: "idle" | "checking" | "done" | "error"; feedbackStep: number;
  /**
   * The check that stands, which every edit to the forces is judged against at once (see exercise/live.ts), and the
   * arrows it has left unjudged since; null while none stands (none made, one the solver and the AI could not settle,
   * or one set aside by a change of scene, step or origin).
   */
  liveCheck: LiveCheck | null;
  setMode: (mode: Mode) => void; setTool: (tool: Tool) => void; select: (id: string | null) => void;
  /**
   * Edits to the student's forces. After a check each is judged at once against it, so the check stands with its flags
   * and marks brought up to date (a fixed arrow trades its flag for a check mark); without one the edit only drops the
   * flags it changed.
   */
  addStudentForce: (force: StudentForce) => void; updateStudentForce: (id: string, patch: Partial<StudentForce>) => void; removeStudentForce: (id: string) => void; selectStudentForce: (id: string | null) => void; setCheckState: (state: SceneStore["checkState"]) => void;
  /** A finished check's findings; `record`, the check itself, for one that can judge the edits after it. */
  setFindings: (findings: Finding[], record?: CheckRecord) => void; setFeedbackStep: (step: number) => void; resetExercise: () => void;
  /** Moves to another exercise step; the last check belonged to the step it was made in, so it goes. */
  setExerciseStep: (step: ExerciseStep) => void;
  /**
   * Turns the axes (`deg`) or moves their origin (`origin`); null puts both back where the app places them. Turning
   * them keeps the check; moving the origin does not, since the moments are taken about it.
   */
  setStudentFrame: (patch: StudentFrame | null) => void;
  loadScene: (scene: Scene, presetIndex?: number, keepFrame?: boolean) => void; releaseFrame: () => void; add: (kind: ElementKind, element: Element) => void;
  /** Several elements placed together (a pendulum's ball and its rope), one undo step; the last one is selected. */
  addAll: (items: { kind: ElementKind; element: Element }[]) => void;
  update: (id: string, patch: Partial<Element>) => void; setGravity: (gravity: number) => void;
  /** Fills the scene with a fluid, or empties it (a vacuum, which a scene stores as no medium at all). */
  setMedium: (medium: Medium) => void; remove: (id: string) => void;
  applySceneSnapshot: (scene: Scene) => void; applyForcesSnapshot: (forces: StudentForce[]) => void;
  /** Undo and redo in Exercise: the forces and the axes as they were. */
  applyExerciseSnapshot: (snapshot: { forces: StudentForce[]; frame: StudentFrame }) => void;
};

let saveTimer: ReturnType<typeof setTimeout> | undefined;
function persist(scene: Scene) {
  if (typeof window === "undefined") return;
  clearTimeout(saveTimer);
  saveTimer = setTimeout(() => { try { localStorage.setItem("anysics.scene", JSON.stringify(scene)); } catch { /* storage can be unavailable */ } }, 300);
}
export function restoreScene(raw: string | null): Scene {
  try { if (raw) { const scene = upgradeScene(JSON.parse(raw)); if (scene) return scene; } } catch { /* use preset */ }
  return structuredClone(presets[2]);
}
function initialScene(): Scene {
  if (typeof window !== "undefined") {
    try { return restoreScene(localStorage.getItem("anysics.scene")); } catch { /* use preset */ }
  }
  return structuredClone(presets[2]);
}
/** The axes as they can stay in `scene`: an origin on a body that went goes back to where the app places it. */
function keptFrame(frame: StudentFrame, scene: Scene): StudentFrame {
  if (!frame.origin || scene.bodies.some((body) => body.id === frame.origin!.bodyId)) return frame;
  const { origin: _gone, ...rest } = frame;
  return rest;
}
const originKey = (origin: StudentFrame["origin"]) => origin ? `${origin.bodyId} ${origin.at?.x ?? 0} ${origin.at?.y ?? 0}` : "";
/** The check set aside: no flags, no marks, nothing to judge an edit against. */
const noCheck = { findings: [] as Finding[], checkState: "idle" as const, feedbackStep: 0, liveCheck: null };
/**
 * After a check, the forces as edited judged at once against it: the check stands with its flags and marks brought up to
 * date. Null when no check stands for this scene and step to judge them by.
 */
function judgedEdit(state: SceneStore, studentForces: StudentForce[]) {
  const live = state.liveCheck;
  if (state.checkState !== "done" || !live || live.record.scene !== state.scene || live.record.step !== state.exerciseStep) return null;
  const { findings, unjudged, open } = judgeLive(live.record, studentForces);
  return { findings, feedbackStep: 0, liveCheck: { record: live.record, unjudged, open } };
}
function sceneChange(state: SceneStore, scene: Scene) {
  const studentForces = state.studentForces.filter((force) => scene.bodies.some((body) => body.id === force.bodyId));
  const removed = studentForces.length !== state.studentForces.length, studentFrame = keptFrame(state.studentFrame, scene);
  persist(scene);
  return { scene, studentForcesRevision: state.studentForcesRevision + 1, ...noCheck,
    ...(removed ? { studentForces, selectedStudentForceId: studentForces.some((force) => force.id === state.selectedStudentForceId) ? state.selectedStudentForceId : null } : {}),
    ...(studentFrame !== state.studentFrame ? { studentFrame } : {}) };
}
const norm = (deg: number) => { const turned = ((deg % 360) + 360) % 360; return Math.round(turned * 1e6) / 1e6 % 360; };
export const useSceneStore = create<SceneStore>((set) => ({
  scene: initialScene(), mode: "build", tool: null, selectionId: null,
  railDrag: null, setRailDrag: (railDrag) => set({ railDrag }),
  studentForces: [], studentForcesRevision: 0, sceneEpoch: 0, keptEpoch: null, selectedStudentForceId: null, findings: [], checkState: "idle", feedbackStep: 0, liveCheck: null,
  exerciseStep: "forces", studentFrame: {},
  setExerciseStep: (exerciseStep) => { if (useSceneStore.getState().exerciseStep === exerciseStep) return; set({ exerciseStep, ...noCheck }); logEvent("exercise_step", { step: exerciseStep }); },
  setStudentFrame: (patch) => {
    const state = useSceneStore.getState(), before = state.studentFrame;
    const merged: StudentFrame = patch === null ? {} : { ...before, ...patch };
    if (merged.deg !== undefined) merged.deg = norm(merged.deg); else delete merged.deg;
    if (merged.origin && !state.scene.bodies.some((body) => body.id === merged.origin!.bodyId)) delete merged.origin;
    if (merged.origin?.at && Math.hypot(merged.origin.at.x, merged.origin.at.y) < .5) merged.origin = { bodyId: merged.origin.bodyId };
    if (!merged.origin) delete merged.origin;
    const sameOrigin = originKey(merged.origin) === originKey(before.origin);
    if (merged.deg === before.deg && sameOrigin) return;
    set({ studentFrame: merged, ...(sameOrigin ? {} : noCheck) });
    logEdit({ action: "update", elementType: "axes" });
  },
  setMode: (mode) => { set({ mode, tool: null, selectionId: null, railDrag: null }); logEvent("mode", { mode }); }, setTool: (tool) => set({ tool }), select: (selectionId) => set({ selectionId }),
  addStudentForce: (force) => { set((state) => { const studentForces = [...state.studentForces, force]; return { studentForces, studentForcesRevision: state.studentForcesRevision + 1, selectedStudentForceId: force.id, ...(judgedEdit(state, studentForces) ?? noCheck) }; }); logEdit({ action: "add", elementType: force.type }); },
  updateStudentForce: (id, patch) => { set((state) => { const studentForces = state.studentForces.map((force) => force.id === id ? { ...force, ...patch } : force); return { studentForces, studentForcesRevision: state.studentForcesRevision + 1, ...(judgedEdit(state, studentForces) ?? { ...noCheck, findings: state.findings.filter((finding) => finding.studentForceId !== id) }) }; }); logEdit({ action: "update", elementType: "force" }); },
  removeStudentForce: (id) => { const force = useSceneStore.getState().studentForces.find((item) => item.id === id); set((state) => { const studentForces = state.studentForces.filter((item) => item.id !== id); return { studentForces, studentForcesRevision: state.studentForcesRevision + 1, selectedStudentForceId: state.selectedStudentForceId === id ? null : state.selectedStudentForceId, ...(judgedEdit(state, studentForces) ?? { ...noCheck, findings: state.findings.filter((finding) => finding.studentForceId !== id) }) }; }); if (force) logEdit({ action: "remove", elementType: force.type }); },
  selectStudentForce: (id) => set({ selectedStudentForceId: id }), setCheckState: (checkState) => set(checkState === "done" ? { checkState } : { checkState, liveCheck: null }), setFindings: (findings, record) => set({ findings, checkState: "done", feedbackStep: 0, liveCheck: record ? { record, unjudged: [], open: 0 } : null }), setFeedbackStep: (feedbackStep) => set({ feedbackStep }), resetExercise: () => set((state) => ({ studentForces: [], studentFrame: {}, exerciseStep: "forces", studentForcesRevision: state.studentForcesRevision + 1, selectedStudentForceId: null, ...noCheck })),
  applySceneSnapshot: (scene) => { set((state) => ({ ...sceneChange(state, scene), selectionId: null, tool: null })); logEdit({ action: "undo", elementType: "scene" }); },
  applyForcesSnapshot: (forces) => useSceneStore.getState().applyExerciseSnapshot({ forces, frame: useSceneStore.getState().studentFrame }),
  // An undo or redo is judged like any edit while the origin the check's moments were taken about stays.
  applyExerciseSnapshot: ({ forces, frame }) => { set((state) => { const studentForces = forces.filter((force) => state.scene.bodies.some((body) => body.id === force.bodyId)), studentFrame = keptFrame(frame, state.scene); return { studentForces, studentFrame, studentForcesRevision: state.studentForcesRevision + 1, selectedStudentForceId: null, ...((originKey(studentFrame.origin) === originKey(state.studentFrame.origin) ? judgedEdit(state, studentForces) : null) ?? noCheck) }; }); logEdit({ action: "undo", elementType: "forces" }); },
  loadScene: (scene, presetIndex, keepFrame = false) => { const copy = structuredClone(scene); persist(copy); set((state) => ({ scene: copy, sceneEpoch: state.sceneEpoch + 1, keptEpoch: keepFrame ? state.sceneEpoch + 1 : null, tool: null, selectionId: null, studentForces: [], studentFrame: {}, exerciseStep: "forces", studentForcesRevision: state.studentForcesRevision + 1, selectedStudentForceId: null, ...noCheck })); if (presetIndex !== undefined) logEvent("preset", { index: presetIndex }); },
  releaseFrame: () => set((state) => state.keptEpoch === null ? state : { keptEpoch: null }),
  add: (kind, element) => useSceneStore.getState().addAll([{ kind, element }]),
  addAll: (items) => { if (!items.length) return; set((state) => {
    const scene = { ...state.scene }, lists = scene as unknown as Record<string, Element[] | undefined>;
    for (const { kind, element } of items) { const key = listOf(kind); lists[key] = [...lists[key] ?? [], element]; }
    return { ...sceneChange(state, scene), selectionId: items[items.length - 1].element.id, tool: null };
  }); for (const { kind } of items) logEdit({ action: "add", elementType: kind }); },
  update: (id, patch) => {
    const before = useSceneStore.getState().scene;
    const keys = ["surfaces", "bodies", "pulleys", "ropes", "appliedForces", "springs", "tethers", "pieces"] as const;
    const list = (scene: Scene, key: (typeof keys)[number]): Element[] => scene[key] ?? [];
    const key = keys.find((key) => list(before, key).some((element) => element.id === id));
    const element = key && list(before, key).find((element) => element.id === id);
    if (!key || !element || Object.entries(patch).every(([key, value]) => (element as Record<string, unknown>)[key] === value)) return;
    set((state) => {
      const scene = { ...state.scene, [key]: list(state.scene, key).map((element) => element.id === id ? { ...element, ...patch } : element) } as Scene;
      if (key === "pulleys" && "x" in patch && typeof patch.x === "number") {
        const dx = patch.x - (element as Pulley).x;
        scene.bodies = scene.bodies.map((body) => body.surfaceId === null && scene.ropes.some((rope) => rope.pulleyId === id && (rope.fromBodyId === body.id || rope.toBodyId === body.id)) ? { ...body, x: body.x + dx } : body);
      }
      return sceneChange(state, scene);
    });
    logEdit({ action: "update", elementType: key === "bodies" ? "body" : key === "appliedForces" ? "appliedForce" : key === "pieces" ? "pieces" : key.slice(0, -1) });
  },
  setGravity: (gravity) => { if (useSceneStore.getState().scene.g === gravity) return; set((state) => sceneChange(state, { ...state.scene, g: gravity })); logEdit({ action: "update", elementType: "gravity" }); },
  setMedium: (medium) => {
    if ((useSceneStore.getState().scene.medium ?? "vacuum") === medium) return;
    set((state) => { const { medium: _old, ...rest } = state.scene; return sceneChange(state, medium === "vacuum" ? rest : { ...rest, medium }); });
    logEdit({ action: "update", elementType: "medium", medium });
  },
  remove: (id) => { const before = useSceneStore.getState().scene, pieces = before.pieces ?? []; const elementType = before.bodies.some((item) => item.id === id) ? "body" : before.surfaces.some((item) => item.id === id) ? "surface" : before.pulleys.some((item) => item.id === id) ? "pulley" : before.ropes.some((item) => item.id === id) ? "rope" : before.springs.some((item) => item.id === id) ? "spring" : before.tethers.some((item) => item.id === id) ? "tether" : pieces.some((item) => item.id === id) ? "pieces" : "appliedForce"; if (![...before.bodies, ...before.surfaces, ...before.pulleys, ...before.ropes, ...before.appliedForces, ...before.springs, ...before.tethers, ...pieces].some((item) => item.id === id)) return; set((state) => {
    const scene = structuredClone(state.scene);
    // A block on top of one that leaves (or whose surface leaves) stays where it is, in the air.
    const unstack = (baseIds: Set<string>) => { for (const top of scene.bodies.filter((item) => item.onBodyId && baseIds.has(item.onBodyId))) { const pose = bodyPose(scene, top); top.onBodyId = null; top.x = pose.x; top.y = pose.y; } };
    if (scene.bodies.some((body) => body.id === id)) {
      unstack(new Set([id]));
      scene.ropes = scene.ropes.filter((rope) => rope.fromBodyId !== id && rope.toBodyId !== id);
      scene.appliedForces = scene.appliedForces.filter((force) => force.bodyId !== id);
      scene.springs = scene.springs.filter((spring) => spring.bodyId !== id);
      scene.tethers = scene.tethers.filter((tether) => tether.bodyId !== id);
      scene.bodies = scene.bodies.filter((body) => body.id !== id);
    } else if (scene.surfaces.some((surface) => surface.id === id)) {
      unstack(new Set(scene.bodies.filter((item) => item.surfaceId === id).map((item) => item.id)));
      for (const body of scene.bodies.filter((item) => item.surfaceId === id)) { const pose = bodyPose(scene, body); body.surfaceId = null; body.x = pose.x; body.y = pose.y; scene.springs = scene.springs.filter((spring) => spring.bodyId !== body.id); scene.tethers = scene.tethers.filter((tether) => tether.bodyId !== body.id); }
      // Dominoes and bricks go with their surface, and a landing across a gap from it stands on its own.
      scene.pieces = (scene.pieces ?? []).filter((item) => item.surfaceId !== id);
      scene.surfaces = scene.surfaces.filter((surface) => surface.id !== id).map((surface) => surface.gapFrom === id ? { ...surface, gapFrom: null } : surface);
    } else if (scene.pulleys.some((pulley) => pulley.id === id)) {
      scene.ropes = scene.ropes.filter((rope) => rope.pulleyId !== id); scene.pulleys = scene.pulleys.filter((item) => item.id !== id);
    } else if ((scene.pieces ?? []).some((item) => item.id === id)) {
      scene.pieces = scene.pieces!.filter((item) => item.id !== id);
    } else { scene.ropes = scene.ropes.filter((item) => item.id !== id); scene.appliedForces = scene.appliedForces.filter((item) => item.id !== id); scene.springs = scene.springs.filter((item) => item.id !== id); scene.tethers = scene.tethers.filter((item) => item.id !== id); }
    return { ...sceneChange(state, scene), selectionId: state.selectionId === id ? null : state.selectionId };
  }); logEdit({ action: "remove", elementType }); },
}));
