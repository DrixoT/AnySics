import { beforeEach, describe, expect, it } from "vitest";
import { GUIDE_CARD_WIDTH, GUIDE_SEEN_KEY, GUIDE_STEPS, guideSeen, placeCard, useGuide } from "./guide";

const view = { width: 1280, height: 800 }, card = { width: GUIDE_CARD_WIDTH, height: 180 };

// The tests run in node, which has no browser storage: a small in-memory stand-in.
const memory = new Map<string, string>();
globalThis.localStorage = {
  getItem: (key: string) => memory.get(key) ?? null,
  setItem: (key: string, value: string) => { memory.set(key, String(value)); },
  removeItem: (key: string) => { memory.delete(key); },
  clear: () => memory.clear(),
  key: (index: number) => [...memory.keys()][index] ?? null,
  get length() { return memory.size; },
} as Storage;

describe("first-run guide", () => {
  beforeEach(() => { localStorage.clear(); useGuide.setState({ open: false, step: 0 }); });

  it("walks build, exercise and analyze in that order and ends on the help button", () => {
    const titles = GUIDE_STEPS.map((step) => step.title).join(" | ");
    expect(titles.indexOf("Build")).toBeLessThan(titles.indexOf("Draw the forces"));
    expect(titles.indexOf("Draw the forces")).toBeLessThan(titles.indexOf("Let the AI solve it"));
    expect(GUIDE_STEPS.at(-1)?.target).toBe('button[aria-label="Help"]');
  });

  it("is remembered as seen once closed or finished, not before", () => {
    expect(guideSeen()).toBe(false);
    useGuide.getState().start();
    useGuide.getState().next();
    expect(useGuide.getState()).toMatchObject({ open: true, step: 1 });
    expect(guideSeen()).toBe(false);
    useGuide.getState().close();
    expect(useGuide.getState().open).toBe(false);
    expect(localStorage.getItem(GUIDE_SEEN_KEY)).toBe("1");
  });

  it("closes after the last step and never steps before the first", () => {
    useGuide.getState().start();
    useGuide.getState().back();
    expect(useGuide.getState().step).toBe(0);
    for (let i = 0; i < GUIDE_STEPS.length; i++) useGuide.getState().next();
    expect(useGuide.getState().open).toBe(false);
    expect(guideSeen()).toBe(true);
  });

  it("puts the card beside its target and keeps it on screen", () => {
    const rail = { left: 0, top: 56, width: 72, height: 744 };
    expect(placeCard(rail, "right", card, view)).toEqual({ left: 88, top: 64 });
    const help = { left: 1230, top: 6, width: 44, height: 44 };
    const placed = placeCard(help, "bottom", card, view);
    expect(placed.left + card.width).toBeLessThanOrEqual(view.width - 16);
    expect(placed.top).toBe(62);
  });

  it("centres the card when the target is missing or folded away", () => {
    const centred = { left: (view.width - card.width) / 2, top: (view.height - card.height) / 2 };
    expect(placeCard(null, "right", card, view)).toEqual(centred);
    expect(placeCard({ left: 0, top: 56, width: 0, height: 744 }, "right", card, view)).toEqual(centred);
  });
});
