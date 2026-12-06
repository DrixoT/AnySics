import { beforeEach, describe as group, expect, it, vi } from "vitest";
import { ApiError, describe as describeApi, friendlyError, type Described } from "../analyze/api";
import { useKeyAccess } from "../app/keyAccess";
import { GUIDE_STEPS, placeCard } from "../app/guide";
import { presets } from "../scene/presets";
import { redo, undo, useHistory } from "../scene/history";
import { useSceneStore } from "../scene/store";
import type { Scene } from "../scene/types";
import { sendDescription, stopDescription, useDescribe, visibleNotes } from "./describe";

vi.mock("../analyze/api", async (original) => ({ ...await original<typeof import("../analyze/api")>(), describe: vi.fn() }));

const board = structuredClone(presets[2]);
const drawn: Scene = structuredClone(presets[0]);
const answer = (patch: Partial<Described> = {}): Described => ({
  drawable: true, reason: null, scene: drawn, startsFrom: "nothing",
  notes: [{ kind: "assumed", text: "No friction is given, so the floor is frictionless.", elementId: drawn.surfaces[0].id }], ...patch,
});
const notes = () => {
  const { scene, sceneEpoch } = useSceneStore.getState();
  return visibleNotes(useDescribe.getState(), scene, sceneEpoch, useHistory.getState().build);
};

beforeEach(() => {
  vi.mocked(describeApi).mockReset();
  useKeyAccess.getState().dismiss();
  useSceneStore.getState().loadScene(board);
  useHistory.setState({ build: [], buildFuture: [], exercise: [], exerciseFuture: [] });
  useDescribe.setState({ open: true, text: "A 2 kg block on a table pushed with 15 N.", status: "idle", error: "", notes: [], notesScene: null, notesEpoch: null, dismissed: false });
});

group("describe", () => {
  it("sends the text with the board, puts the drawn scene on the board as one undo step, and closes the box", async () => {
    vi.mocked(describeApi).mockResolvedValue(answer());
    await sendDescription();

    const [text, sent] = vi.mocked(describeApi).mock.calls[0];
    expect(text).toBe("A 2 kg block on a table pushed with 15 N.");
    expect(sent).toEqual(board);
    expect(useSceneStore.getState().scene).toEqual(drawn);
    expect(useDescribe.getState()).toMatchObject({ open: false, status: "idle", error: "" });
    expect(notes()).toHaveLength(1);
    undo("build");
    expect(useSceneStore.getState().scene).toEqual(board);
  });

  it("sends an empty board as nothing to change", async () => {
    useSceneStore.getState().loadScene({ version: 2, g: 9.8, surfaces: [], bodies: [], pulleys: [], ropes: [], appliedForces: [], springs: [], tethers: [] });
    vi.mocked(describeApi).mockResolvedValue(answer());
    await sendDescription();
    expect(vi.mocked(describeApi).mock.calls[0][1]).toBeNull();
  });

  it("leaves the board alone and says why when the AI cannot draw it", async () => {
    vi.mocked(describeApi).mockResolvedValue(answer({ drawable: false, scene: null, notes: [], reason: "This is not a mechanics situation." }));
    await sendDescription();
    expect(useSceneStore.getState().scene).toEqual(board);
    expect(useDescribe.getState()).toMatchObject({ open: true, status: "error", error: "This is not a mechanics situation." });
    useDescribe.getState().setText("A 2 kg block on a table.");
    expect(useDescribe.getState()).toMatchObject({ status: "idle", error: "" });
  });

  it("refuses a scene that does not check out instead of loading it", async () => {
    vi.mocked(describeApi).mockResolvedValue(answer({ scene: { ...drawn, bodies: "?" } as unknown as Scene }));
    await sendDescription();
    expect(useSceneStore.getState().scene).toEqual(board);
    expect(useDescribe.getState().status).toBe("error");
  });

  it("asks for a key on a 401 and sends the same description once one is accepted", async () => {
    vi.mocked(describeApi).mockRejectedValueOnce(new ApiError(401, "Add your Anthropic key to continue.")).mockResolvedValueOnce(answer());
    await sendDescription();
    expect(useKeyAccess.getState().open).toBe(true);
    expect(useSceneStore.getState().scene).toEqual(board);
    useKeyAccess.getState().accepted();
    await vi.waitFor(() => expect(useSceneStore.getState().scene).toEqual(drawn));
    expect(vi.mocked(describeApi)).toHaveBeenCalledTimes(2);
  });

  it("stops waiting when asked, and the board stays", async () => {
    vi.mocked(describeApi).mockImplementation((_text, _scene, signal) => new Promise((_, reject) => signal?.addEventListener("abort", () => reject(new DOMException("Aborted", "AbortError")))));
    const sending = sendDescription();
    expect(useDescribe.getState().status).toBe("sending");
    stopDescription();
    await sending;
    expect(useDescribe.getState()).toMatchObject({ status: "idle", error: "" });
    expect(useSceneStore.getState().scene).toEqual(board);
  });

  it("does not send an empty description or a second one while the first is on its way", async () => {
    useDescribe.setState({ text: "   " });
    await sendDescription();
    expect(describeApi).not.toHaveBeenCalled();
    useDescribe.setState({ text: "A ball is dropped.", status: "sending" });
    await sendDescription();
    expect(describeApi).not.toHaveBeenCalled();
  });

  it("keeps the notes through edits, hides them when the description is undone or replaced, and shows them again on redo", async () => {
    vi.mocked(describeApi).mockResolvedValue(answer());
    await sendDescription();
    const block = useSceneStore.getState().scene.bodies[0];
    useSceneStore.getState().update(block.id, { mass: 5 });
    expect(notes()).toHaveLength(1);
    undo("build"); undo("build");
    expect(notes()).toHaveLength(0);
    redo("build");
    expect(notes()).toHaveLength(1);
    undo("build");
    useSceneStore.getState().update(useSceneStore.getState().scene.bodies[0].id, { mass: 7 });
    expect(notes()).toHaveLength(0); // the old board, edited: not the described one
    useSceneStore.getState().loadScene(drawn);
    expect(notes()).toHaveLength(0);
  });

  it("puts the notes away when the card is closed", async () => {
    vi.mocked(describeApi).mockResolvedValue(answer());
    await sendDescription();
    useDescribe.getState().dismissNotes();
    expect(notes()).toHaveLength(0);
  });

  it("names what went wrong in a line for the student", () => {
    expect(friendlyError(new ApiError(422, "Describe the situation in a few words first."), "describe")).toBe("Describe the situation in a few words first.");
    expect(friendlyError(new ApiError(502, "The AI's sketch came back malformed. Try again."), "describe")).toBe("The AI's sketch came back malformed. Try again.");
    expect(friendlyError(new ApiError(402, "Your Anthropic account is out of credits, so add some in Console under Plans & Billing."), "describe")).toContain("credits");
    expect(friendlyError(new TypeError("Failed to fetch"), "describe")).toBe("Couldn't reach the AI. Try again in a moment.");
  });
});

group("guide", () => {
  it("shows the describe action after the presets and before the forces, with its card above it", () => {
    const targets = GUIDE_STEPS.map((step) => step.target);
    const describeStep = targets.indexOf('button[aria-label="Describe"]');
    expect(describeStep).toBe(targets.indexOf('button[aria-label="Presets"]') + 1);
    expect(describeStep).toBeLessThan(targets.indexOf('[role="radio"][aria-label="Exercise"]'));
    expect(GUIDE_STEPS.every((step) => !/[—–]/.test(step.body + step.title))).toBe(true);
    const place = placeCard({ left: 600, top: 700, width: 120, height: 44 }, "top", { width: 340, height: 180 }, { width: 1280, height: 800 });
    expect(place.top + 180).toBeLessThanOrEqual(700 - 12);
    expect(place.left).toBe(600 + 60 - 170);
  });
});
