import { create } from "zustand";

/** The backend's line when a request reaches it with no key at all (none pasted, none on the server). */
export const NO_KEY_DETAIL = "Add your Anthropic key to continue.";

/**
 * The API key is asked for only when the AI is needed. Build and Exercise never need it (Check's findings come from
 * the solver, and its hints fall back to the written ones), so the app opens straight onto the canvas. Analyze runs
 * at once; when the backend answers 401 (no key anywhere, or a key Anthropic refused), the key dialog opens and the
 * same action runs again once a key is accepted.
 */
type KeyAccess = {
  open: boolean;
  /** A refused key's line to show in place of the dialog's explanation; empty when no key was given at all. */
  reason: string;
  /** What to run once a key is accepted; dropped when the dialog is dismissed. */
  pending: (() => void) | null;
  ask: (then?: () => void, reason?: string) => void;
  accepted: () => void;
  dismiss: () => void;
};

export const useKeyAccess = create<KeyAccess>((set, get) => ({
  open: false,
  reason: "",
  pending: null,
  ask: (then, reason = "") => set({ open: true, pending: then ?? null, reason: reason === NO_KEY_DETAIL ? "" : reason }),
  accepted: () => {
    const { pending } = get();
    set({ open: false, pending: null, reason: "" });
    pending?.();
  },
  dismiss: () => set({ open: false, pending: null, reason: "" }),
}));
