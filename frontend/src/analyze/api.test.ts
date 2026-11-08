import { describe, expect, it } from "vitest";
import { ApiError, friendlyError } from "./api";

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
});
