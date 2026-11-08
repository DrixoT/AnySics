import { expect, test, type Page } from "@playwright/test";

const allowedNotation = new Set(["m", "θ", "μs", "μk", "g", "F", "N", "f", "T", "a", "mg", "F∥", "μsN", "="]);
const allowedUnits = new Set(["kg", "N", "m/s²", "°"]);

async function assertTextCensus(page: Page) {
  const census = await page.evaluate(() => {
    // Screen-reader-only summaries are not painted text.
    const hidden = ['[aria-label="Analysis result"]', '[aria-label="Check result"]'].map((selector) => document.querySelector<HTMLElement>(selector)?.innerText ?? "");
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
    expect(token === "AnySics" || allowedNotation.has(token) || allowedUnits.has(token) || /^[-+]?\d+(?:\.\d+)?$/.test(token), `Unexpected painted text: ${token}`).toBeTruthy();
  }
}

test("key gate, analyze, and exercise smoke", async ({ page, request }) => {
  const eventCount = async () => (await (await request.get("/api/events/count")).json()).count as number;
  const before = await eventCount();
  await page.goto("/");
  await page.evaluate(() => localStorage.clear());
  await page.reload();

  await page.getByRole("textbox", { name: "Anthropic API key" }).fill("sk-ant-test");
  await page.getByRole("button", { name: "Continue" }).click();
  await expect(page.getByRole("dialog")).toHaveCount(0);
  await assertTextCensus(page);

  await page.getByRole("button", { name: "Presets" }).click();
  await page.getByRole("button", { name: "Preset 3" }).click();
  await page.getByRole("radio", { name: "Analyze" }).click();
  await page.getByRole("button", { name: "Analyze" }).click();
  await page.getByRole("button", { name: "Replay" }).waitFor();
  await expect(page.getByRole("status", { name: "Analysis result" })).toContainText(/a\s+\d+(?:\.\d+)?\s+m\/s²/);
  await expect(page.locator("[data-feedback]")).toBeVisible();
  await assertTextCensus(page);

  await page.getByRole("radio", { name: "Exercise" }).click();
  const blockA = page.getByRole("button", { name: "Block A" });
  await blockA.focus();
  await blockA.press("Enter");
  await page.getByRole("button", { name: "Force of motion" }).click();
  await page.keyboard.press("Escape");
  await page.getByRole("button", { name: "Check" }).click();
  await expect(page.getByRole("button", { name: /^Flag: Force of motion/ })).toHaveCount(1);
  await assertTextCensus(page);

  await expect.poll(eventCount, { timeout: 6000 }).toBeGreaterThan(before);
});
