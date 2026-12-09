import { describe, expect, it } from "vitest";
import { PANEL, workingDock } from "./workingDock";

describe("working panel dock", () => {
  it("docks the working panel where it covers no body, dropping the diagram only when it must", () => {
    const wide = { width: 1280, height: 800 };
    expect(workingDock([{ x: 600, y: 400, r: 40 }], wide)).toMatchObject({ x: 1280 - 16 - PANEL.width, y: 16, compact: false });
    expect(workingDock([{ x: 1100, y: 300, r: 40 }], wide)).toMatchObject({ x: 16, compact: false });
    expect(workingDock([{ x: 1100, y: 300, r: 40 }, { x: 200, y: 300, r: 40 }], wide)).toMatchObject({ x: 1280 - 16 - PANEL.width, compact: true });
  });
});
