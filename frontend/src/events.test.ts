import { afterEach, describe, expect, it, vi } from "vitest";
import { flush, logEvent, pendingEvents } from "./events";

afterEach(() => vi.unstubAllGlobals());

describe("event flush", () => {
  it("sends the queued batch with sendBeacon", () => {
    const sendBeacon = vi.fn(() => true);
    vi.stubGlobal("navigator", { sendBeacon });
    logEvent("mode", { mode: "exercise" });
    flush();
    expect(sendBeacon).toHaveBeenCalledWith("/api/events", expect.any(Blob));
    expect(pendingEvents()).toBe(0);
  });

  it("falls back to a keepalive fetch and requeues on failure", async () => {
    vi.stubGlobal("navigator", { sendBeacon: () => false });
    const fetchMock = vi.fn(() => Promise.reject(new Error("offline")));
    vi.stubGlobal("fetch", fetchMock);
    logEvent("theme", { theme: "dark" });
    flush();
    expect(fetchMock).toHaveBeenCalledWith("/api/events", expect.objectContaining({ keepalive: true }));
    await Promise.resolve(); await Promise.resolve();
    expect(pendingEvents()).toBe(1);
  });
});
