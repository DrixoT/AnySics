import { afterEach, describe, expect, it } from "vitest";
import { newId } from "./id";

describe("newId", () => {
  afterEach(() => { delete (crypto as { randomUUID?: unknown }).randomUUID; });
  it("works where randomUUID does not exist (insecure context)", () => {
    Object.defineProperty(crypto, "randomUUID", { value: undefined, configurable: true });
    const ids = new Set(Array.from({ length: 200 }, () => newId("b")));
    expect([...ids].every((id) => /^b-[0-9a-f]{8}$/.test(id))).toBe(true);
    expect(ids.size).toBe(200);
  });
});
