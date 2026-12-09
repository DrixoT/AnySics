import { create } from "zustand";

export const GUIDE_SEEN_KEY = "anysics.guide.seen";

/** Where a step's card sits beside its target (above it for the describe action at the bottom); a step with no target is centred on the screen. */
export type GuideSide = "right" | "bottom" | "top";
export type GuideStep = { target: string | null; side: GuideSide; title: string; body: string };

/** The first-run walkthrough, in the order a student works: build the situation, draw its forces, then analyze. */
export const GUIDE_STEPS: GuideStep[] = [
  {
    target: null, side: "bottom", title: "Welcome to AnySics",
    body: "Build a mechanics problem as a diagram, draw its forces yourself, and let the AI solve it on the same picture.",
  },
  {
    target: 'aside[aria-label="Tools"]', side: "right", title: "1. Build the situation",
    body: "Drag a block, a surface or a pulley onto the canvas, and tie them with a rope or a spring; under them, a car, a pendulum, a seesaw, dominoes and bricks play out in Analyze. Click any element to change its mass, angle or friction: the strip under the values shows where the scene stays at rest and where it moves.",
  },
  {
    target: 'button[aria-label="Presets"]', side: "bottom", title: "Or start from a preset",
    body: "Pick a ready-made situation here, then change it as you like.",
  },
  {
    target: 'button[aria-label="Describe"]', side: "top", title: "Or describe it, or sketch it",
    body: "Type the situation as a problem states it, or press Sketch and draw it freehand right on the board, and the AI builds it where you drew it. A list shows what it assumed: click a line to check that value on the diagram.",
  },
  {
    target: '[role="radio"][aria-label="Exercise"]', side: "bottom", title: "2. Draw the forces",
    body: "In Exercise, click a block to add each force acting on it, and its acceleration a (the dashed arrow in the ring) if it speeds up or slows down, then press Check: flags mark what is missing or wrong, a flag turns into a green check as soon as you fix its arrow, and a line beside Check says what to look at next. Drag an arrowhead to aim it (it snaps straight up, down and sideways, along the slope and along a rope) and its tail to where it acts. Then give the sizes in Sizes (a in m/s²), and in Axes turn the x and y axes and mark each force's moment. Play my forces shows what your forces would do, with ΣF = ma written on your axes.",
  },
  {
    target: '[role="radio"][aria-label="Analyze"]', side: "bottom", title: "3. Let the AI solve it",
    body: "Press Analyze: the AI draws every force, compares the pull with friction and plays the motion. Click a block to see its free-body diagram and ΣF = ma.",
  },
  {
    target: 'button[aria-label="Help"]', side: "bottom", title: "Need this again?",
    body: "This button opens the guide at any time.",
  },
];

type Guide = {
  open: boolean;
  step: number;
  start: () => void;
  next: () => void;
  back: () => void;
  close: () => void;
};

function markSeen() {
  try { localStorage.setItem(GUIDE_SEEN_KEY, "1"); } catch { /* storage can be unavailable */ }
}

export function guideSeen() {
  try { return localStorage.getItem(GUIDE_SEEN_KEY) !== null; } catch { return true; }
}

export const useGuide = create<Guide>((set, get) => ({
  open: false,
  step: 0,
  start: () => set({ open: true, step: 0 }),
  next: () => {
    const { step } = get();
    if (step >= GUIDE_STEPS.length - 1) { markSeen(); set({ open: false, step: 0 }); return; }
    set({ step: step + 1 });
  },
  back: () => set(({ step }) => ({ step: Math.max(0, step - 1) })),
  close: () => { markSeen(); set({ open: false, step: 0 }); },
}));

type Rect = { left: number; top: number; width: number; height: number };
export const GUIDE_CARD_WIDTH = 340;
const MARGIN = 16;

/**
 * Where the card goes: beside its target (to the right of the rail, under a top bar control), kept on screen; centred
 * when the step has no target or the target is not visible (the rail is folded away outside Build).
 */
export function placeCard(target: Rect | null, side: GuideSide, card: { width: number; height: number }, view: { width: number; height: number }) {
  const clampX = (x: number) => Math.max(MARGIN, Math.min(view.width - card.width - MARGIN, x));
  const clampY = (y: number) => Math.max(MARGIN, Math.min(view.height - card.height - MARGIN, y));
  if (!target || target.width < 2 || target.height < 2) return { left: clampX((view.width - card.width) / 2), top: clampY((view.height - card.height) / 2) };
  if (side === "right") return { left: clampX(target.left + target.width + MARGIN), top: clampY(target.top + 8) };
  if (side === "top") return { left: clampX(target.left + target.width / 2 - card.width / 2), top: clampY(target.top - card.height - 12) };
  return { left: clampX(target.left + target.width / 2 - card.width / 2), top: clampY(target.top + target.height + 12) };
}
