import { chromium, expect } from "@playwright/test";
import { build, preview } from "vite";
import { writeFile } from "node:fs/promises";
import { join } from "node:path";

// Use the same synthetic a.svg as the preset checks in this isolated installation.
export async function exerciseReadme(root, markup, source) {
  await writeFile(
    join(root, "index.html"),
    '<!doctype html><meta charset="utf-8">' +
      markup +
      '<script type="module" src="./start.js"></script>',
  );
  await writeFile(join(root, "start.js"), source);
  const config = { root, configFile: false, logLevel: "error" };
  await build(config);
  const server = await preview({ ...config, preview: { host: "127.0.0.1", port: 4189 } });
  try {
    const browser = await chromium.launch();
    try {
      const page = await browser.newPage({ reducedMotion: "reduce" });
      await page.goto(server.resolvedUrls.local[0]);
      const trigger = page.getByRole("link", { name: "Classic" });
      await trigger.click();
      await expect(page.locator("dialog[open] img.pl-content--image").first()).toBeVisible();
      await page.keyboard.press("Escape");
      await expect(page.locator("dialog")).toHaveCount(0);
      await expect(trigger).toBeFocused();
      console.log("README Classic quick start OK");
    } finally {
      await browser.close();
    }
  } finally {
    await server.close();
  }
}
