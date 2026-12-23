import { chromium, firefox, webkit, expect } from "@playwright/test";
import { build, preview } from "vite";
import { mkdir, writeFile } from "node:fs/promises";
import { join } from "node:path";
import assert from "node:assert/strict";

import { longPhoto } from "../tests/fixtures/preset-content.mjs";

const designs = ["Minimal", "Editorial", "Product", "News"];
// Only public entries are resolved from the isolated npm installation.
export async function exercisePacked(root) {
  const imports = designs.map((name) => {
    const pkg = "@pixeleafjs/preset-" + name.toLowerCase();
    return "import {create" + name + 'Gallery} from "' + pkg + '";import "' + pkg + '/style.css";';
  });
  const source = [
    ...imports,
    'import {enhanceGalleries} from "@pixeleafjs/preset-classic";import "@pixeleafjs/preset-classic/style.css";',
    'const items=["a","b"].map(id=>({id,src:"./"+id+".svg",width:800,height:600,title:id}));',
    "const factories=[" + designs.map((name) => "create" + name + "Gallery").join(",") + "];",
    'window.mount=(extra={})=>{const cleanup=enhanceGalleries();const galleries=factories.map((create,i)=>create({container:document.querySelectorAll("main > section")[i],items:[{...items[0],...extra},items[1]],parameter:false}));window.dispose=()=>{for(const gallery of galleries)gallery.destroy();cleanup();};};window.mount();',
  ].join("\n");
  // Vite leaves ordinary anchor hrefs and runtime image URLs unchanged.
  await mkdir(join(root, "public"), { recursive: true });
  for (const id of ["a", "b"])
    await writeFile(
      join(root, "public", id + ".svg"),
      '<svg xmlns="http://www.w3.org/2000/svg" width="800" height="600"><rect width="800" height="600" fill="navy"/></svg>',
    );
  await writeFile(join(root, "main.js"), source);
  await writeFile(
    join(root, "index.html"),
    '<!doctype html><meta name="viewport" content="width=device-width, initial-scale=1"><main><div data-pixeleaf-gallery="lightbox"><a href="./a.svg" data-pixeleaf-width="800" data-pixeleaf-height="600">Classic</a></div>' +
      designs.map(() => "<section></section>").join("") +
      '</main><script type="module" src="./main.js"></script>',
  );
  const config = { root, configFile: false, logLevel: "error" };
  await build(config);
  const server = await preview({ ...config, preview: { host: "127.0.0.1", port: 4188 } });
  try {
    for (const engine of [chromium, firefox, webkit]) {
      const browser = await engine.launch();
      try {
        const page = await browser.newPage({
          viewport: { width: 1024, height: 768 },
          reducedMotion: "reduce",
        });
        const errors = [];
        page.on("pageerror", (error) => errors.push(error.message));
        page.on("response", (response) => {
          if (response.status() >= 400) errors.push(response.url());
        });
        await page.goto(server.resolvedUrls.local[0]);
        await page.getByText("Classic", { exact: true }).click();
        await expect(page.locator("dialog[open] .pl-ui__toolbar")).toBeVisible();
        await expect(page.locator("dialog[open] img.pl-content--image").first()).toBeVisible();
        await page.keyboard.press("Escape");
        await expect(page.locator("dialog[open]")).toHaveCount(0);
        for (const [index, name] of designs.entries()) {
          const root = page.locator("main > section").nth(index);
          const count = name === "News" ? ".pl-news-count" : ".pl-photo-count";
          await expect(root.locator(count)).toHaveText("01 / 02");
          await root.getByRole("button", { name: "Open lightbox" }).click();
          const modal = page.locator("dialog[open]");
          await expect(modal.locator(count)).toHaveText("01 / 02");
          await page.keyboard.press("ArrowRight");
          await expect(modal.locator(count)).toHaveText("02 / 02");
          await page.keyboard.press("Escape");
          await expect(root.locator(count)).toHaveText("02 / 02");
        }
        await page.evaluate(() => globalThis.dispose());
        await expect(page.locator(".pl-preset,dialog")).toHaveCount(0);
        await page.evaluate((extra) => {
          globalThis.document.documentElement.style.fontSize = "200%";
          globalThis.mount(extra);
        }, longPhoto);
        await expect(page.locator(".pl-preset")).toHaveCount(4);
        for (const width of [1440, 390, 320]) {
          await page.setViewportSize({ width, height: 900 });
          for (const [index, name] of designs.entries()) {
            const section = page.locator("main > section").nth(index);
            const geometry = await section.evaluate((root) => ({
              overflow: root.scrollWidth - root.clientWidth,
              imageHeight: root.querySelector(".pl-page-view").clientHeight,
            }));
            assert.ok(
              geometry.overflow <= 1,
              name + " overflow at " + width + ": " + JSON.stringify(geometry),
            );
            assert.ok(geometry.imageHeight > 0, name + " collapsed at " + width);
          }
        }
        const article = page.locator(".pl-photo-editorial .pl-photo-copy");
        await expect(article).toContainText(longPhoto.title);
        await expect(page.locator(".pl-news-caption")).toContainText(longPhoto.credit);
        await expect(page.locator(".pl-photo-name")).toHaveText(longPhoto.title);
        await page.evaluate(() => globalThis.dispose());
        assert.deepEqual(errors, []);
        console.log("External installation browser OK", engine.name());
      } finally {
        await browser.close();
      }
    }
  } finally {
    await server.close();
  }
}
