import { afterEach, expect, it, vi } from "vitest";
import { applyTheme } from "./theme";

afterEach(() => vi.unstubAllGlobals());

it.each([
  { supported: true, reduced: false, animated: true },
  { supported: true, reduced: true, animated: false },
  { supported: false, reduced: false, animated: false },
])("applies the whole theme with transition support=$supported and reduced motion=$reduced", ({ supported, reduced, animated }) => {
  const toggle = vi.fn(), onApplied = vi.fn();
  const transition = vi.fn((update: () => void) => update());
  vi.stubGlobal("document", { documentElement: { classList: { toggle } }, startViewTransition: supported ? transition : undefined });
  vi.stubGlobal("window", { matchMedia: () => ({ matches: reduced }) });

  applyTheme("dark", onApplied);
  expect(transition).toHaveBeenCalledTimes(animated ? 1 : 0);
  expect(toggle).toHaveBeenLastCalledWith("dark", true);
  expect(onApplied).toHaveBeenCalledOnce();
  applyTheme("light", onApplied);
  expect(toggle).toHaveBeenLastCalledWith("dark", false);
});
