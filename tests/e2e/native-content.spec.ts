import { expect, test, type Locator } from "@playwright/test";
import { mountArticles } from "../articles.js";
import { required } from "../required.js";

async function swipe(target: Locator, delta: number): Promise<void> {
  const box = required(await target.boundingBox());
  const x = box.x + box.width * (delta < 0 ? 0.85 : 0.15);
  for (const [type, progress] of [
    ["pointerdown", 0],
    ["pointermove", 0.6],
    ["pointerup", 1],
  ] as const) {
    await target.dispatchEvent(type, {
      pointerType: "touch",
      pointerId: 7,
      isPrimary: true,
      clientX: x + delta * progress,
      clientY: box.y + 35 - 4 * progress,
    });
  }
}

test("HTML slides preserve selection and native controls while paging through a scrollable article", async ({
  page,
}) => {
  const frame = await mountArticles(page);
  const current = frame.locator('.pl-page-view__slide[aria-hidden="false"]');
  const text = current.locator("p");
  await expect(text).toBeVisible();
  const box = required(await text.boundingBox());
  await page.mouse.move(box.x + 2, box.y + 8);
  await page.mouse.down();
  await page.mouse.move(box.x + 180, box.y + 8, { steps: 10 });
  await page.mouse.up();
  expect(await page.evaluate(() => getSelection()?.toString())).toContain("selectable");
  await current.locator("button").click();
  await expect(current.locator("button")).toHaveText("Pressed");
  for (const selector of ["button", "[contenteditable]", "footer"]) {
    await swipe(current.locator(selector), -240);
    await expect(frame).toHaveCSS("--pl-track-offset", "0px");
    await expect(current).toHaveAttribute("data-slide-id", "0");
  }
  for (const id of ["1", "0", "1"]) {
    await swipe(text, id === "1" ? -240 : 240);
    await expect(current).toHaveAttribute("data-slide-id", id);
  }
  await frame.dispatchEvent("dispose");
});

test("keyboard scroll stays in a nested article along its scroll axis", async ({ page }) => {
  const frame = await mountArticles(page);
  const article = frame.locator("article").first();
  await expect(article).toBeVisible();
  const keys = await article.evaluate((node) => {
    node.tabIndex = 0;
    node.focus();
    const dispatch = (key: string) =>
      node.dispatchEvent(
        new KeyboardEvent("keydown", { key, cancelable: true, bubbles: true, composed: true }),
      );
    return [dispatch("PageDown"), dispatch("End"), dispatch("ArrowRight")];
  });
  expect(keys).toEqual([true, true, false]);
  await expect(frame.locator('.pl-page-view__slide[aria-hidden="false"]')).toHaveAttribute(
    "data-slide-id",
    "1",
  );
  await frame.dispatchEvent("dispose");
});
