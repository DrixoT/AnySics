import { beforeEach, describe, expect, it, vi } from "vitest";
import { NO_KEY_DETAIL, useKeyAccess } from "./keyAccess";

describe("key on demand", () => {
  beforeEach(() => useKeyAccess.getState().dismiss());

  it("is closed until something asks for a key", () => {
    expect(useKeyAccess.getState().open).toBe(false);
  });

  it("runs the waiting action once, after a key is accepted", () => {
    const analyze = vi.fn();
    useKeyAccess.getState().ask(analyze, NO_KEY_DETAIL);
    expect(useKeyAccess.getState()).toMatchObject({ open: true, reason: "" });
    expect(analyze).not.toHaveBeenCalled();
    useKeyAccess.getState().accepted();
    expect(analyze).toHaveBeenCalledTimes(1);
    expect(useKeyAccess.getState().open).toBe(false);
    useKeyAccess.getState().accepted();
    expect(analyze).toHaveBeenCalledTimes(1);
  });

  it("drops the waiting action when the dialog is dismissed", () => {
    const analyze = vi.fn();
    useKeyAccess.getState().ask(analyze);
    useKeyAccess.getState().dismiss();
    useKeyAccess.getState().accepted();
    expect(analyze).not.toHaveBeenCalled();
  });

  it("shows why a refused key was refused, but not the plain no-key line", () => {
    useKeyAccess.getState().ask(undefined, "Anthropic didn't accept that key, so copy it again in full or make a new one in Console.");
    expect(useKeyAccess.getState().reason).toMatch(/didn't accept/);
    useKeyAccess.getState().ask(undefined, NO_KEY_DETAIL);
    expect(useKeyAccess.getState().reason).toBe("");
  });
});
