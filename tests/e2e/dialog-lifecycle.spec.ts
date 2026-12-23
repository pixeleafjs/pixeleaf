import type * as Core from "@pixeleafjs/core";
import type * as Zoom from "@pixeleafjs/zoom-view";
import type * as Dialog from "@pixeleafjs/dialog";
import type * as Page from "@pixeleafjs/page-view";
import { resolve } from "node:path";
import { expect, test } from "@playwright/test";

test("dialog reopen during animation keeps a single keyboard session", async ({ page }) => {
  await page.goto("/");
  const result = await page.evaluate(
    async (entry) => {
      const { GalleryDialog } = (await import(entry)) as typeof Dialog;
      const element = document.createElement("div");
      let keys = 0;
      element.addEventListener("keydown", () => {
        keys++;
      });
      const dialog = new GalleryDialog({
        view: {
          element,
          mount: (parent) => parent.append(element),
          destroy: () => element.remove(),
        },
        transitionDuration: 40,
      });
      try {
        await dialog.open();
        const closing = dialog.close();
        await dialog.open();
        await closing;
        dialog.element.dispatchEvent(new KeyboardEvent("keydown", { key: "ArrowRight" }));
        return { keys, open: dialog.element.open };
      } finally {
        dialog.destroy();
      }
    },
    "/@fs/" + resolve("packages/dialog/src/index.ts").replaceAll("\\", "/"),
  );
  expect(result).toEqual({ keys: 1, open: true });
});

test("report failures during navigation and native Escape without page errors", async ({
  page,
}) => {
  const errors: Error[] = [];
  page.on("pageerror", (error) => errors.push(error));
  await page.goto("/");
  await page.evaluate(
    async ([dialogEntry, pageEntry]) => {
      const { GalleryDialog } = (await import(dialogEntry)) as typeof Dialog;
      const { PageView } = (await import(pageEntry)) as typeof Page;
      const gallery = new PageView({
        viewportElement: document.createElement("div"),
        slideCount: 3,
        transition: "instant",
        slideRenderer: () => document.createElement("div"),
      });
      const dialog = new GalleryDialog({ view: gallery, transitionDuration: 0 });
      dialog.element.id = "failure-test";
      const change = new Error("change");
      const close = new Error("beforeclose");
      const original = console.error;
      console.error = (...args: unknown[]) => {
        if (args.includes(change)) dialog.element.dataset.change = "reported";
        if (args.includes(close)) {
          dialog.element.dataset.close = "reported";
          console.error = original;
        }
        original(...args);
      };
      dialog.once("beforeclose", () => {
        throw close;
      });
      await dialog.open();
      gallery.once("change", () => {
        throw change;
      });
      gallery.next();
    },
    [
      "/@fs/" + resolve("packages/dialog/src/index.ts").replaceAll("\\", "/"),
      "/@fs/" + resolve("packages/page-view/src/index.ts").replaceAll("\\", "/"),
    ] as const,
  );
  const dialog = page.locator("#failure-test");
  await expect(dialog).toHaveAttribute("data-change", "reported");
  await page.keyboard.press("Escape");
  await expect(dialog).toHaveAttribute("data-close", "reported");
  await expect(dialog).not.toHaveAttribute("open");
  await expect(page.locator("body")).not.toHaveClass(/pl-scroll-locked/);
  expect(errors).toEqual([]);
});

test("pauses a real video on deselection, caching and dialog close", async ({ page }) => {
  await page.goto("/");
  await page.emulateMedia({ reducedMotion: "reduce" });
  const result = await page.evaluate(
    async ([dialogEntry, pageEntry, zoomEntry, coreEntry]) => {
      const { GalleryDialog } = (await import(dialogEntry)) as typeof Dialog;
      const { PageView } = (await import(pageEntry)) as typeof Page;
      const { ZoomView } = (await import(zoomEntry)) as typeof Zoom;
      const { VideoContent } = (await import(coreEntry)) as typeof Core;
      const gallery = new PageView({
        viewportElement: document.createElement("div"),
        slideCount: 4,
        preload: 1,
        transition: "instant",
        slideRenderer: ({ index }) =>
          index === 0
            ? new ZoomView({
                content: new VideoContent({ src: "/assets/sample.webm" }, { muted: true }),
              })
            : document.createElement("div"),
      });
      const dialog = new GalleryDialog({ view: gallery });
      const go = async (index: number): Promise<void> => {
        const changed = new Promise<void>((resolve) => gallery.once("change", () => resolve()));
        gallery.goTo(index);
        await changed;
      };
      try {
        await dialog.open();
        const video = gallery.element.querySelector("video");
        if (!video) throw new Error("Missing mounted video");
        await video.play();
        await go(1);
        const neighbor = [video.paused, video.isConnected];
        await go(0);
        await video.play();
        await go(3);
        const cached = [video.paused, video.isConnected];
        await go(0);
        await video.play();
        await dialog.close();
        return { neighbor, cached, closed: video.paused };
      } finally {
        dialog.destroy();
      }
    },
    ["dialog", "page-view", "zoom-view", "core"].map(
      (name) => "/@fs/" + resolve("packages", name, "src/index.ts").replaceAll("\\", "/"),
    ) as [string, string, string, string],
  );
  expect(result).toEqual({ neighbor: [true, true], cached: [true, false], closed: true });
});
