import { expect, test, type Page } from "@playwright/test";

/** Preset 2 (a block sliding down a 30° slope) in Exercise, with the one-time coach lines done. */
async function slope(page: Page) {
  await page.goto("/");
  await page.evaluate(() => { localStorage.clear(); localStorage.setItem("anysics.guide.seen", "1"); localStorage.setItem("anysics.coach", JSON.stringify({ added: true, aimed: true, agent: true, checked: true, flagged: true, turned: true, marked: true })); });
  await page.reload();
  await page.getByRole("button", { name: "Presets" }).click();
  await page.getByRole("button", { name: "Preset 2", exact: true }).click();
  await page.getByRole("radio", { name: "Exercise" }).click();
}

/** Adds a force to block A from the keyboard: its agent, then P presses (where it acts) and arrow key presses (its aim). */
async function add(page: Page, name: string, agent: string, points: number, keys: string[]) {
  const block = page.locator('#stage-host .canvas-element-button[aria-label="Block A"]');
  await block.focus();
  await block.press("Enter");
  await page.getByRole("button", { name, exact: true }).click();
  await page.locator(`[data-agent-choice][aria-label="${agent}"]`).click();
  const force = page.getByRole("button", { name: new RegExp(`^${name}, `) });
  await force.focus();
  for (let press = 0; press < points; press++) await page.keyboard.press("p");
  for (const key of keys) await page.keyboard.press(key);
  return force;
}

/** Adds a force to block A without naming what exerts it, aimed from the keyboard. */
async function draw(page: Page, name: string, keys: string[]) {
  const block = page.locator('#stage-host .canvas-element-button[aria-label="Block A"]');
  await block.focus();
  await block.press("Enter");
  await page.getByRole("button", { name, exact: true }).click();
  const force = page.getByRole("button", { name: new RegExp(`^${name}, `) });
  await force.focus();
  for (const key of keys) await page.keyboard.press(key);
  return force;
}

test("after a check, a fixed arrow's flag turns into a green check mark at once, and an arrow with no agent named is judged on its direction", async ({ page }) => {
  await slope(page);
  const marks = page.locator(".exercise-correct"), result = page.getByRole("status", { name: "Check result" });
  const weight = await draw(page, "Weight", Array(27).fill("ArrowRight"));
  const normal = await draw(page, "Normal force", Array(9).fill("ArrowLeft"));
  await expect(weight).toHaveAccessibleName("Weight, 270°");
  await expect(normal).toHaveAccessibleName("Normal force, 90°");
  await page.getByRole("button", { name: "Check" }).click();
  // No agent named is no wrong agent: the weight is right, the normal force straight up is not, friction is missing,
  // and so is the block's acceleration (a), since it slides.
  await expect(result).toHaveText("1 of 2 arrows correct, 1 wrong, 2 missing");
  await expect(page.getByRole("button", { name: "Flag: Normal force" })).toHaveCount(1);
  await expect(page.getByRole("button", { name: "Flag: Weight" })).toHaveCount(0);
  await expect(marks).toHaveCount(1);
  // Correct marks are green.
  await expect(marks.first()).toHaveCSS("background-color", "rgb(35, 122, 51)");

  // Turned straight out of the slope, its flag gives way to a check mark with no new check.
  await normal.focus();
  for (let press = 0; press < 6; press++) await page.keyboard.press("ArrowLeft");
  await expect(normal).toHaveAccessibleName("Normal force, 120°");
  await expect(page.getByRole("button", { name: "Flag: Normal force" })).toHaveCount(0);
  await expect(marks).toHaveCount(2);
  await expect(result).toHaveText("2 of 2 arrows correct, 2 missing");

  // Turned off again, it waits for the next check: no mark, no flag, and the advice asks for one.
  for (let press = 0; press < 3; press++) await page.keyboard.press("ArrowLeft");
  await expect(marks).toHaveCount(1);
  await expect(page.getByRole("button", { name: "Flag: Normal force" })).toHaveCount(0);
  await expect(result).toHaveText("1 of 2 arrows correct, 2 missing, 1 changed since the check");
  await page.keyboard.press("Escape");
  await expect(page.getByText("Check again to judge what you changed.")).toBeVisible();
  await normal.focus();
  for (let press = 0; press < 3; press++) await page.keyboard.press("ArrowRight");
  await expect(marks).toHaveCount(2);

  // The missing friction, drawn up the slope, takes the missing flag's place: every force is right, but a is still missing.
  await draw(page, "Friction", Array(3).fill("ArrowRight"));
  await expect(page.getByRole("button", { name: /forces missing on this block|force missing on this block/ })).toHaveCount(0);
  await expect(marks).toHaveCount(3);
  await expect(result).toHaveText("3 of 3 arrows correct, 1 missing");
  await expect(page.getByRole("button", { name: "Acceleration missing on this block" })).toHaveCount(1);
  await expect(page.locator("[data-check-result]")).not.toHaveAttribute("data-all-correct", "true");

  // The acceleration drawn down the slope, the way the net force points: every arrow is right, and Play leads.
  const acceleration = await draw(page, "Acceleration", Array(33).fill("ArrowLeft"));
  await expect(acceleration).toHaveAccessibleName("Acceleration, 210°");
  await expect(page.getByRole("button", { name: "Acceleration missing on this block" })).toHaveCount(0);
  await expect(marks).toHaveCount(4);
  await expect(result).toHaveText("4 of 4 arrows correct");
  await expect(page.locator("[data-check-result]")).toHaveAttribute("data-all-correct", "true");
  await expect(page.getByRole("button", { name: "Play my forces" })).toHaveAttribute("data-primary", "true");
  await page.keyboard.press("Escape");
  await expect(page.getByText("Every arrow points the right way. Tap any arrow with no object named and pick what exerts it, then go on to Sizes.")).toBeVisible();
});

test("Forces judges which forces act and which way; their sizes wait for the Sizes step", async ({ page }) => {
  await slope(page);
  const steps = page.getByRole("radiogroup", { name: "Exercise step" });
  await expect(steps.getByRole("radio", { name: "Forces" })).toHaveAttribute("aria-checked", "true");
  const weight = await add(page, "Weight", "Earth", 0, Array(27).fill("ArrowRight"));
  await expect(weight).toHaveAccessibleName("Weight, 270°");
  // Drawing the forces, an arrow has no size to give.
  await expect(page.getByRole("group", { name: "Magnitude" })).toHaveCount(0);

  // In Sizes the selected arrow opens on its size: a wrong one is flagged there.
  await steps.getByRole("radio", { name: "Sizes" }).click();
  await weight.focus();
  await page.getByRole("group", { name: "Magnitude" }).click();
  await page.getByRole("textbox", { name: "Magnitude" }).fill("5");
  await page.keyboard.press("Enter");
  await page.getByRole("button", { name: "Check" }).click();
  await expect(page.getByRole("button", { name: "Flag: Weight" })).toHaveCount(1);

  // Back in Forces the same arrow, the right way, is right: its size is not judged there.
  await steps.getByRole("radio", { name: "Forces" }).click();
  await expect(page.getByRole("button", { name: "Flag: Weight" })).toHaveCount(0);
  await page.getByRole("button", { name: "Check" }).click();
  await expect(page.getByRole("status", { name: "Check result" })).toContainText("1 of 1 arrows correct, 3 missing");
  await expect(page.getByRole("button", { name: "Flag: Weight" })).toHaveCount(0);
});

test("Axes: one set of axes, placed along the slope, turned and moved from the keyboard; moments checked about the origin", async ({ page }) => {
  await slope(page);
  await add(page, "Weight", "Earth", 0, Array(27).fill("ArrowRight"));
  const normal = await add(page, "Normal force", "Surface", 1, Array(15).fill("ArrowLeft"));
  const friction = await add(page, "Friction", "Surface", 1, Array(3).fill("ArrowRight"));
  await expect(normal).toHaveAccessibleName("Normal force, 120°, where it touches the surface");
  await expect(friction).toHaveAccessibleName("Friction, 30°, where it touches the surface");
  // The block slides, so it has an acceleration too: no force, it takes no moment mark.
  await draw(page, "Acceleration", Array(33).fill("ArrowLeft"));

  // The app lays x along the slope, from block A's centre; the arrow keys turn the axes and Home puts them back.
  await expect(page.getByRole("button", { name: /^Axes, / })).toHaveCount(0);
  await page.getByRole("radiogroup", { name: "Exercise step" }).getByRole("radio", { name: "Axes" }).click();
  const axes = page.getByRole("button", { name: /^Axes, / });
  await expect(axes).toHaveAccessibleName("Axes, x at 30°, origin at the centre of block A");
  await axes.focus();
  await page.keyboard.press("ArrowLeft");
  await expect(axes).toHaveAccessibleName("Axes, x at 35°, origin at the centre of block A");
  await page.keyboard.press("Home");
  await expect(axes).toHaveAccessibleName("Axes, x at 30°, origin at the centre of block A");
  // P moves the origin onto the next application point, Shift+P back.
  await page.keyboard.press("p");
  await expect(axes).toHaveAccessibleName("Axes, x at 30°, origin where block A touches the surface");
  await page.keyboard.press("Shift+P");
  await expect(axes).toHaveAccessibleName("Axes, x at 30°, origin at the centre of block A");

  // M marks each arrow's moment about the origin: the weight and N run through the centre; friction at the base does not.
  const mark = async (force: typeof normal, presses: number) => { await force.focus(); for (let press = 0; press < presses; press++) await page.keyboard.press("m"); };
  const weight = page.getByRole("button", { name: /^Weight, / });
  await mark(weight, 3);
  await mark(normal, 3);
  await mark(friction, 2);
  await expect(weight).toHaveAccessibleName("Weight, 270°, no moment");
  await expect(friction).toHaveAccessibleName("Friction, 30°, where it touches the surface, into the page");
  // The chip shows the selected arrow's mark.
  await expect(page.getByRole("radiogroup", { name: "Moment about the origin" }).getByRole("radio", { name: "Into the page" })).toHaveAttribute("aria-checked", "true");

  // Friction up the slope at the base turns the block counter-clockwise about its centre: its mark is flagged.
  await page.keyboard.press("Escape");
  await page.getByRole("button", { name: "Check" }).click();
  await expect(page.getByRole("status", { name: "Check result" })).toContainText("3 of 4 arrows correct, 1 wrong");
  await page.getByRole("button", { name: "Flag: Friction" }).click();
  await expect(page.locator("[data-feedback]")).toContainText("Which way would the friction alone turn block A about your origin?");
  await page.getByRole("button", { name: "Flag: Friction" }).click();
  await expect(page.locator("[data-feedback]")).toContainText("counter-clockwise, so its moment r × F points out of the page");
  await page.keyboard.press("Escape");

  // Marked out of the page, every moment is right, and the advice turns to the working.
  await friction.focus();
  await page.getByRole("radiogroup", { name: "Moment about the origin" }).getByRole("radio", { name: "Out of the page" }).click();
  await expect(friction).toHaveAccessibleName("Friction, 30°, where it touches the surface, out of the page");
  await page.keyboard.press("Escape");
  await page.getByRole("button", { name: "Check" }).click();
  await expect(page.locator("[data-feedback]")).toHaveText("Every force and every moment is right. Press Play my forces to see ΣF = m·a written on your axes.");

  // Level axes: the working of the same forces needs both rows, and says the slope's axes would need one.
  await axes.focus();
  for (let press = 0; press < 6; press++) await page.keyboard.press("ArrowRight");
  await expect(axes).toHaveAccessibleName("Axes, x at 0°, origin at the centre of block A");
  await page.getByRole("button", { name: "Play my forces" }).click();
  const working = page.getByRole("region", { name: "Working of block A" });
  await expect(working).toContainText("ΣFx = f cos θ − N sin θ", { timeout: 8000 });
  await expect(working).toContainText("with x along the motion, one equation would give it");
});

/** A named Konva handle's centre, in page px. */
async function handle(page: Page, name: string, index = 0) {
  return page.evaluate(([name, index]) => {
    type Node = { name: () => string; getAbsolutePosition: () => { x: number; y: number } };
    const stage = (window as unknown as { Konva: { stages: { find: (selector: string) => Node[]; container: () => HTMLElement }[] } }).Konva.stages[0];
    const rect = stage.container().getBoundingClientRect(), node = stage.find("Circle").filter((item) => item.name() === name)[index as number];
    if (!node) return null;
    const at = node.getAbsolutePosition();
    return { x: rect.left + at.x, y: rect.top + at.y };
  }, [name, index] as const);
}

test("Axes by pointer: a tip turns them onto the scene's lines, the origin drags onto an application point, a tap on it opens the ring", async ({ page }) => {
  await slope(page);
  await page.getByRole("radiogroup", { name: "Exercise step" }).getByRole("radio", { name: "Axes" }).click();
  const axes = page.getByRole("button", { name: /^Axes, / });
  await expect(axes).toHaveAccessibleName("Axes, x at 30°, origin at the centre of block A");

  // The x tip dragged to a few degrees under level lands on level.
  const tip = await handle(page, "axis-handle"), origin = await handle(page, "origin-handle");
  if (!tip || !origin) throw new Error("no axes handles");
  const reach = Math.hypot(tip.x - origin.x, tip.y - origin.y), down = 4 * Math.PI / 180;
  await page.mouse.move(tip.x, tip.y);
  await page.mouse.down();
  await page.mouse.move(origin.x + Math.cos(down) * reach, origin.y + Math.sin(down) * reach, { steps: 8 });
  await page.mouse.up();
  await expect(axes).toHaveAccessibleName("Axes, x at 0°, origin at the centre of block A");
  // One drag, one undo step.
  await page.getByRole("button", { name: "Undo" }).click();
  await expect(axes).toHaveAccessibleName("Axes, x at 30°, origin at the centre of block A");

  // The origin dragged near the middle of the face on the slope snaps onto it: half a block from the centre (the x axis
  // reaches 112px past the block's side), straight into the slope.
  const half = reach - 112, into = { x: Math.sin(Math.PI / 6), y: Math.cos(Math.PI / 6) };
  await page.mouse.move(origin.x, origin.y);
  await page.mouse.down();
  await page.mouse.move(origin.x + into.x * half * .5, origin.y + into.y * half * .5, { steps: 4 });
  await page.mouse.move(origin.x + into.x * (half + 3), origin.y + into.y * (half + 3), { steps: 4 });
  await page.mouse.up();
  await expect(axes).toHaveAccessibleName("Axes, x at 30°, origin where block A touches the surface");

  // A tap on the origin opens block A's force ring, as a tap on the block does.
  const moved = (await handle(page, "origin-handle"))!;
  await page.mouse.click(moved.x, moved.y);
  await expect(page.locator("[data-force-ring]")).toHaveCount(1);
});

test("acceleration: a moving block's a is drawn from the ring beside it, aimed, judged at once, and sized in m/s²", async ({ page }) => {
  await slope(page);
  const result = page.getByRole("status", { name: "Check result" }), missing = page.getByRole("button", { name: "Acceleration missing on this block" });
  await add(page, "Weight", "Earth", 0, Array(27).fill("ArrowRight"));
  await add(page, "Normal force", "Surface", 0, Array(15).fill("ArrowLeft"));
  await add(page, "Friction", "Surface", 0, Array(3).fill("ArrowRight"));
  await page.keyboard.press("Escape");
  await page.getByRole("button", { name: "Check" }).click();

  // Every force is right, but the block slides: its acceleration is missing, with a flag of its own.
  await expect(result).toHaveText("3 of 3 arrows correct, 1 missing");
  await expect(page.getByRole("button", { name: /forces? missing on this block$/ })).toHaveCount(0);
  await expect(missing).toHaveText("+a");
  await expect(page.locator("[data-feedback]")).toHaveText("Add up the forces on block A: they don't cancel out, so draw its acceleration too (tap block A and pick a).");
  await missing.click();
  await expect(page.locator("[data-feedback]")).toContainText("Do the forces on the block cancel out, or do they add up to a net force?");
  await missing.click();
  await expect(page.locator("[data-feedback]")).toContainText("They add up to a net force down the slope, so the block accelerates that way, and its acceleration (a) is missing.");
  await missing.click();
  await expect(page.locator("[data-feedback]")).toContainText("The dashed a shows the expected acceleration.");
  await page.keyboard.press("Escape");

  // Picked from the ring, a takes no object: it is drawn at once, selected and focused, for the arrow keys to aim.
  const block = page.locator('#stage-host .canvas-element-button[aria-label="Block A"]');
  await block.focus();
  await block.press("Enter");
  await page.locator("[data-force-ring]").getByRole("button", { name: "Acceleration", exact: true }).click();
  const acceleration = page.getByRole("button", { name: /^Acceleration, / });
  await expect(acceleration).toHaveAccessibleName("Acceleration, 45°");
  await expect(acceleration).toBeFocused();
  await expect(page.locator("[data-agent-choice]")).toHaveCount(0);
  // Up the slope it is wrong, though not flagged until the next check; down it, it is right at once.
  for (let press = 0; press < 3; press++) await page.keyboard.press("ArrowRight");
  await expect(acceleration).toHaveAccessibleName("Acceleration, 30°");
  await expect(result).toHaveText("3 of 4 arrows correct, 1 changed since the check");
  for (let press = 0; press < 36; press++) await page.keyboard.press("ArrowLeft");
  await expect(acceleration).toHaveAccessibleName("Acceleration, 210°");
  await expect(result).toHaveText("4 of 4 arrows correct");
  await expect(missing).toHaveCount(0);
  // A second pick of a on the block selects the one there: a body has one acceleration.
  await block.focus();
  await block.press("Enter");
  await page.locator("[data-force-ring]").getByRole("button", { name: "Acceleration", exact: true }).click();
  await expect(page.getByRole("button", { name: /^Acceleration, / })).toHaveCount(1);
  await expect(acceleration).toBeFocused();

  // In Sizes, a is sized in m/s² and judged there: a = ΣF/m is 3.20 m/s² on this slope.
  await page.getByRole("radiogroup", { name: "Exercise step" }).getByRole("radio", { name: "Sizes" }).click();
  await acceleration.focus();
  const size = page.getByRole("group", { name: "Magnitude" });
  await expect(size).toContainText("m/s²");
  await size.click();
  await page.getByRole("textbox", { name: "Magnitude" }).fill("5");
  await page.keyboard.press("Enter");
  await page.keyboard.press("Escape");
  await page.getByRole("button", { name: "Check" }).click();
  await expect(result).toHaveText("3 of 4 arrows correct, 1 wrong");
  const flag = page.getByRole("button", { name: "Flag: Acceleration" });
  await flag.click();
  await expect(page.locator("[data-feedback]")).toContainText("Is a really that size here?");
  await flag.click();
  await expect(page.locator("[data-feedback]")).toContainText("The acceleration is the net force over the mass, a = ΣF/m, so a is 3.20 m/s² here.");
  await page.keyboard.press("Escape");
  await acceleration.focus();
  await size.click();
  await page.getByRole("textbox", { name: "Magnitude" }).fill("3.2");
  await page.keyboard.press("Enter");
  await expect(acceleration).toHaveAccessibleName(/^Acceleration, 210°/);
  await expect(flag).toHaveCount(0);
});
