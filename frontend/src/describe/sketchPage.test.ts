import { beforeEach, describe as group, expect, it, vi } from "vitest";
import { describe as describeApi, type Described } from "../analyze/api";
import { presets } from "../scene/presets";
import { undo as undoBoard, useHistory } from "../scene/history";
import { useSceneStore } from "../scene/store";
import { sendDrawing, useDescribe } from "./describe";
import { MAX_IMAGE_SIDE, thin, toDrawing, useSketchPad } from "./sketchPage";

vi.mock("../analyze/api", async (original) => ({ ...await original<typeof import("../analyze/api")>(), describe: vi.fn() }));

/** A stand-in canvas: records its size and what was painted, and gives a fixed data URL. */
function fakeCanvas() {
  const calls: string[] = [];
  const context = new Proxy({}, { get: (_, name) => name === "measureText" ? () => ({ width: 10 }) : (...args: unknown[]) => { calls.push(`${String(name)}(${args.join(",")})`); } });
  const canvas = { width: 0, height: 0, getContext: () => context, toDataURL: () => "data:image/png;base64,AAAA", calls };
  return canvas;
}

beforeEach(() => {
  useSketchPad.setState({ strokes: [], labels: [], order: [], caption: "" });
});

group("sketch pad page", () => {
  it("thins a stroke to points at least 2 px apart and keeps its ends", () => {
    expect(thin([[0, 0], [0.5, 0], [1, 0], [3, 0], [3.4, 0]])).toEqual([[0, 0], [3, 0], [3.4, 0]]);
  });

  it("undoes strokes and labels in the order they were put down, and ignores empty ones", () => {
    const pad = useSketchPad.getState();
    pad.addStroke([[0, 0], [10, 10]]);
    pad.addLabel({ x: 5, y: 5, text: " 2 kg " });
    pad.addLabel({ x: 5, y: 5, text: "  " });
    pad.addStroke([[1, 1]]);
    pad.addStroke([[20, 20], [30, 30]]);
    expect(useSketchPad.getState().labels).toEqual([{ x: 5, y: 5, text: "2 kg" }]);
    useSketchPad.getState().undo();
    expect(useSketchPad.getState().strokes).toHaveLength(1);
    useSketchPad.getState().undo();
    expect(useSketchPad.getState().labels).toHaveLength(0);
    useSketchPad.getState().undo();
    useSketchPad.getState().undo();
    expect(useSketchPad.getState()).toMatchObject({ strokes: [], labels: [], order: [] });
  });

  it("crops the image to the drawing with a margin, black on white, and moves the strokes and labels with it", () => {
    const canvas = fakeCanvas();
    const drawing = toDrawing([[[100, 200], [300, 260]]], [{ x: 150, y: 150, text: "2 kg" }], () => 40, () => canvas as unknown as HTMLCanvasElement);
    expect(drawing.image).toBe("data:image/png;base64,AAAA");
    expect([canvas.width, canvas.height]).toEqual([248, 167]);
    expect(drawing.strokes).toEqual([[[24, 83], [224, 143]]]);
    expect(drawing.labels).toEqual([{ x: 74, y: 33, text: "2 kg" }]);
    expect(canvas.calls[0]).toBe("fillRect(0,0,248,167)");
  });

  it("scales a large drawing down to the image size the AI reads", () => {
    const canvas = fakeCanvas();
    toDrawing([[[0, 0], [4000, 1000]]], [], () => 0, () => canvas as unknown as HTMLCanvasElement);
    expect(Math.max(canvas.width, canvas.height)).toBe(MAX_IMAGE_SIDE);
  });
});

group("sending a drawing", () => {
  const drawn = structuredClone(presets[0]);
  const answer = (patch: Partial<Described> = {}): Described => ({ drawable: true, reason: null, scene: drawn, startsFrom: "nothing", notes: [], ...patch });
  const drawing = { image: "data:image/png;base64,AAAA", strokes: [[[0, 0], [10, 10]]], labels: [] };

  beforeEach(() => {
    vi.mocked(describeApi).mockReset();
    useSceneStore.getState().loadScene(structuredClone(presets[2]));
    useHistory.setState({ build: [], buildFuture: [], exercise: [], exerciseFuture: [] });
    useDescribe.setState({ open: false, sketching: true, text: "", status: "idle", error: "", notes: [], notesScene: null, notesEpoch: null, dismissed: false });
  });

  it("sends the drawing and caption without the board, then puts the result on the board as one undo step", async () => {
    const before = useSceneStore.getState().scene;
    vi.mocked(describeApi).mockResolvedValue(answer());
    await sendDrawing(drawing, " A is 2 kg ");
    const [text, board, , sent] = vi.mocked(describeApi).mock.calls[0];
    expect([text, board, sent]).toEqual(["A is 2 kg", null, drawing]);
    expect(useSceneStore.getState().scene).toEqual(drawn);
    expect(useDescribe.getState()).toMatchObject({ sketching: false, status: "idle" });
    undoBoard("build");
    expect(useSceneStore.getState().scene).toEqual(before);
  });

  it("keeps the pad open and says why when the drawing could not be read", async () => {
    vi.mocked(describeApi).mockResolvedValue(answer({ drawable: false, scene: null, reason: "AnySics couldn't find a block in the drawing." }));
    await sendDrawing(drawing, "");
    expect(useDescribe.getState()).toMatchObject({ sketching: true, status: "error", error: "AnySics couldn't find a block in the drawing." });
  });

  it("opening the pad closes the describe box, and the other way round", () => {
    useDescribe.getState().setOpen(true);
    expect(useDescribe.getState()).toMatchObject({ open: true, sketching: false });
    useDescribe.getState().setSketching(true);
    expect(useDescribe.getState()).toMatchObject({ open: false, sketching: true });
  });
});
