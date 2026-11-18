import { describe, expect, it } from "vitest";
import { ApiError, cleanKey, friendlyError } from "./api";

describe("cleanKey", () => {
  it("drops the spaces and line breaks a copy picks up, since a key has none", () => {
    expect(cleanKey("  sk-ant-api03-abc_DEF-123\n")).toBe("sk-ant-api03-abc_DEF-123");
    expect(cleanKey("sk-ant-api03-abc\n  DEF")).toBe("sk-ant-api03-abcDEF");
    expect(cleanKey("   ")).toBe("");
  });
  it("refuses a character no key has, which a request header could not carry", () => {
    expect(cleanKey("sk-ant-api03-abc…")).toBeNull();
    expect(cleanKey("“sk-ant-api03-abc”")).toBeNull();
  });
});

describe("friendlyError", () => {
  it("keeps the backend's student-facing key and upstream lines", () => {
    expect(friendlyError(new ApiError(401, "That key was rejected. Paste a key that starts with sk-ant."))).toBe("That key was rejected. Paste a key that starts with sk-ant.");
  });
  it("never shows raw server detail", () => {
    expect(friendlyError(new ApiError(500, "Internal Server Error"))).toBe("AnySics could not reach its server, so try again.");
    expect(friendlyError(new TypeError("Failed to fetch"))).toBe("AnySics could not reach its server, so try again.");
    expect(friendlyError(new ApiError(429, "rate_limit_error"))).toMatch(/busy/);
  });
  it("names what a failed check or analysis could not reach, but keeps the backend's key lines", () => {
    expect(friendlyError(new ApiError(500, "internal"), "check")).toBe("Couldn't reach the checker. Try again.");
    expect(friendlyError(new TypeError("Failed to fetch"), "check")).toBe("Couldn't reach the checker. Try again.");
    expect(friendlyError(new ApiError(502, "upstream detail"), "analyze")).toBe("Couldn't reach the AI. Try again in a moment.");
    expect(friendlyError(new TypeError("Failed to fetch"), "analyze")).toBe("Couldn't reach the AI. Try again in a moment.");
    expect(friendlyError(new ApiError(401, "That key was rejected. Paste a key that starts with sk-ant."), "analyze")).toBe("That key was rejected. Paste a key that starts with sk-ant.");
  });
  it("keeps the backend's credits line, since trying again will not help", () => {
    const credits = "Your Anthropic account is out of credits, so add some in Console under Plans & Billing.";
    expect(friendlyError(new ApiError(402, credits), "analyze")).toBe(credits);
    expect(friendlyError(new ApiError(402, credits))).toBe(credits);
  });
});
