import type * as Plugins from "@pixeleafjs/plugins";
import { resolve } from "node:path";
import { expect, test } from "@playwright/test";

test("fixture initializes all examples without IntersectionObserver", async ({ page }) => {
  const errors: Error[] = [];
  page.on("pageerror", (error) => errors.push(error));
  await page.addInitScript(() => {
    Reflect.deleteProperty(window, "IntersectionObserver");
  });
  await page.goto("/");
  expect(errors).toEqual([]);
  await expect(page.locator('[data-initialized="true"]')).toHaveCount(14);
});

test("fixture applies the live crossfade duration and reports the active zoom", async ({
  page,
}) => {
  await page.goto("/");
  const example = page.locator("#crossfade");
  await example.scrollIntoViewIfNeeded();
  await expect(example).toHaveAttribute("data-initialized", "true");
  const input = example.getByRole("slider");
  await expect(input).toHaveValue("420");
  await input.fill("910");
  await example.getByRole("button", { name: "Next both" }).click();
  const duration = await example
    .locator(".comparison-pane")
    .last()
    .evaluate(async (pane) => {
      for (let frame = 0; frame < 20; frame++) {
        const fade = pane.querySelector(".pl-page-view__slide")?.getAnimations()[0];
        if (fade) return fade.effect?.getTiming().duration;
        await new Promise((resolve) => requestAnimationFrame(resolve));
      }
      return undefined;
    });
  expect(duration).toBe(910);
  await expect(example.locator(".demo-counter")).toHaveText("2 / 7");
  await expect(example.locator(".diagnostics-values dd").nth(2)).toHaveText(/^\d+\.\d{3}$/, {
    timeout: 2000,
  });
});

test("deep zoom loads one level and releases native images on unmount", async ({ page }) => {
  await page.goto("/");
  const result = await page.evaluate(
    async (entry) => {
      const { DeepZoomContent } = (await import(entry)) as typeof Plugins;
      const content = new DeepZoomContent({
        width: 512,
        height: 512,
        maxLevel: 1,
        getTileUrl: () => "/assets/forest-small.jpg",
      });
      const root = await content.mount({
        container: document.body,
        viewportSize: { width: 512, height: 512 },
        signal: new AbortController().signal,
      });
      document.body.append(root);
      const images = [...root.querySelectorAll("img")];
      const loaded = images.filter((image) => image.complete && image.naturalWidth > 0).length;
      content.unmount();
      const released = images.every((image) => !image.isConnected && !image.hasAttribute("src"));
      content.destroy();
      return { loaded, released };
    },
    "/@fs/" + resolve("packages/plugins/src/index.ts").replaceAll("\\", "/"),
  );
  expect(result).toEqual({ loaded: 4, released: true });
});
