import type * as Classic from "@pixeleafjs/preset-classic";
import { resolve } from "node:path";
import { expect, test } from "@playwright/test";

test("retries a corrected inline index before the first disposer runs", async ({ page }) => {
  await page.goto("/");
  const errors: Error[] = [];
  page.on("pageerror", (error) => errors.push(error));
  await page.evaluate(
    async (entry) => {
      const { enhanceGalleries } = (await import(entry)) as typeof Classic;
      const host = document.createElement("section");
      const root = document.createElement("div");
      root.dataset.pixeleafGallery = "inline";
      root.dataset.pixeleafIndex = "5";
      root.innerHTML = '<a href="/assets/lake-square.jpg">One</a>';
      host.id = "retry-inline";
      host.append(root);
      document.body.prepend(host);
      const invalid = enhanceGalleries(host);
      root.dataset.pixeleafIndex = "0";
      const dispose = enhanceGalleries(host);
      enhanceGalleries(host)();
      invalid();
      host.addEventListener("dispose", dispose);
      host.addEventListener("retry", () => {
        host.addEventListener("dispose", enhanceGalleries(host));
      });
      root.scrollIntoView();
    },
    "/@fs/" + resolve("packages/preset-classic/src/index.ts").replaceAll("\\", "/"),
  );
  const host = page.locator("#retry-inline");
  const viewport = host.locator(".pl-html__viewport");
  await expect(viewport).toHaveCount(1);
  await host.dispatchEvent("dispose");
  await expect(viewport).toHaveCount(0);
  await host.dispatchEvent("retry");
  await expect(viewport).toHaveCount(1);
  await host.dispatchEvent("dispose");
  await expect(viewport).toHaveCount(0);
  await expect(host.locator("a")).toHaveAttribute("href", "/assets/lake-square.jpg");
  expect(errors).toEqual([]);
});
