import { describe, expect, it } from "vitest";
import { presets } from "../scene/presets";
import { validRopePick, nextRopePicks } from "./ropeBuilder";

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

it("highlights only valid next rope picks, including the final scene validation", () => {
  const scene = { ...presets[2], ropes: [] }, body = { kind: "body" as const, id: scene.bodies[0].id }, pulley = { kind: "pulley" as const, id: scene.pulleys[0].id }, other = { kind: "body" as const, id: scene.bodies[1].id };
  expect(validRopePick(scene, [], body)).toBe(true);
  expect(validRopePick(scene, [], pulley)).toBe(false);
  expect(validRopePick(scene, [body], pulley)).toBe(true);
  expect(validRopePick(scene, [body, pulley], body)).toBe(false);
  expect(validRopePick(scene, [body, pulley], other)).toBe(true);
  expect(validRopePick({ ...scene, bodies: scene.bodies.map((body) => ({ ...body, surfaceId: scene.surfaces[0].id })) }, [body, pulley], other)).toBe(false);
  expect(validRopePick(presets[2], [], body)).toBe(false);
});
