import { expect, test, type Page } from "@playwright/test";

// "+a": the badge on the flag for a block's missing acceleration (a missing force's badge is a count, "+1").
const allowedNotation = new Set(["m", "M", "θ", "μ", "μs", "μk", "g", "F", "N", "f", "T", "a", "+a", "mg", "F∥", "μsN", "=", "t", "x", "y", "v", "k", "Fs", "vx", "vy", "L", "d", "n", "V", "ρ", "Fb", "Fd"]);
const allowedUnits = new Set(["kg", "N", "m/s²", "°", "s", "m", "m/s", "N/m", "L", "kg/m³"]);
// The names painted under the tool glyphs (the last one the fluid the scene is in, and the fluids in its list) and beside the mode
// glyphs, the Describe and Sketch buttons in Build, and the Play my forces button and the three steps in Exercise.
const allowedLabels = new Set(["Block", "Surface", "Pulley", "Rope", "Spring", "Push", "Car", "Pendulum", "Seesaw", "Dominoes", "Bricks", "Vacuum", "Air", "Water", "Oil", "Honey", "Build", "Exercise", "Analyze", "Describe", "Sketch", "Play", "my", "forces", "Forces", "Sizes", "Axes"]);

async function assertTextCensus(page: Page) {
  const census = await page.evaluate(() => {
    // Screen-reader-only summaries are not painted text.
    // Screen-reader-only summaries are not painted text, and a one-time coach note ([data-coach]) is not a feedback line.
    const hidden = ['[aria-label="Analysis result"]', '[aria-label="Check result"]', "[data-coach]"].map((selector) => document.querySelector<HTMLElement>(selector)?.innerText ?? "");
    const text = hidden.reduce((all, part) => part ? all.replace(part, " ") : all, document.body.innerText);
    const feedback = [...document.querySelectorAll<HTMLElement>('[role="status"]:not([aria-label="Analysis result"]):not([aria-label="Check result"]), [data-feedback]')]
      .filter((element) => element.innerText.trim())
      .map((element) => element.innerText.trim());
    return { text, feedback };
  });
  expect(census.feedback.length).toBeLessThanOrEqual(1);
  let remainder = census.text;
  for (const line of census.feedback) remainder = remainder.replace(line, " ");
  for (const token of remainder.split(/\s+/).filter(Boolean)) {
    expect(token === "AnySics" || allowedNotation.has(token) || allowedUnits.has(token) || allowedLabels.has(token) || /^[-+]?\d+(?:\.\d+)?°?$/.test(token), `Unexpected painted text: ${token}`).toBeTruthy();
  }
}

test("key on demand, analyze, and exercise smoke", async ({ page, request }) => {
  const eventCount = async () => (await (await request.get("/api/events/count")).json()).count as number;
  const before = await eventCount();
  await page.goto("/");
  await page.evaluate(() => localStorage.clear());
  await page.reload();

  // A first visit opens the guide; it walks through its steps and stays closed afterwards.
  const guide = page.getByRole("dialog");
  await expect(guide).toContainText("Welcome to AnySics");
  for (const title of ["Build the situation", "Or start from a preset", "Or describe it, or sketch it", "Draw the forces", "Let the AI solve it", "Need this again?"]) {
    await guide.getByRole("button", { name: "Next" }).click();
    await expect(guide).toContainText(title);
  }
  await guide.getByRole("button", { name: "Done" }).click();
  // No key yet: the app opens straight onto the canvas, and nothing asks for one before Analyze.
  await expect(page.getByRole("dialog")).toHaveCount(0);
  await page.reload();
  await expect(page.getByRole("dialog")).toHaveCount(0);
  await assertTextCensus(page);

  await page.getByRole("button", { name: "Presets" }).click();
  await page.getByRole("button", { name: "Preset 3" }).click();
  // Build: the selected block's regime strip, from the solver. Block B's weight holds block A still between two masses.
  const hangingBlock = page.locator('#stage-host .canvas-element-button[aria-label="Block B"]');
  await hangingBlock.focus();
  await hangingBlock.press("Enter");
  await expect(page.getByRole("group", { name: /^Regime strip, m: moves up from .* then at rest up to .* then moves down/ })).toBeVisible({ timeout: 8000 });
  await page.keyboard.press("Escape");
  await page.getByRole("radio", { name: "Analyze" }).click();
  // A backend without a key answers Analyze with 401 (stub mode never does, so a route plays that part): the key
  // dialog opens, and the same Analyze runs on its own once a key is accepted.
  await page.route("**/api/analyze", (route) => route.fulfill({ status: 401, contentType: "application/json", body: JSON.stringify({ detail: "Add your Anthropic key to continue." }) }), { times: 1 });
  await page.getByRole("button", { name: "Analyze" }).click();
  await expect(page.getByRole("dialog")).toContainText("they need an Anthropic API key");
  await page.getByRole("textbox", { name: "Anthropic API key" }).fill("sk-ant-test");
  await page.getByRole("button", { name: "Continue" }).click();
  await expect(page.getByRole("dialog")).toHaveCount(0);
  await page.getByRole("button", { name: "Replay" }).waitFor();
  await expect(page.getByRole("status", { name: "Analysis result" })).toContainText(/a\s+\d+(?:\.\d+)?\s+m\/s²/);
  await expect(page.locator("[data-feedback]")).toBeVisible();
  await assertTextCensus(page);

  // A block's free-body view: its forces along and across the slope, and ΣF = m·a with the answer's numbers.
  await expect(page.getByRole("note")).toContainText("free-body diagram");
  const blockOnSlope = page.getByRole("button", { name: "Block A", exact: true });
  await blockOnSlope.focus();
  await blockOnSlope.press("Enter");
  const freeBody = page.getByRole("region", { name: "Free-body diagram of block A" });
  await expect(freeBody).toContainText("ΣF∥ = T − mg sin θ − f = m·a");
  await expect(freeBody).toContainText("ΣF⊥ = N − mg cos θ = 0");
  await expect(freeBody.getByLabel("adds up")).toHaveCount(2);
  await page.keyboard.press("Escape");
  await expect(freeBody).toHaveCount(0);
  await expect(page.getByRole("note")).toHaveCount(0);

  // Time scrubber: dragging the thumb to the middle pauses at t, the v label reads a·t, and both graph cursors follow.
  const slider = page.getByRole("slider", { name: "Time" });
  await expect(slider).toBeVisible();
  const end = Number(await slider.getAttribute("aria-valuemax"));
  expect(end).toBeGreaterThan(0);
  expect(Number(await slider.getAttribute("aria-valuenow"))).toBeCloseTo(end, 2); // playback carried the thumb to the end
  const rail = await slider.evaluate((element) => { const track = element.parentElement!.getBoundingClientRect(), thumb = element.getBoundingClientRect(); return { left: track.left + thumb.width / 2, right: track.right - thumb.width / 2, y: track.top + track.height / 2, x: thumb.left + thumb.width / 2 }; });
  await page.mouse.move(rail.x, rail.y);
  await page.mouse.down();
  await page.mouse.move((rail.left + rail.right) / 2, rail.y, { steps: 8 });
  await page.mouse.up();
  const t = Number(await slider.getAttribute("aria-valuenow"));
  expect(t).toBeCloseTo(end / 2, 1);
  await expect(slider).toHaveAttribute("aria-valuetext", /^t = [\d.]+ s, x = [\d.]+ m, v = [\d.]+ m\/s$/);
  const a = Number((await page.getByRole("status", { name: "Analysis result" }).innerText()).match(/a\s+([\d.]+)/)![1]);
  const speeds = await page.evaluate(() => (window as unknown as { Konva: { stages: { find: (selector: string) => { text: () => string }[] }[] } }).Konva.stages[0].find("Text").map((node) => node.text()).filter((text) => text.startsWith("v = ")));
  expect(speeds).toHaveLength(1); // one badge speaks for both linked bodies
  for (const speed of speeds) expect(Math.abs(Number(speed.split(" ")[2]) - a * t)).toBeLessThan(0.02);
  const cursors = await page.locator(".analyze-graphs circle[r='4.5']").evaluateAll((circles) => circles.map((circle) => circle.getAttribute("cx")));
  expect(cursors).toHaveLength(2);
  expect(cursors[0]).toBe(cursors[1]);
  // Dragging on a plot scrubs the same t.
  const card = (await page.locator(".analyze-graphs").boundingBox())!;
  await page.mouse.move(card.x + card.width - 30, card.y + 60);
  await page.mouse.down();
  await page.mouse.move(card.x + 50, card.y + 60, { steps: 6 });
  await page.mouse.up();
  expect(Number(await slider.getAttribute("aria-valuenow"))).toBeLessThan(t);
  await slider.focus();
  await page.keyboard.press("End");
  await expect(slider).toHaveAttribute("aria-valuenow", String(end));
  await assertTextCensus(page);

  // After a resize the run follows the new layout: the last step of the track still moves the bodies.
  const blocks = () => page.evaluate(() => (window as unknown as { Konva: { stages: { find: (selector: string) => { width: () => number; height: () => number; dash: () => number[] | undefined; getClientRect: () => { x: number; y: number } }[] }[] } }).Konva.stages[0].find("Rect")
    .filter((rect) => rect.width() === 56 && rect.height() === 56 && !rect.dash()?.length).map((rect) => rect.getClientRect()));
  await page.setViewportSize({ width: 1000, height: 700 });
  await page.waitForTimeout(800);
  await slider.focus();
  await page.keyboard.press("End");
  const last = await blocks();
  await page.keyboard.press("ArrowLeft");
  const previous = await blocks();
  expect(last.some((rect, index) => Math.hypot(rect.x - previous[index].x, rect.y - previous[index].y) > 0.5)).toBe(true);
  await page.setViewportSize({ width: 1280, height: 720 });
  await page.waitForTimeout(600);

  // Held part way, the primary action plays on; at the end it replays.
  await expect(page.getByRole("button", { name: "Play", exact: true })).toBeVisible();
  await slider.focus();
  await page.keyboard.press("End");
  // A resize during playback: the run follows the new layout and ends with the thumb at the end of the new track.
  await page.getByRole("button", { name: "Replay" }).click();
  await page.waitForTimeout(1300);
  await page.setViewportSize({ width: 1000, height: 700 });
  await page.getByRole("button", { name: "Replay" }).waitFor({ timeout: 5000 });
  await expect(slider).toHaveAttribute("aria-valuenow", (await slider.getAttribute("aria-valuemax"))!);
  await page.setViewportSize({ width: 1280, height: 720 });
  await page.waitForTimeout(500);

  // Reduced motion switched on mid-run holds the answer; Play then steps to the next equal-time instant, without animating.
  await page.getByRole("button", { name: "Replay" }).click();
  await page.waitForTimeout(1300);
  await page.emulateMedia({ reducedMotion: "reduce" });
  const play = page.getByRole("button", { name: "Play", exact: true });
  await expect(play).toBeVisible();
  const held = Number(await slider.getAttribute("aria-valuenow")), runEnd = Number(await slider.getAttribute("aria-valuemax"));
  await page.waitForTimeout(300);
  expect(Number(await slider.getAttribute("aria-valuenow"))).toBe(held);
  await play.click();
  const instants = Array.from({ length: 8 }, (_, step) => Math.round((step + 1) / 8 * runEnd * 100) / 100);
  await expect(slider).toHaveAttribute("aria-valuenow", String(instants.find((instant) => instant > held + 1e-9) ?? runEnd));
  await page.emulateMedia({ reducedMotion: "no-preference" });

  await page.getByRole("radio", { name: "Exercise" }).click();
  const blockA = page.getByRole("button", { name: "Block A", exact: true });
  await blockA.focus();
  await blockA.press("Enter");
  await page.getByRole("button", { name: "Force of motion" }).click();
  await page.keyboard.press("Escape");
  await page.getByRole("button", { name: "Check" }).click();
  await expect(page.getByRole("button", { name: /^Flag: Force of motion/ })).toHaveCount(1);
  await assertTextCensus(page);

  // Play my forces: the student's forces play on their own block, the flags wait, and one line compares the motions.
  await page.getByRole("button", { name: "Play my forces" }).click();
  await expect(page.getByRole("button", { name: /^Flag:/ })).toHaveCount(0);
  await expect(page.getByRole("status", { name: "Play result" })).toContainText("Your forces", { timeout: 5000 });
  await page.getByRole("button", { name: "Close the play" }).click();
  await expect(page.getByRole("status", { name: "Play result" })).toHaveCount(0);
  await expect(page.getByRole("button", { name: /^Flag: Force of motion/ })).toHaveCount(1);

  await expect.poll(eventCount, { timeout: 6000 }).toBeGreaterThan(before);
});

/** The selected student arrow's start and tip, in page px, read off the Konva stage. */
async function selectedArrow(page: Page) {
  return page.evaluate(() => {
    type Node = { getClassName: () => string; draggable: () => boolean; radius?: () => number; strokeWidth?: () => number; points?: () => number[]; getParent: () => { getChildren: () => Node[] }; getAbsoluteTransform: () => { point: (p: { x: number; y: number }) => { x: number; y: number } } };
    const stage = (window as unknown as { Konva: { stages: { find: (s: string) => Node[]; container: () => HTMLElement }[] } }).Konva.stages[0];
    const rect = stage.container().getBoundingClientRect();
    const handle = stage.find("Circle").find((node) => node.draggable() && node.radius?.() === 22);
    const shaft = handle?.getParent().getChildren().find((node) => node.getClassName() === "Line" && node.strokeWidth?.() === 3);
    const points = shaft?.points?.();
    if (!handle || !shaft || !points) return null;
    const at = (x: number, y: number) => { const point = shaft.getAbsoluteTransform().point({ x, y }); return { x: rect.left + point.x, y: rect.top + point.y }; };
    return { start: at(points[0], points[1]), tip: at(points[2], points[3]) };
  });
}

/**
 * Drags the selected arrow's head round its start to `angleDeg` (counter-clockwise from the right, y up). The start
 * slides round the body's edge as the arrow turns, so the pointer is set again from where the start has moved to.
 */
async function aimTo(page: Page, angleDeg: number) {
  const first = await selectedArrow(page);
  if (!first) throw new Error("no selected arrow");
  const reach = Math.hypot(first.tip.x - first.start.x, first.tip.y - first.start.y), rad = angleDeg * Math.PI / 180;
  await page.mouse.move(first.tip.x, first.tip.y);
  await page.mouse.down();
  for (let pass = 0; pass < 4; pass++) {
    const arrow = await selectedArrow(page);
    if (!arrow) throw new Error("the arrow went away mid-drag");
    await page.mouse.move(arrow.start.x + Math.cos(rad) * reach, arrow.start.y - Math.sin(rad) * reach, { steps: 6 });
  }
  await page.mouse.up();
}

test("aim: an arrow snaps to the scene's lines, a check gives one line of advice, and the working takes the slope's axes", async ({ page }) => {
  await page.goto("/");
  // The one-time coach lines are done, so the check's own advice line shows.
  await page.evaluate(() => { localStorage.clear(); localStorage.setItem("anysics.guide.seen", "1"); localStorage.setItem("anysics.coach", JSON.stringify({ added: true, aimed: true, agent: true, checked: true, flagged: true })); });
  await page.reload();
  await page.getByRole("button", { name: "Presets" }).click();
  await page.getByRole("button", { name: "Preset 2", exact: true }).click();
  await page.getByRole("radio", { name: "Exercise" }).click();
  // No x and y axes sit beside the blocks any more.
  await expect(page.getByRole("button", { name: /^Axes of/ })).toHaveCount(0);

  const blockA = page.locator('#stage-host .canvas-element-button[aria-label="Block A"]');
  await blockA.focus();
  await blockA.press("Enter");
  await page.getByRole("button", { name: "Normal force", exact: true }).click();
  await page.locator('[data-agent-choice][aria-label="Surface"]').click();
  await page.getByRole("button", { name: /^Normal force, / }).focus();
  // Dropped within 10° of the line straight out of the 30° slope (Check's own tolerance), the arrow lands on it; between two lines, it stays put.
  await aimTo(page, 116);
  await expect(page.getByRole("button", { name: /^Normal force, / })).toHaveAccessibleName("Normal force, 120°");
  await aimTo(page, 86);
  await expect(page.getByRole("button", { name: /^Normal force, / })).toHaveAccessibleName("Normal force, 90°");
  await aimTo(page, 60);
  await expect(page.getByRole("button", { name: /^Normal force, / })).toHaveAccessibleName("Normal force, 60°");
  // One drag is one undo step.
  await page.getByRole("button", { name: "Undo" }).click();
  await expect(page.getByRole("button", { name: /^Normal force, / })).toHaveAccessibleName("Normal force, 90°");
  await page.getByRole("button", { name: /^Normal force, / }).focus();
  await aimTo(page, 123);
  await expect(page.getByRole("button", { name: /^Normal force, / })).toHaveAccessibleName("Normal force, 120°");

  // A check gives one line of advice beside it: the weight, the most basic force, is still missing.
  await page.keyboard.press("Escape");
  await page.getByRole("button", { name: "Check" }).click();
  const advice = page.locator("[data-feedback]");
  await expect(advice).toHaveText("Start with the force every object with mass feels, then look at what touches block A.");
  await assertTextCensus(page);
  // An open flag takes the line's place, and the advice comes back once it closes.
  await page.getByRole("button", { name: /forces? missing on this block$/ }).click();
  await expect(advice).toHaveCount(1);
  await expect(advice).not.toContainText("Start with the force");
  await page.keyboard.press("Escape");
  await expect(advice).toHaveText("Start with the force every object with mass feels, then look at what touches block A.");

  // One more force, played: block A rests on the slope, so its working is written on axes along it.
  await blockA.focus();
  await blockA.press("Enter");
  await page.getByRole("button", { name: "Weight", exact: true }).click();
  await page.locator('[data-agent-choice][aria-label="Earth"]').click();
  await page.getByRole("button", { name: /^Weight, / }).focus();
  for (let step = 0; step < 27; step++) await page.keyboard.press("ArrowRight");
  await expect(page.getByRole("button", { name: /^Weight, / })).toHaveAccessibleName("Weight, 270°");
  await page.getByRole("button", { name: "Play my forces" }).click();
  const working = page.getByRole("region", { name: "Working of block A" });
  await expect(working).toContainText("ΣFx =", { timeout: 8000 });
  await expect(working).toContainText("ΣFy =");
  await expect(working).toContainText(/mg sin|mg cos/);
  await expect(page.getByRole("status", { name: "Play result" })).toContainText("Your forces");
});

test("after a check, a flag never takes the tap meant for the force ring or for who exerts a force", async ({ page }) => {
  await page.goto("/");
  await page.evaluate(() => { localStorage.clear(); localStorage.setItem("anysics.guide.seen", "1"); });
  await page.reload();
  await page.getByRole("button", { name: "Presets" }).click();
  await page.getByRole("button", { name: "Preset 3", exact: true }).click();
  await page.getByRole("radio", { name: "Exercise" }).click();
  const block = (label: string) => page.locator(`#stage-host .canvas-element-button[aria-label="Block ${label}"]`);
  // What a real tap at the centre of each of these buttons lands on.
  const covered = (selector: string) => page.evaluate((query) => [...document.querySelectorAll<HTMLElement>(query)].flatMap((button) => {
    const box = button.getBoundingClientRect(), top = document.elementFromPoint(box.left + box.width / 2, box.top + box.height / 2)?.closest("button");
    return top === button ? [] : [`${button.getAttribute("aria-label")} is under ${top?.getAttribute("aria-label") ?? "something else"}`];
  }), selector);
  // Four forces at their first aim on block A, none on block B: the check flags all four and block B's missing forces.
  for (const name of ["Weight", "Normal force", "Friction", "Tension"]) {
    await block("A").focus();
    await block("A").press("Enter");
    await page.getByRole("button", { name, exact: true }).click();
    await page.keyboard.press("Escape");
  }
  await page.getByRole("button", { name: "Check" }).click();
  await expect(page.getByRole("button", { name: "2 forces missing on this block" })).toBeVisible();
  // The flag over block B sits where the ring's Weight button opens: the ring's buttons take the tap.
  await block("B").focus();
  await block("B").press("Enter");
  await expect(page.getByRole("group", { name: "Forces" })).toBeVisible();
  // (Polled: the ring's buttons fly out from its centre first.)
  await expect.poll(() => covered("[data-force-ring] button")).toEqual([]);
  await page.keyboard.press("Escape");
  // A flagged arrow's own choices open among the flags beside it.
  await page.getByRole("button", { name: /^Weight, / }).focus();
  await expect(page.locator("[data-agent-choice]")).toHaveCount(4);
  await expect.poll(() => covered("[data-agent-choice]")).toEqual([]);
  await page.keyboard.press("Escape");
  await block("B").focus();
  await block("B").press("Enter");
  await expect.poll(() => covered("[data-force-ring] button")).toEqual([]);
  await page.getByRole("button", { name: "Weight", exact: true }).click();
  await expect(page.getByRole("button", { name: /^Weight, / })).toHaveCount(2);
});

test("spring: stretch, Fs in exercise, and a decaying swing in analyze", async ({ page }) => {
  await page.goto("/");
  await page.evaluate(() => { localStorage.clear(); localStorage.setItem("anysics.key", "sk-ant-test"); localStorage.setItem("anysics.guide.seen", "1"); });
  await page.reload();
  await page.getByRole("button", { name: "Presets" }).click();
  await page.getByRole("button", { name: "Preset 7" }).click();
  // Build: the spring's own scrubber sets k, and the stretch reads x by its tick.
  await page.locator('.canvas-element-button[aria-label^="Spring,"]').focus();
  await expect(page.getByRole("button", { name: "Spring constant in newtons per metre" })).toContainText("10");
  await expect(page.getByLabel("Massless")).toHaveCount(1);
  await assertTextCensus(page);

  // Exercise: the ring always offers Fs (and a, last); a spring force drawn the wrong way is flagged.
  await page.getByRole("radio", { name: "Exercise" }).click();
  const block = page.getByRole("button", { name: "Block A", exact: true });
  await block.focus();
  await block.press("Enter");
  await expect(page.locator("[data-force-ring] button")).toHaveCount(9);
  await page.getByRole("button", { name: "Spring force" }).click();
  await page.locator('button[title="Spring"]').click();
  await page.getByRole("button", { name: "Check" }).click();
  await expect(page.getByRole("button", { name: /^Flag: Spring force/ })).toHaveCount(1);
  await assertTextCensus(page);

  // Analyze: the block swings and comes to rest; the time track ends with it still.
  await page.getByRole("radio", { name: "Analyze" }).click();
  await page.getByRole("button", { name: "Analyze" }).click();
  const time = page.getByRole("slider", { name: "Time" });
  await expect(time).toHaveAttribute("aria-valuemax", "4.97");
  await time.focus();
  await page.keyboard.press("End");
  await expect(time).toHaveAttribute("aria-valuetext", /v = -?0\.00 m\/s/);
  await assertTextCensus(page);

  // Held at rest on the incline: nothing moves, so there is no time track.
  await page.getByRole("button", { name: "Presets" }).click();
  await page.getByRole("button", { name: "Preset 8" }).click();
  await page.getByRole("button", { name: "Analyze" }).click();
  await expect(page.getByRole("button", { name: "Replay" })).toBeVisible();
  await expect(page.getByRole("slider", { name: "Time" })).toHaveCount(0);
});

test("keyboard only: attach a spring, hear its stretch, undo it", async ({ page }) => {
  await page.goto("/");
  await page.evaluate(() => { localStorage.clear(); localStorage.setItem("anysics.key", "sk-ant-test"); localStorage.setItem("anysics.guide.seen", "1"); });
  await page.reload();
  await page.getByRole("button", { name: "Presets" }).click();
  await page.getByRole("button", { name: "Preset 6" }).click();
  await page.keyboard.press("Escape");
  // Arm the spring tool from the rail, then Tab to the block's button: no pointer from here on.
  await page.locator('aside[aria-label="Tools"]').getByRole("button", { name: "Spring", exact: true }).focus();
  await page.keyboard.press("Enter");
  await expect(page.locator('aside[aria-label="Tools"]').getByRole("button", { name: "Spring", exact: true })).toHaveAttribute("aria-pressed", "true");
  const block = page.getByRole("button", { name: "Block A", exact: true });
  for (let step = 0; step < 40 && !(await block.evaluate((element) => element === document.activeElement)); step++) await page.keyboard.press("Tab");
  await expect(block).toBeFocused();
  // Focus shows the same dashed preview the pointer's hover shows.
  await expect.poll(() => page.evaluate(() => (window as unknown as { Konva: { stages: { find: (selector: string) => { isVisible: () => boolean; points: () => number[]; dash: () => number[] | undefined }[] }[] } }).Konva.stages.some((stage) => stage.find("Line").some((line) => line.isVisible() && line.points().length >= 20 && (line.dash()?.length ?? 0) > 0)))).toBe(true);
  await page.keyboard.press("Enter");
  const spring = page.locator('.canvas-element-button[aria-label^="Spring, k 10 N/m"]');
  await expect(spring).toHaveAttribute("aria-label", "Spring, k 10 N/m, x = 0.00 m");
  await expect(block).toHaveAccessibleDescription("Spring, k 10 N/m, x = 0.00 m");
  // A nudge stretches it, and the polite region says the new x.
  await block.focus();
  await page.keyboard.press("ArrowRight");
  await expect(page.locator("[data-spring-state]")).toHaveText(/^x = 0\.\d\d m$/);
  // Undo twice (the nudge, then the spring) by keyboard.
  await page.keyboard.press("ControlOrMeta+z");
  await page.keyboard.press("ControlOrMeta+z");
  await expect(spring).toHaveCount(0);
});

test("describe a situation in words, check what was assumed, undo it", async ({ page }) => {
  await page.goto("/");
  await page.evaluate(() => { localStorage.clear(); localStorage.setItem("anysics.guide.seen", "1"); });
  await page.reload();
  // The words painted on the canvas (masses inside blocks), once the stage is up.
  const texts = () => page.evaluate(() => ((window as unknown as { Konva?: { stages: { find: (selector: string) => { text: () => string }[] }[] } }).Konva?.stages[0]?.find("Text") ?? []).map((node) => node.text()));
  await expect.poll(texts).toEqual(expect.arrayContaining(["2.0 kg", "3.0 kg"])); // preset 3 opens the app
  await assertTextCensus(page);

  // The box opens from Build's bottom action; the stub backend reads simple descriptions without the AI.
  await page.getByRole("button", { name: "Describe", exact: true }).click();
  const box = page.getByRole("textbox", { name: "Describe the situation" });
  await expect(box).toBeFocused();
  await box.fill("A 6 kg block sits on an incline, tied by a string over a pulley at the top to a hanging 4 kg mass.");
  await box.press("Enter");
  await expect(box).toHaveCount(0);
  await expect.poll(texts).toEqual(expect.arrayContaining(["6.0 kg", "4.0 kg"]));
  await expect(page.locator('#stage-host .canvas-element-button[aria-label="Block B"]')).toHaveCount(1);

  // The notes name what was assumed; a note about the slope selects it, so its angle is one click away.
  const notes = page.getByRole("region", { name: "What the AI assumed" });
  await expect(notes).toContainText("No angle is given, so the slope is 30°.");
  await notes.getByRole("button", { name: /slope is 30°/ }).click();
  await expect(page.getByRole("button", { name: "Angle in degrees" })).toContainText("30");
  await expect(notes.getByRole("button", { name: /slope is 30°/ })).toHaveAttribute("aria-pressed", "true");

  // The described scene plays in Analyze like any other.
  await page.getByRole("radio", { name: "Analyze" }).click();
  await page.getByRole("button", { name: "Analyze" }).click();
  await page.getByRole("button", { name: "Replay" }).waitFor();
  await expect(page.getByRole("status", { name: "Analysis result" })).toContainText(/a\s+0\.98\s+m\/s²/); // (4 g − 6 g sin 30°) / 10 kg
  await page.getByRole("radio", { name: "Build" }).click();

  // A text it cannot draw leaves the board as it is and says why; Undo brings the old scene back and puts the notes away.
  await page.getByRole("button", { name: "Describe", exact: true }).click();
  await box.fill("Explain Newton's third law.");
  await box.press("Enter");
  await expect(page.getByRole("group", { name: "Describe" }).getByRole("status")).toContainText(/stub mode/i);
  await box.press("Escape");
  await expect(box).toHaveCount(0);
  await expect.poll(texts).toEqual(expect.arrayContaining(["6.0 kg", "4.0 kg"]));
  await page.getByRole("button", { name: "Undo" }).click();
  await expect.poll(texts).toEqual(expect.arrayContaining(["2.0 kg", "3.0 kg"]));
  await expect(notes).toHaveCount(0);
});

test("sketch a situation freehand on the board, label its values, and get the board right where it was drawn", async ({ page }) => {
  await page.goto("/");
  await page.evaluate(() => { localStorage.clear(); localStorage.setItem("anysics.guide.seen", "1"); });
  await page.reload();
  type KonvaNode = { text: () => string; x: () => number; y: () => number; scaleX: () => number; getClientRect: () => { x: number; y: number; width: number; height: number } };
  type KonvaStage = { find: (selector: string) => KonvaNode[]; getLayers: () => { getChildren: () => KonvaNode[] }[] };
  const texts = () => page.evaluate(() => ((window as unknown as { Konva?: { stages: KonvaStage[] } }).Konva?.stages[0]?.find("Text") ?? []).map((node) => node.text()));
  // The camera is the first group of the stage's layer: a screen point (x, y) on the stage is the world point ((x − its x) / its scale, …).
  const camera = () => page.evaluate(() => { const group = (window as unknown as { Konva: { stages: KonvaStage[] } }).Konva.stages[0].getLayers()[0].getChildren()[0]; return { x: group.x(), y: group.y(), scale: group.scaleX() }; });
  // Where on the board (in world units) the middle of a block showing this mass is, read with the camera of the same frame.
  const blockAt = (mass: string) => page.evaluate((mass) => {
    const stage = (window as unknown as { Konva: { stages: KonvaStage[] } }).Konva.stages[0], group = stage.getLayers()[0].getChildren()[0];
    const rect = stage.find("Text").find((node) => node.text() === mass)?.getClientRect();
    return rect ? [(rect.x + rect.width / 2 - group.x()) / group.scaleX(), (rect.y + rect.height / 2 - group.y()) / group.scaleX()] : null;
  }, mass);
  await expect.poll(texts).toEqual(expect.arrayContaining(["2.0 kg", "3.0 kg"]));

  await page.getByRole("button", { name: "Sketch", exact: true }).click();
  const bar = page.getByRole("dialog", { name: "Sketch" });
  await expect(bar.getByRole("status")).toContainText("a line is a surface (an upright one a wall), a box a block");
  // The board itself is the page.
  const area = await page.getByRole("img", { name: "Drawing area" }).boundingBox();
  if (!area) throw new Error("no drawing area");
  const at = (x: number, y: number) => [area.x + x, area.y + y] as const;
  const stroke = async (points: [number, number][]) => {
    await page.mouse.move(...at(...points[0]));
    await page.mouse.down();
    for (const point of points.slice(1)) await page.mouse.move(...at(...point), { steps: 6 });
    await page.mouse.up();
  };
  const box = (cx: number, cy: number, half = 25, tilt = 0): [number, number][] => {
    const c = Math.cos(tilt), s = Math.sin(tilt);
    return ([[-1, -1], [1, -1], [1, 1], [-1, 1], [-1, -0.9]] as const).map(([x, y]) => [cx + half * (x * c - y * s), cy + half * (x * s + y * c)]);
  };
  // An incline rising to the right at about 30°, a block on it, a pulley at the top, a rope, and a hanging block, below the bar.
  const a = Math.PI / 6, low: [number, number] = [160, 520], high: [number, number] = [160 + 400 * Math.cos(a), 520 - 400 * Math.sin(a)];
  const mid: [number, number] = [low[0] + 200 * Math.cos(a) - 30 * Math.sin(a), low[1] - 200 * Math.sin(a) - 30 * Math.cos(a)];
  const hanging: [number, number] = [high[0] + 24, high[1] + 160];
  await stroke([low, high]);
  await stroke(box(mid[0], mid[1], 25, -a));
  await stroke(Array.from({ length: 25 }, (_, i) => [high[0] + 10 + 14 * Math.cos(i * Math.PI / 12), high[1] - 10 + 14 * Math.sin(i * Math.PI / 12)] as [number, number]));
  await stroke([mid, high]);
  await stroke(box(...hanging));
  // Undo takes back the last stroke, which is drawn again.
  await page.keyboard.press("ControlOrMeta+z");
  await stroke(box(...hanging));
  // Values typed next to the blocks.
  await bar.getByRole("radio", { name: "Text" }).click();
  for (const [x, y, text] of [[mid[0] - 30, mid[1] - 60, "5 kg"], [high[0] + 60, high[1] + 160, "3 kg"], [low[0] + 80, low[1] - 14, "30°"]] as const) {
    await page.mouse.click(...at(x, y));
    await page.getByRole("textbox", { name: "Label" }).fill(text);
    await page.getByRole("textbox", { name: "Label" }).press("Enter");
  }
  const drawnIn = await camera();
  const world = ([x, y]: [number, number]) => [(x - drawnIn.x) / drawnIn.scale, (y - drawnIn.y) / drawnIn.scale];
  await bar.getByRole("button", { name: "Make the board" }).click();
  await expect(bar).toHaveCount(0);
  await expect.poll(texts).toEqual(expect.arrayContaining(["5.0 kg", "3.0 kg"]));
  await expect(page.locator('#stage-host .canvas-element-button[aria-label="Block B"]')).toHaveCount(1);
  await expect(page.getByRole("region", { name: "What the AI assumed" })).toContainText("Read without the AI");
  // Each block is built where its box was drawn, and the ink fades out over the board.
  for (const [mass, drawn] of [["5.0 kg", mid], ["3.0 kg", hanging]] as const) {
    const [x, y] = world(drawn), built = await blockAt(mass);
    expect(built, mass).not.toBeNull();
    expect(Math.hypot(built![0] - x, built![1] - y), mass).toBeLessThan(25);
  }
  await expect(page.getByRole("img", { name: "Drawing area" })).toHaveCount(0);

  // It plays in Analyze: (3 g − 5 g sin 30°) / 8 kg ≈ 0.61 m/s².
  await page.getByRole("radio", { name: "Analyze" }).click();
  await page.getByRole("button", { name: "Analyze" }).click();
  await page.getByRole("button", { name: "Replay" }).waitFor();
  await expect(page.getByRole("status", { name: "Analysis result" })).toContainText(/a\s+0\.61\s+m\/s²/);
  await page.getByRole("radio", { name: "Build" }).click();

  // The drawing is still on the board when Sketch opens again; a drawing with no block says what to draw.
  await page.getByRole("button", { name: "Sketch", exact: true }).click();
  await expect(bar.getByRole("button", { name: "Clear the drawing" })).toBeEnabled();
  await bar.getByRole("button", { name: "Clear the drawing" }).click();
  await stroke([[160, 400], [460, 400]]);
  await bar.getByRole("button", { name: "Make the board" }).click();
  await expect(bar.getByRole("status")).toContainText("closed box");
  await page.keyboard.press("Escape");
  await expect(bar).toHaveCount(0);
  await expect.poll(texts).toEqual(expect.arrayContaining(["5.0 kg", "3.0 kg"]));
});

test("a circle drawn resting on a line is a ball: it rolls in Analyze, and the shape picker makes it a ring", async ({ page }) => {
  await page.goto("/");
  await page.evaluate(() => { localStorage.clear(); localStorage.setItem("anysics.guide.seen", "1"); });
  await page.reload();
  await page.getByRole("button", { name: "Sketch", exact: true }).click();
  const bar = page.getByRole("dialog", { name: "Sketch" });
  await expect(bar.getByRole("status")).toContainText("a circle on a line a ball");
  const area = await page.getByRole("img", { name: "Drawing area" }).boundingBox();
  if (!area) throw new Error("no drawing area");
  const stroke = async (points: [number, number][]) => {
    await page.mouse.move(area.x + points[0][0], area.y + points[0][1]);
    await page.mouse.down();
    for (const [x, y] of points.slice(1)) await page.mouse.move(area.x + x, area.y + y, { steps: 4 });
    await page.mouse.up();
  };
  // A 20° slope with friction, and a circle resting halfway up it.
  const a = Math.PI / 9, low: [number, number] = [160, 520], high: [number, number] = [160 + 400 * Math.cos(a), 520 - 400 * Math.sin(a)];
  const centre = [low[0] + 200 * Math.cos(a) - 28 * Math.sin(a), low[1] - 200 * Math.sin(a) - 28 * Math.cos(a)];
  await stroke([low, high]);
  await stroke(Array.from({ length: 25 }, (_, i) => [centre[0] + 28 * Math.cos(i * Math.PI / 12), centre[1] + 28 * Math.sin(i * Math.PI / 12)] as [number, number]));
  await bar.getByRole("radio", { name: "Text" }).click();
  for (const [x, y, text] of [[low[0] + 80, low[1] - 14, "20°"], [low[0] + 260, low[1] + 30, "μ = 0.3"]] as const) {
    await page.mouse.click(area.x + x, area.y + y);
    await page.getByRole("textbox", { name: "Label" }).fill(text);
    await page.getByRole("textbox", { name: "Label" }).press("Enter");
  }
  await bar.getByRole("button", { name: "Make the board" }).click();
  await expect(bar).toHaveCount(0);
  const ball = page.locator('#stage-host .canvas-element-button[aria-label="Ball A"]');
  await expect(ball).toHaveCount(1);
  await expect(page.getByRole("region", { name: "What the AI assumed" })).toContainText("read as a ball");

  // Analyze: it rolls down at g sin 20° / 1.4 ≈ 2.39 m/s², and its free-body view adds the law that turns it.
  await page.getByRole("radio", { name: "Analyze" }).click();
  await page.getByRole("button", { name: "Analyze" }).click();
  await page.getByRole("button", { name: "Replay" }).waitFor();
  await expect(page.getByRole("status", { name: "Analysis result" })).toContainText(/a\s+2\.39\s+m\/s²/);
  await ball.focus();
  await ball.press("Enter");
  await expect(page.getByRole("region", { name: "Free-body diagram of ball A" })).toContainText("so f = 2/5·m·a");
  await page.keyboard.press("Escape");

  // Build: the shape picker makes it a ring, in one undo step.
  await page.getByRole("radio", { name: "Build" }).click();
  await ball.focus();
  await ball.press("Enter");
  await page.getByRole("radio", { name: "Ring" }).click();
  await expect(page.locator('#stage-host .canvas-element-button[aria-label="Ring A"]')).toHaveCount(1);
  await page.getByRole("button", { name: "Undo" }).click();
  await expect(ball).toHaveCount(1);
});

test("a pulley given a mass turns with the rope, so the rope pulls each side differently", async ({ page }) => {
  await page.goto("/");
  await page.evaluate(() => { localStorage.clear(); localStorage.setItem("anysics.guide.seen", "1"); });
  await page.reload();
  await page.getByRole("button", { name: "Presets" }).click();
  await page.getByRole("button", { name: "Preset 4", exact: true }).click();
  // Build: the selected pulley offers its mass M, 0 while it is massless; typing 2 makes it a 2 kg disc.
  await page.locator('#stage-host .canvas-element-button[aria-label="Pulley"]').focus();
  const mass = page.getByRole("button", { name: "Pulley mass in kilograms, 0 for a massless pulley" });
  await expect(mass).toContainText("0.0");
  await expect(page.getByLabel("Frictionless")).toHaveCount(1);
  await mass.focus();
  await mass.press("Enter");
  await page.getByRole("textbox", { name: "Pulley mass in kilograms, 0 for a massless pulley" }).fill("2");
  await page.getByRole("textbox", { name: "Pulley mass in kilograms, 0 for a massless pulley" }).press("Enter");
  const heavy = page.locator('#stage-host .canvas-element-button[aria-label="Pulley, M 2.0 kg"]');
  await expect(heavy).toHaveCount(1);
  await assertTextCensus(page);

  // Analyze: a = (3 - 2) g / (2 + 3 + 2/2) = 1.63 m/s², and each side's tension differs by the 1.6 N it takes to turn the wheel.
  await page.getByRole("radio", { name: "Analyze" }).click();
  await page.getByRole("button", { name: "Analyze" }).click();
  await page.getByRole("button", { name: "Replay" }).waitFor();
  await expect(page.getByRole("status", { name: "Analysis result" })).toContainText(/a\s+1\.63\s+m\/s²/);
  await expect(page.getByRole("status", { name: "Analysis result" })).toContainText(/T\s+22\.9\s+N,\s+24\.5\s+N/);

  // Build: one undo makes it massless again.
  await page.getByRole("radio", { name: "Build" }).click();
  await page.getByRole("button", { name: "Undo" }).click();
  await expect(heavy).toHaveCount(0);
  await expect(page.locator('#stage-host .canvas-element-button[aria-label="Pulley"]')).toHaveCount(1);
});

test("a block clicked twice with the rope tool is tied to a post: it holds what friction cannot, and goes slack when pushed toward it", async ({ page }) => {
  await page.goto("/");
  await page.evaluate(() => { localStorage.clear(); localStorage.setItem("anysics.guide.seen", "1"); });
  await page.reload();
  // Preset 1: a 2 kg block on a table (μs 0.5), pushed right with 15 N.
  await page.getByRole("button", { name: "Presets" }).click();
  await page.getByRole("button", { name: "Preset 1", exact: true }).click();
  await page.keyboard.press("Escape");
  await page.locator('aside[aria-label="Tools"]').getByRole("button", { name: "Rope", exact: true }).click();
  const block = page.locator('#stage-host .canvas-element-button[aria-label="Block A"]');
  await block.focus();
  await page.keyboard.press("Enter");
  await block.focus();
  await page.keyboard.press("Enter");
  // Tied to the post at the nearer end, the left; selected, its cluster offers the other end as a glyph.
  const tether = page.locator('#stage-host .canvas-element-button[aria-label="Rope, tied to a post"]');
  await expect(tether).toHaveCount(1);
  const left = page.getByRole("radio", { name: "Post at the left" }), right = page.getByRole("radio", { name: "Post at the right" });
  await expect(left).toBeChecked();
  await assertTextCensus(page);

  // Analyze: friction holds its 9.8 N, and the rope takes the other 5.2 N, so the block stays put.
  await page.getByRole("radio", { name: "Analyze" }).click();
  await page.getByRole("button", { name: "Analyze" }).click();
  await page.getByRole("button", { name: "Replay" }).waitFor();
  await expect(page.getByRole("status", { name: "Analysis result" })).toContainText(/a\s+0\s+m\/s²\s+T\s+5\.2\s+N/);

  // Build: tied at the right instead, the push drives the block toward the post, the rope goes slack, and it slides.
  await page.getByRole("radio", { name: "Build" }).click();
  await tether.focus();
  await right.click();
  await expect(right).toBeChecked();
  await page.getByRole("radio", { name: "Analyze" }).click();
  await page.getByRole("button", { name: "Analyze" }).click();
  await page.getByRole("button", { name: "Replay" }).waitFor();
  await expect(page.getByRole("status", { name: "Analysis result" })).toContainText(/a\s+3\.58\s+m\/s²/);

  // Build: one undo ties it at the left again, and one more takes the rope away.
  await page.getByRole("radio", { name: "Build" }).click();
  await page.getByRole("button", { name: "Undo" }).click();
  await tether.focus();
  await expect(left).toBeChecked();
  await page.getByRole("button", { name: "Undo" }).click();
  await expect(tether).toHaveCount(0);
});

test("the rail's second group places a car, dominoes, bricks, a seesaw and a pendulum by hand, each with its own values", async ({ page }) => {
  // A long floor with nothing on it.
  const floor = { id: "s1", x: 0, y: 420, length: 1300, angleDeg: 0, muS: 0.5, muK: 0.4 };
  const scene = { version: 2, g: 9.8, surfaces: [floor], bodies: [], pulleys: [], ropes: [], appliedForces: [], springs: [], tethers: [], pieces: [] };
  await page.goto("/");
  await page.evaluate((scene) => { localStorage.clear(); localStorage.setItem("anysics.guide.seen", "1"); localStorage.setItem("anysics.scene", JSON.stringify(scene)); }, scene);
  await page.reload();
  type Camera = { getStage: () => { container: () => HTMLElement }; getAbsoluteTransform: () => { point: (point: { x: number; y: number }) => { x: number; y: number } } };
  // Where a world point is on the page, through the camera (the first group of the stage's layer).
  const toPage = (x: number, y: number) => page.evaluate(([x, y]) => {
    const stage = (window as unknown as { Konva: { stages: { getLayers: () => { getChildren: () => Camera[] }[] }[] } }).Konva.stages[0], camera = stage.getLayers()[0].getChildren()[0];
    const point = camera.getAbsoluteTransform().point({ x, y }), rect = camera.getStage().container().getBoundingClientRect();
    return { x: rect.left + point.x, y: rect.top + point.y };
  }, [x, y]);
  const rail = page.locator('aside[aria-label="Tools"]');
  const element = (label: string) => page.locator(`#stage-host .canvas-element-button[aria-label="${label}"]`);
  await expect(element("Surface")).toHaveCount(1);
  // Dragged from the rail onto the floor, or clicked on the rail and then on the board.
  const drag = async (name: string, x: number, y: number) => {
    const box = await rail.getByRole("button", { name, exact: true }).boundingBox(), target = await toPage(x, y);
    if (!box) throw new Error(`no ${name} on the rail`);
    await page.mouse.move(box.x + box.width / 2, box.y + box.height / 2);
    await page.mouse.down();
    await page.mouse.move(box.x + box.width / 2 + 20, box.y + box.height / 2, { steps: 3 });
    await page.mouse.move(target.x, target.y, { steps: 12 });
    await page.mouse.up();
  };
  const click = async (name: string, x: number, y: number) => {
    await rail.getByRole("button", { name, exact: true }).click();
    const target = await toPage(x, y);
    await page.mouse.click(target.x, target.y);
  };
  await drag("Car", 160, 395);
  await expect(element("Car A")).toHaveCount(1);
  await drag("Dominoes", 760, 400);
  await expect(element("Dominoes, 6")).toHaveCount(1);
  await drag("Bricks", 1150, 400);
  await expect(element("Bricks, 3 long and 4 high")).toHaveCount(1);
  await click("Seesaw", 560, 120);
  await expect(element("Seesaw, pivot 5.0 m from its left end")).toHaveCount(1);
  await click("Pendulum", 1050, 200);
  await expect(element("Pendulum, θ 30°, L 3.0 m")).toHaveCount(1);
  await page.keyboard.press("Escape");

  // The car offers its speed along the floor; the dominoes their number, nine typed.
  await element("Car A").focus();
  await expect(page.getByRole("button", { name: "Starting speed along the surface in metres per second, negative back toward its start" })).toContainText("5.0");
  await element("Dominoes, 6").focus();
  const count = page.getByRole("button", { name: "Number of dominoes" });
  await count.focus();
  await count.press("Enter");
  await page.getByRole("textbox", { name: "Number of dominoes" }).fill("9");
  await page.getByRole("textbox", { name: "Number of dominoes" }).press("Enter");
  await expect(element("Dominoes, 9")).toHaveCount(1);
  // No tool's tip popped up while it was dragged, and any shown on the way has faded before the text is counted.
  await expect(page.locator('[data-slot="tooltip-content"]')).toHaveCount(0);
  await assertTextCensus(page);

  // Analyze plays it out, and one undo in Build takes the count back to six.
  await page.getByRole("radio", { name: "Analyze" }).click();
  await page.getByRole("button", { name: "Analyze" }).click();
  await page.getByRole("button", { name: "Replay" }).waitFor();
  await page.getByRole("radio", { name: "Build" }).click();
  await page.getByRole("button", { name: "Undo" }).click();
  await expect(element("Dominoes, 6")).toHaveCount(1);
});

test("a car pulls a spring tied to a post: it keeps its speed, and Analyze shows the spring stopping it and pulling it back", async ({ page }) => {
  const floor = { id: "s1", x: 0, y: 420, length: 1300, angleDeg: 0, muS: 0.5, muK: 0.4 };
  const scene = { version: 2, g: 9.8, surfaces: [floor], bodies: [], pulleys: [], ropes: [], appliedForces: [], springs: [], tethers: [], pieces: [] };
  await page.goto("/");
  await page.evaluate((scene) => { localStorage.clear(); localStorage.setItem("anysics.guide.seen", "1"); localStorage.setItem("anysics.scene", JSON.stringify(scene)); }, scene);
  await page.reload();
  type Camera = { getStage: () => { container: () => HTMLElement }; getAbsoluteTransform: () => { point: (point: { x: number; y: number }) => { x: number; y: number } } };
  const toPage = (x: number, y: number) => page.evaluate(([x, y]) => {
    const stage = (window as unknown as { Konva: { stages: { getLayers: () => { getChildren: () => Camera[] }[] }[] } }).Konva.stages[0], camera = stage.getLayers()[0].getChildren()[0];
    const point = camera.getAbsoluteTransform().point({ x, y }), rect = camera.getStage().container().getBoundingClientRect();
    return { x: rect.left + point.x, y: rect.top + point.y };
  }, [x, y]);
  const rail = page.locator('aside[aria-label="Tools"]');
  const element = (label: string) => page.locator(`#stage-host .canvas-element-button[aria-label="${label}"]`);
  await expect(element("Surface")).toHaveCount(1);
  // A car from the rail, driving at 5 m/s, then the spring tool on it: a spring from the post at the floor's start, stiff for a tonne.
  const box = await rail.getByRole("button", { name: "Car", exact: true }).boundingBox(), target = await toPage(400, 395);
  if (!box) throw new Error("no Car on the rail");
  await page.mouse.move(box.x + box.width / 2, box.y + box.height / 2);
  await page.mouse.down();
  await page.mouse.move(box.x + box.width / 2 + 20, box.y + box.height / 2, { steps: 3 });
  await page.mouse.move(target.x, target.y, { steps: 12 });
  await page.mouse.up();
  await expect(element("Car A")).toHaveCount(1);
  await rail.getByRole("button", { name: "Spring", exact: true }).click();
  const car = await toPage(400, 395);
  await page.mouse.click(car.x, car.y);
  await expect(page.locator('.canvas-element-button[aria-label^="Spring,"]')).toHaveAttribute("aria-label", "Spring, k 2000 N/m, x = 0.00 m");
  await page.keyboard.press("Escape");
  // It keeps its speed, and nothing on the board needs fixing.
  await element("Car A").focus();
  await expect(page.getByRole("button", { name: "Starting speed along the surface in metres per second, negative back toward its start" })).toContainText("5.0");
  await expect(page.getByText(/^(A car cannot|Only a body)/)).toHaveCount(0);
  await expect(page.locator('[data-slot="tooltip-content"]')).toHaveCount(0);
  await assertTextCensus(page);

  // Analyze: it sets off at 5 m/s with the spring slack, stretches it 3.54 m as it stops, and swings back; nothing rubs it,
  // so the run plays its 6 s cap. Its spring arrow reads the force of each instant.
  await page.getByRole("radio", { name: "Analyze" }).click();
  await page.getByRole("button", { name: "Analyze" }).click();
  const time = page.getByRole("slider", { name: "Time" });
  await expect(time).toHaveAttribute("aria-valuemax", "6");
  await time.focus();
  await page.keyboard.press("Home");
  await expect(time).toHaveAttribute("aria-valuetext", "t = 0.00 s, x = 0.00 m, v = 5.00 m/s");
  await page.keyboard.press("End");
  await expect(time).toHaveAttribute("aria-valuetext", "t = 6.00 s, x = 2.85 m, v = -2.95 m/s");
  await expect.poll(() => page.evaluate(() => (window as unknown as { Konva: { stages: { find: (selector: string) => { isVisible: () => boolean; text: () => string }[] }[] } }).Konva.stages.some((stage) => stage.find("Text").some((text) => text.isVisible() && /^Fs = 5708\.\d N$/.test(text.text()))))).toBe(true);
  await assertTextCensus(page);
  // Its free-body view adds up the spring's pull to m·a.
  await page.getByRole("button", { name: "Car A" }).press("Enter");
  const view = page.getByRole("region", { name: "Free-body diagram of car A" });
  await expect(view).toBeVisible();
  await expect(view.getByLabel("adds up", { exact: true })).toHaveCount(2);
});

test("in water the heavy box sinks faster than the light one, and the drag grows as they speed up", async ({ page }) => {
  await page.goto("/");
  await page.evaluate(() => { localStorage.clear(); localStorage.setItem("anysics.guide.seen", "1"); });
  await page.reload();
  await page.getByRole("button", { name: "Presets" }).click();
  await page.getByRole("button", { name: "Preset 23", exact: true }).click();
  // The preset list hands the focus back to its button as it closes: Escape then shuts that button's tooltip.
  await expect(page.getByRole("button", { name: "Presets" })).toBeFocused();
  await page.keyboard.press("Escape");
  await expect(page.getByRole("tooltip")).toHaveCount(0);
  // The rail's last button is the fluid the scene is in: a vacuum, until water is picked from its list.
  const rail = page.locator('aside[aria-label="Tools"]');
  await rail.getByRole("button", { name: "Medium: Vacuum" }).click();
  const list = page.getByRole("radiogroup", { name: "Medium" });
  await expect(list.getByRole("radio")).toHaveCount(5);
  await assertTextCensus(page);
  await list.getByRole("radio", { name: "Water" }).click();
  await expect(rail.getByRole("button", { name: "Medium: Water" })).toBeVisible();
  // The list hands the focus back to the rail's button without popping its tooltip up.
  await expect(rail.getByRole("button", { name: "Medium: Water" })).toBeFocused();
  await expect(page.getByRole("tooltip")).toHaveCount(0);
  await expect(page.locator('.fluid-tint[data-medium="water"]')).toHaveCount(1);
  // Each box now has a volume, 0.5 L to start with.
  await page.locator('#stage-host .canvas-element-button[aria-label="Block A"]').focus();
  await expect(page.getByRole("button", { name: "Volume in litres, which sets how hard the fluid buoys the body up and drags on it" })).toContainText("0.50");
  await assertTextCensus(page);

  // Analyze: each box sinks at first at (mg - ρVg)/m, the 5 kg one faster, and it reaches the floor first.
  await page.getByRole("radio", { name: "Analyze" }).click();
  await page.getByRole("button", { name: "Analyze" }).click();
  await page.getByRole("button", { name: "Replay" }).waitFor();
  await expect(page.getByRole("status", { name: "Analysis result" })).toContainText(/A a 4\.91 m\/s², B a 8\.82 m\/s²/);
  const time = page.getByRole("slider", { name: "Time" });
  const end = Number(await time.getAttribute("aria-valuemax"));
  expect(end).toBeGreaterThan(1.5);
  expect(end).toBeLessThan(1.8);
  // By then the drag on each box reads its value, the light one's almost its weight less its buoyancy.
  await expect.poll(() => page.evaluate(() => (window as unknown as { Konva: { stages: { find: (selector: string) => { isVisible: () => boolean; text: () => string }[] }[] } }).Konva.stages.some((stage) => stage.find("Text").filter((text) => text.isVisible() && /^Fd = \d+\.\d N$/.test(text.text())).length === 2))).toBe(true);
  await assertTextCensus(page);
  // Undo in Build brings the vacuum back.
  await page.getByRole("radio", { name: "Build" }).click();
  await page.getByRole("button", { name: "Undo" }).click();
  await expect(rail.getByRole("button", { name: "Medium: Vacuum" })).toBeVisible();
});

test("every value has its own line from its min to its max: dragged along it, a block's mass goes up to 100 t", async ({ page }) => {
  await page.goto("/");
  await page.evaluate(() => { localStorage.clear(); localStorage.setItem("anysics.guide.seen", "1"); });
  await page.reload();
  await page.getByRole("button", { name: "Presets" }).click();
  await page.getByRole("button", { name: "Preset 23", exact: true }).click();
  await expect(page.getByRole("button", { name: "Presets" })).toBeFocused();
  await page.keyboard.press("Escape");
  await expect(page.getByRole("tooltip")).toHaveCount(0);
  await page.locator('#stage-host .canvas-element-button[aria-label="Block A"]').focus();
  const mass = page.getByRole("button", { name: "Mass in kilograms" }), line = mass.locator(".value-line");
  // The line reads its ends: 0.1 kg to 100000 kg.
  await expect(line).toContainText("0.1");
  await expect(line).toContainText("100000");
  await assertTextCensus(page);
  // Pressed at its far end, the mass jumps to 100 t, one undo step, and the block says so.
  const box = (await line.boundingBox())!;
  await page.mouse.move(box.x + box.width * .5, box.y + 4);
  await page.mouse.down();
  await page.mouse.move(box.x + box.width + 20, box.y + 4, { steps: 6 });
  await page.mouse.up();
  await expect(mass.locator("> div").first()).toHaveText(/m\s*100000\s*kg/);
  await expect(page.locator('#stage-host .canvas-element-button[aria-label="Block A"]')).toHaveCount(1);
  // Home takes it to its least, and typing past the most is refused.
  await mass.focus();
  await mass.press("Home");
  await expect(mass.locator("> div").first()).toHaveText(/m\s*0\.1\s*kg/);
  await mass.press("Enter");
  await page.getByRole("textbox", { name: "Mass in kilograms" }).fill("250000");
  await expect(mass).toHaveClass(/border-signal/);
  await page.getByRole("textbox", { name: "Mass in kilograms" }).press("Escape");
  // Two undos bring back the 1 kg the preset had.
  await page.getByRole("button", { name: "Undo" }).click();
  await page.getByRole("button", { name: "Undo" }).click();
  await page.locator('#stage-host .canvas-element-button[aria-label="Block A"]').focus();
  await expect(page.getByRole("button", { name: "Mass in kilograms" }).locator("> div").first()).toHaveText(/m\s*1\.0\s*kg/);
});
