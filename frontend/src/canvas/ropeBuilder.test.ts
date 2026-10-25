import { describe, expect, it } from "vitest";
import { nextRopePicks } from "./ropeBuilder";

describe("rope pick reducer", () => {
  it("requires a body as the first pick", () => {
    expect(nextRopePicks([], { kind: "pulley", id: "p" })).toMatchObject({ picks: [], issue: { code: "rope_unknown_ref" } });
    expect(nextRopePicks([], { kind: "body", id: "a" })).toEqual({ picks: [{ kind: "body", id: "a" }] });
  });
  it("keeps the first body when the second pick is not a pulley", () => {
    const picks = [{ kind: "body" as const, id: "a" }];
    expect(nextRopePicks(picks, { kind: "body", id: "b" })).toMatchObject({ picks, issue: { code: "rope_unknown_ref" } });
  });
  it("requires the third pick to be a different body", () => {
    const picks = [{ kind: "body" as const, id: "a" }, { kind: "pulley" as const, id: "p" }];
    expect(nextRopePicks(picks, { kind: "pulley", id: "other" })).toMatchObject({ picks, issue: { code: "rope_unknown_ref" } });
    expect(nextRopePicks(picks, { kind: "body", id: "a" })).toMatchObject({ picks, issue: { code: "rope_same_body", elementId: "a" } });
  });
  it("completes body, pulley, body and resets picks", () => {
    const first = nextRopePicks([], { kind: "body", id: "a" });
    const second = nextRopePicks(first.picks, { kind: "pulley", id: "p" });
    const third = nextRopePicks(second.picks, { kind: "body", id: "b" });
    expect(third.picks).toEqual([]);
    expect(third.rope).toMatchObject({ fromBodyId: "a", pulleyId: "p", toBodyId: "b" });
  });
});
