import type * as Zoom from "@pixeleafjs/zoom-view";
import { required } from "../required.js";
import { expect, test, type Locator, type Page } from "@playwright/test";

async function initializeExample(page: Page, slug: string): Promise<Locator> {
  const example = page.locator(`#${slug}`);
  await example.scrollIntoViewIfNeeded();
  await expect(example).toHaveAttribute("data-initialized", "true");
  return example;
}

async function waitForImage(example: Locator): Promise<Locator> {
  const image = example
    .locator('.pl-page-view__slide[aria-hidden="false"] .pl-content--image')
    .first();
  await expect(image).toBeVisible();
  await expect.poll(async () => (await image.boundingBox())?.width ?? 0).toBeGreaterThan(20);
  return image;
}

async function trackOffset(viewport: Locator): Promise<number> {
  return viewport.evaluate(
    (element) => Number.parseFloat(element.style.getPropertyValue("--pl-track-offset")) || 0,
  );
}

async function waitForPointerIdle(viewport: Locator, minimumIdleMs = 60): Promise<void> {
  await viewport.evaluate(async (element, idleMs) => {
    const lastMove = Number((element as HTMLElement).dataset.lastPointerMoveTime);
    while (performance.now() - lastMove < idleMs) {
      await new Promise<void>((resolve) => requestAnimationFrame(() => resolve()));
    }
  }, minimumIdleMs);
}

test("all 14 examples initialize independently while scrolling", async ({ page }) => {
  const errors: string[] = [];
  page.on("pageerror", (error) => errors.push(error.message));
  await page.goto("/");

  await expect(page.locator("article.example")).toHaveCount(14);
  await expect(page.locator("#demo-tabs, .workbench, .diagnostics")).toHaveCount(0);

  for (const article of await page.locator("article.example").all()) {
    await article.scrollIntoViewIfNeeded();
    await expect(article).toHaveAttribute("data-initialized", "true");
    await expect(article.locator(":scope > .example__surface")).toBeVisible();
  }
  expect(errors).toEqual([]);
});

test("horizontal drag moves the track continuously and exposes the neighbor before release", async ({
  page,
}) => {
  await page.goto("/");
  const example = await initializeExample(page, "inline-gallery");
  await waitForImage(example);
  const viewport = example.locator(".demo-viewport");
  const box = required(await viewport.boundingBox());
  expect(box).not.toBeNull();
  const current = example.locator('.pl-page-view__slide[aria-hidden="false"]');
  const initial = required(await current.boundingBox());
  expect(initial).not.toBeNull();

  const startX = box.x + box.width * 0.6;
  const y = box.y + box.height * 0.5;
  await viewport.evaluate((element) => {
    element.addEventListener("pointermove", () => {
      (element as HTMLElement).dataset.lastPointerMoveTime = String(performance.now());
    });
  });
  await page.mouse.move(startX, y);
  await page.mouse.down();
  await page.mouse.move(startX - 200, y, { steps: 8 });
  await expect
    .poll(async () => ((await current.boundingBox())?.x ?? initial.x) - initial.x)
    .toBeLessThan(-175);
  const dragged = required(await current.boundingBox());
  expect(dragged).not.toBeNull();
  expect(dragged.x - initial.x).toBeGreaterThan(-225);
  expect(dragged.x - initial.x).toBeLessThan(-175);
  const incoming = example
    .locator('.pl-page-view__slide[aria-hidden="true"]')
    .filter({ has: page.locator(".pl-content--image") })
    .first();
  const incomingBox = required(await incoming.boundingBox());
  expect(incomingBox).not.toBeNull();
  expect(incomingBox.x).toBeLessThan(box.x + box.width);
  expect(incomingBox.x + incomingBox.width).toBeGreaterThan(box.x);

  await waitForPointerIdle(viewport);
  await viewport.evaluate((element) => {
    element.addEventListener(
      "pointerup",
      () => {
        const active = element.querySelector<HTMLElement>(
          '.pl-page-view__slide[aria-hidden="false"]',
        );
        if (!active) return;
        element.dataset.releaseX = String(active.getBoundingClientRect().x);
        queueMicrotask(() => {
          element.dataset.releaseSyncX = String(active.getBoundingClientRect().x);
        });
        requestAnimationFrame(() => {
          element.dataset.releaseFrameX = String(active.getBoundingClientRect().x);
        });
      },
      { capture: true, once: true },
    );
  });
  await page.mouse.up();
  await expect.poll(async () => viewport.getAttribute("data-release-frame-x")).not.toBeNull();
  const releaseX = Number(await viewport.getAttribute("data-release-x"));
  const releaseSyncX = Number(await viewport.getAttribute("data-release-sync-x"));
  const firstReleaseFrameX = Number(await viewport.getAttribute("data-release-frame-x"));
  expect(Math.abs(releaseSyncX - releaseX)).toBeLessThan(1.5);
  expect(firstReleaseFrameX).toBeGreaterThanOrEqual(releaseSyncX - 1);
  expect(firstReleaseFrameX).toBeLessThanOrEqual(initial.x + 1);
  await expect
    .poll(async () => Math.abs(((await current.boundingBox())?.x ?? 0) - initial.x), {
      timeout: 1500,
    })
    .toBeLessThan(1.5);
});

test("a committed swipe continues from the drag position without a blank frame", async ({
  page,
}) => {
  await page.goto("/");
  const example = await initializeExample(page, "inline-gallery");
  await waitForImage(example);
  const viewport = example.locator(".demo-viewport");
  const box = required(await viewport.boundingBox());
  const startX = box.x + box.width * 0.8;
  const y = box.y + box.height / 2;
  await page.mouse.move(startX, y);
  await page.mouse.down();
  await page.mouse.move(startX - box.width * 0.62, y, { steps: 12 });
  await expect.poll(() => trackOffset(viewport)).toBeLessThan(-box.width * 0.55);
  await expect
    .poll(() =>
      example.locator(".pl-content--image").evaluateAll(
        (images, viewportBox) =>
          images.filter((image) => {
            const rect = image.getBoundingClientRect();
            const viewport = viewportBox;
            return (
              rect.right > viewport.x &&
              rect.left < viewport.x + viewport.width &&
              rect.bottom > viewport.y &&
              rect.top < viewport.y + viewport.height
            );
          }).length,
        box,
      ),
    )
    .toBeGreaterThanOrEqual(2);
  await page.mouse.up();
  await expect(example.locator(".demo-counter")).toHaveText("2 / 7", { timeout: 1800 });
  await expect(
    example.locator('.pl-page-view__slide[aria-hidden="false"] .pl-content--image'),
  ).toBeVisible();
});

test("a fast reverse flick cancels forward navigation", async ({ page }) => {
  await page.goto("/");
  const example = await initializeExample(page, "inline-gallery");
  await waitForImage(example);
  const viewport = example.locator(".demo-viewport");
  const box = required(await viewport.boundingBox());
  const startX = box.x + Math.min(box.width - 30, 620);
  const y = box.y + box.height / 2;

  await page.mouse.move(startX, y);
  await page.mouse.down();
  await page.mouse.move(startX - 400, y, { steps: 8 });
  await expect.poll(() => trackOffset(viewport)).toBeLessThan(-350);
  await page.mouse.move(startX - 185, y, { steps: 4 });
  await expect.poll(() => trackOffset(viewport)).toBeGreaterThan(-225);
  await page.mouse.up();
  await expect
    .poll(() => viewport.evaluate((element) => element.style.getPropertyValue("--pl-track-offset")))
    .toBe("0px");
  await expect(example.locator(".demo-counter")).toHaveText("1 / 7");
  await expect(example.locator('.pl-page-view__slide[aria-hidden="false"]')).toHaveAttribute(
    "data-slide-id",
    "forest",
  );
});

test("a stationary release drops stale velocity", async ({ page }) => {
  await page.goto("/");
  const example = await initializeExample(page, "inline-gallery");
  await waitForImage(example);
  const viewport = example.locator(".demo-viewport");
  const box = required(await viewport.boundingBox());
  const startX = box.x + Math.min(box.width - 30, 620);
  const y = box.y + box.height / 2;
  await viewport.evaluate((element) => {
    element.addEventListener("pointermove", () => {
      (element as HTMLElement).dataset.lastPointerMoveTime = String(performance.now());
    });
  });

  await page.mouse.move(startX, y);
  await page.mouse.down();
  await page.mouse.move(startX - 180, y, { steps: 5 });
  await expect.poll(() => trackOffset(viewport)).toBeLessThan(-150);
  await waitForPointerIdle(viewport);
  await page.mouse.up();
  await expect
    .poll(() => viewport.evaluate((element) => element.style.getPropertyValue("--pl-track-offset")))
    .toBe("0px");
  await expect(example.locator(".demo-counter")).toHaveText("1 / 7");
  await expect(example.locator('.pl-page-view__slide[aria-hidden="false"]')).toHaveAttribute(
    "data-slide-id",
    "forest",
  );
});

test("a new gesture interrupts a running snap animation without a position jump", async ({
  page,
}) => {
  await page.goto("/");
  const example = await initializeExample(page, "inline-gallery");
  await waitForImage(example);
  const viewport = example.locator(".demo-viewport");
  const box = required(await viewport.boundingBox());
  const current = example.locator('.pl-page-view__slide[aria-hidden="false"]');
  const y = box.y + box.height / 2;
  const start = box.x + box.width * 0.8;
  await page.mouse.move(start, y);
  await page.mouse.down();
  await page.mouse.move(start - box.width * 0.7, y, { steps: 10 });
  const releasedOffset = -box.width * 0.7;
  await expect.poll(() => trackOffset(viewport)).toBeLessThan(releasedOffset + 20);
  await viewport.evaluate((element) => {
    element.addEventListener(
      "pointerup",
      () => {
        const releaseOffset = Number.parseFloat(
          (element as HTMLElement).style.getPropertyValue("--pl-track-offset"),
        );
        (element as HTMLElement).dataset.releaseOffset = String(releaseOffset);
        queueMicrotask(() => {
          const observer = new MutationObserver(() => {
            const currentOffset = Number.parseFloat(
              (element as HTMLElement).style.getPropertyValue("--pl-track-offset"),
            );
            if (currentOffset !== 0 && Math.abs(currentOffset - releaseOffset) > 1) {
              (element as HTMLElement).dataset.firstMotionFrameOffset = String(currentOffset);
              observer.disconnect();
            }
          });
          observer.observe(element, { attributes: true, attributeFilter: ["style"] });
        });
      },
      { once: true },
    );
  });
  await page.mouse.up();
  await expect.poll(() => viewport.getAttribute("data-first-motion-frame-offset")).not.toBeNull();
  const releaseOffset = Number(await viewport.getAttribute("data-release-offset"));
  const firstMotionFrameOffset = Number(
    await viewport.getAttribute("data-first-motion-frame-offset"),
  );
  expect(Math.abs(firstMotionFrameOffset - releaseOffset)).toBeGreaterThan(1);
  expect(firstMotionFrameOffset).not.toBe(0);
  await page.mouse.move(box.x + box.width / 2, y);
  await page.mouse.down();
  const beforeInterrupt = required(await current.boundingBox()).x;
  await viewport.evaluate(
    () => new Promise<void>((resolve) => requestAnimationFrame(() => resolve())),
  );
  const afterInterrupt = required(await current.boundingBox()).x;
  expect(Math.abs(afterInterrupt - beforeInterrupt)).toBeLessThan(2);
  await page.mouse.move(box.x + box.width / 2 + 90, y, { steps: 5 });
  await expect
    .poll(async () => ((await current.boundingBox())?.x ?? afterInterrupt) - afterInterrupt)
    .toBeGreaterThan(70);
  const reversedDelta = ((await current.boundingBox())?.x ?? afterInterrupt) - afterInterrupt;
  expect(reversedDelta).toBeLessThan(110);
  await page.mouse.up();
  await expect(
    example.locator('.pl-page-view__slide[aria-hidden="false"] .pl-content--image'),
  ).toBeVisible();
});

test("axis locking keeps a diagonal horizontal swipe attached to the pointer", async ({ page }) => {
  await page.goto("/");
  const example = await initializeExample(page, "inline-gallery");
  await waitForImage(example);
  const viewport = example.locator(".demo-viewport");
  const box = required(await viewport.boundingBox());
  const current = example.locator('.pl-page-view__slide[aria-hidden="false"]');
  const initial = required(await current.boundingBox());
  const startX = box.x + box.width * 0.65;
  const startY = box.y + box.height * 0.45;
  await page.mouse.move(startX, startY);
  await page.mouse.down();
  await page.mouse.move(startX - 190, startY + 75, { steps: 8 });
  await page.waitForTimeout(30);
  const moved = required(await current.boundingBox());
  expect(moved.x - initial.x).toBeLessThan(-170);
  expect(Math.abs(moved.y - initial.y)).toBeLessThan(1);
  await page.mouse.up();
});

test("RTL swipe and keyboard controls advance in logical order", async ({ page }) => {
  await page.goto("/");
  const example = await initializeExample(page, "rtl");
  await waitForImage(example);
  const viewport = example.locator(".demo-viewport");
  const box = required(await viewport.boundingBox());
  const y = box.y + box.height / 2;
  const start = box.x + box.width * 0.2;
  await page.mouse.move(start, y);
  await page.mouse.down();
  await page.mouse.move(start + box.width * 0.62, y, { steps: 10 });
  await page.mouse.up();
  await expect(example.locator(".demo-counter")).toHaveText("2 / 7");
  await viewport.focus();
  await page.keyboard.press("ArrowLeft");
  await expect(example.locator(".demo-counter")).toHaveText("3 / 7");
});

test("fit geometry centers portrait, square, panorama and small images without cropping", async ({
  page,
}) => {
  await page.goto("/");
  const example = await initializeExample(page, "unknown-dimensions");
  const viewport = example.locator(".demo-viewport");
  for (let index = 0; index < 4; index += 1) {
    const image = await waitForImage(example);
    const [viewportBox, imageBox] = await Promise.all([
      viewport.boundingBox(),
      image.boundingBox(),
    ]);
    if (!viewportBox || !imageBox) throw new Error("Missing viewport or image bounds");
    expect(viewportBox).not.toBeNull();
    expect(imageBox).not.toBeNull();
    expect(imageBox.width).toBeLessThanOrEqual(viewportBox.width + 1);
    expect(imageBox.height).toBeLessThanOrEqual(viewportBox.height + 1);
    expect(
      Math.abs(imageBox.x + imageBox.width / 2 - (viewportBox.x + viewportBox.width / 2)),
    ).toBeLessThanOrEqual(1);
    expect(
      Math.abs(imageBox.y + imageBox.height / 2 - (viewportBox.y + viewportBox.height / 2)),
    ).toBeLessThanOrEqual(1);
    if (index < 3) {
      await example.getByRole("button", { name: /Next slide/ }).click();
      await expect(example.locator(".demo-counter")).toHaveText(`${index + 2} / 4`);
    }
  }
  const slideBoxes = await example.locator(".pl-page-view__slide").evaluateAll((slides) =>
    slides.map((slide) => {
      const rect = slide.getBoundingClientRect();
      return { width: rect.width, height: rect.height };
    }),
  );
  expect(new Set(slideBoxes.map((box) => `${box.width}x${box.height}`)).size).toBe(1);
});

test("cursor-centered double-click zoom keeps its focal point and reset recenters", async ({
  page,
}) => {
  await page.goto("/");
  const example = await initializeExample(page, "standalone-zoom");
  const image = example.locator(".pl-content--image");
  await expect(image).toBeVisible();
  const viewport = example.locator(".pl-zoom-view");
  const viewportBox = required(await viewport.boundingBox());
  const point = {
    x: viewportBox.x + viewportBox.width * 0.68,
    y: viewportBox.y + viewportBox.height * 0.5,
  };
  const before = required(await image.boundingBox());
  const beforeRatio = {
    x: (point.x - before.x) / before.width,
    y: (point.y - before.y) / before.height,
  };
  await page.mouse.dblclick(point.x, point.y, { delay: 70 });
  await page.waitForTimeout(700);
  const after = required(await image.boundingBox());
  const afterRatio = {
    x: (point.x - after.x) / after.width,
    y: (point.y - after.y) / after.height,
  };
  expect(Math.abs(afterRatio.x - beforeRatio.x)).toBeLessThan(0.015);
  expect(Math.abs(afterRatio.y - beforeRatio.y)).toBeLessThan(0.015);
  await example.getByRole("button", { name: "Reset", exact: true }).click();
  await expect
    .poll(async () => {
      const [imageBox, currentViewport] = await Promise.all([
        image.boundingBox(),
        viewport.boundingBox(),
      ]);
      if (!imageBox || !currentViewport) return 100;
      return Math.max(
        Math.abs(imageBox.x + imageBox.width / 2 - (currentViewport.x + currentViewport.width / 2)),
        Math.abs(
          imageBox.y + imageBox.height / 2 - (currentViewport.y + currentViewport.height / 2),
        ),
      );
    })
    .toBeLessThanOrEqual(1);
});

test("quarter-turn rotation and coordinate conversion preserve the focal point through geometry changes", async ({
  page,
}) => {
  await page.goto("/");
  const result = await page.evaluate(async () => {
    const modulePath = "/@id/@pixeleafjs/zoom-view";
    const { ZoomView } = (await import(modulePath)) as typeof Zoom;
    const host = document.createElement("div");
    host.style.cssText = "position:fixed;left:0;top:0;width:600px;height:400px";
    document.body.append(host);
    const content = {
      type: "image",
      intrinsicSize: { width: 1800, height: 1200 },
      mount: () => {
        const element = document.createElement("div");
        element.className = "pl-content--image";
        return element;
      },
      destroy: () => undefined,
    };
    const zoom = new ZoomView({ content, viewportElement: host });
    const ready = new Promise<void>((resolve) => {
      zoom.on("ready", () => resolve());
    });
    zoom.mount();
    await ready;

    const rotations = [];
    for (const rotation of [0, 90, 180, 270] as const) {
      zoom.setRotation(rotation);
      const child = zoom.contentElement.firstElementChild;
      if (!child) throw new Error("Missing rotated content");
      const rect = child.getBoundingClientRect();
      rotations.push({
        rotation,
        fit: zoom.state.value.levels.fit,
        width: rect.width,
        height: rect.height,
      });
    }

    const contentPoint = { x: 1240, y: 460 };
    const viewportPoint = zoom.contentToViewport(contentPoint);
    const roundTrip = zoom.viewportToContent(viewportPoint);
    const inverseError = Math.max(
      Math.abs(roundTrip.x - contentPoint.x),
      Math.abs(roundTrip.y - contentPoint.y),
    );

    zoom.zoomTo(1);
    zoom.panTo({ x: 80, y: -180 });
    const before = zoom.viewportToContent({ x: 300, y: 200 });
    const focalRatio = { x: before.x / 1800, y: before.y / 1200 };
    host.style.width = "500px";
    host.style.height = "360px";
    await new Promise<void>((resolve) =>
      requestAnimationFrame(() => requestAnimationFrame(() => resolve())),
    );
    const afterResize = zoom.viewportToContent({ x: 250, y: 180 });
    const resizeError = Math.max(
      Math.abs(afterResize.x / 1800 - focalRatio.x),
      Math.abs(afterResize.y / 1200 - focalRatio.y),
    );

    zoom.setContentSize({ width: 2400, height: 1600 });
    const afterDimensions = zoom.viewportToContent({ x: 250, y: 180 });
    const dimensionError = Math.max(
      Math.abs(afterDimensions.x / 2400 - focalRatio.x),
      Math.abs(afterDimensions.y / 1600 - focalRatio.y),
    );
    zoom.destroy();
    return { rotations, inverseError, resizeError, dimensionError };
  });

  const expectedRotations = [
    { rotation: 0, fit: 1 / 3, width: 600, height: 400 },
    { rotation: 90, fit: 2 / 9, width: 800 / 3, height: 400 },
    { rotation: 180, fit: 1 / 3, width: 600, height: 400 },
    { rotation: 270, fit: 2 / 9, width: 800 / 3, height: 400 },
  ];
  for (const [index, actual] of result.rotations.entries()) {
    const expected = required(expectedRotations[index]);
    expect(actual.rotation).toBe(expected.rotation);
    expect(actual.fit).toBeCloseTo(expected.fit, 8);
    expect(actual.width).toBeCloseTo(expected.width, 3);
    expect(actual.height).toBeCloseTo(expected.height, 3);
  }
  expect(result.inverseError).toBeLessThan(1e-8);
  expect(result.resizeError).toBeLessThan(1e-8);
  expect(result.dimensionError).toBeLessThan(1e-8);
});

test("cached slides remain fitted after backward navigation and viewport resizing", async ({
  page,
}) => {
  await page.goto("/");
  const example = await initializeExample(page, "unknown-dimensions");
  await waitForImage(example);
  await example.getByRole("button", { name: /Next slide/ }).click();
  await expect(example.locator(".demo-counter")).toHaveText("2 / 4");
  await example.getByRole("button", { name: /Previous slide/ }).click();
  await expect(example.locator(".demo-counter")).toHaveText("1 / 4");
  await page.setViewportSize({ width: 900, height: 760 });
  await example.scrollIntoViewIfNeeded();
  const image = await waitForImage(example);
  const viewport = example.locator(".demo-viewport");
  await expect
    .poll(async () => {
      const [viewportBox, imageBox] = await Promise.all([
        viewport.boundingBox(),
        image.boundingBox(),
      ]);
      if (!viewportBox || !imageBox) return 100;
      return Math.max(
        Math.abs(imageBox.x + imageBox.width / 2 - (viewportBox.x + viewportBox.width / 2)),
        Math.abs(imageBox.y + imageBox.height / 2 - (viewportBox.y + viewportBox.height / 2)),
      );
    })
    .toBeLessThanOrEqual(1);
});

test("classic dialog supports keyboard navigation, locks scroll and restores focus", async ({
  page,
}) => {
  await page.goto("/");
  const example = await initializeExample(page, "classic-lightbox");
  const first = example.locator(".thumbnail-grid a").first();
  const scrollY = await page.evaluate(() => window.scrollY);
  await first.click();
  const dialog = page.locator("dialog[open]");
  await expect(dialog).toBeVisible();
  const image = dialog.locator('.pl-page-view__slide[aria-hidden="false"] .pl-content--image');
  await expect(image).toBeVisible();
  await expect(dialog).toBeFocused();
  const [viewportBox, imageBox] = await Promise.all([
    dialog.locator(".pl-dialog__viewport").boundingBox(),
    image.boundingBox(),
  ]);
  if (!viewportBox || !imageBox) throw new Error("Missing viewport or image bounds");
  expect(imageBox.width).toBeLessThanOrEqual(viewportBox.width + 1);
  expect(imageBox.height).toBeLessThanOrEqual(viewportBox.height + 1);
  await expect(page.locator("body")).toHaveClass(/pl-scroll-locked/);
  await page.keyboard.press("ArrowRight");
  await expect(dialog.locator(".pl-ui__counter")).toHaveText("2 / 6");
  await page.mouse.wheel(0, 500);
  expect(await page.evaluate(() => window.scrollY)).toBe(scrollY);
  await page.keyboard.press("Escape");
  await expect(dialog).toHaveCount(0);
  await expect(page.locator("body")).not.toHaveClass(/pl-scroll-locked/);
  expect(await page.evaluate(() => window.scrollY)).toBe(scrollY);
  await expect(first).toBeFocused();
});

test("classic dialog restores focus to a neighboring thumbnail when its trigger is removed", async ({
  page,
}) => {
  await page.goto("/");
  const example = await initializeExample(page, "classic-lightbox");
  const thumbnails = example.locator(".thumbnail-grid a");
  await thumbnails.nth(1).click();
  const dialog = page.locator("dialog[open]");
  await expect(dialog).toBeVisible();
  await thumbnails.nth(1).evaluate((element) => element.remove());

  await page.keyboard.press("Escape");

  await expect(dialog).toHaveCount(0);
  await expect(thumbnails.nth(1)).toBeFocused();
});

test("classic lightbox survives repeated open and close cycles", async ({ page }) => {
  await page.goto("/");
  const example = await initializeExample(page, "classic-lightbox");
  const first = example.locator(".thumbnail-grid a").first();
  for (let cycle = 0; cycle < 3; cycle += 1) {
    await first.click();
    await expect(page.locator("dialog[open]")).toBeVisible();
    await expect(
      page.locator('dialog[open] .pl-page-view__slide[aria-hidden="false"] .pl-content--image'),
    ).toBeVisible();
    await page.keyboard.press("Escape");
    await expect(page.locator("dialog[open]")).toHaveCount(0);
    await expect(first).toBeFocused();
  }
});

test("50 reduced-motion lightbox cycles leave no dialogs, scroll locks or page errors", async ({
  page,
}) => {
  const errors: string[] = [];
  page.on("pageerror", (error) => errors.push(error.message));
  await page.emulateMedia({ reducedMotion: "reduce" });
  await page.goto("/");
  const example = await initializeExample(page, "classic-lightbox");
  const first = example.locator(".thumbnail-grid a").first();
  for (let cycle = 0; cycle < 50; cycle += 1) {
    await first.click();
    await expect(page.locator("dialog[open]")).toBeVisible();
    await page.keyboard.press("Escape");
    await expect(page.locator("dialog[open]")).toHaveCount(0);
  }
  await expect(page.locator("dialog.pl-dialog")).toHaveCount(0);
  await expect(page.locator("body")).not.toHaveClass(/pl-scroll-locked/);
  await expect(first).toBeFocused();
  expect(errors).toEqual([]);
});

test("concurrent controls converge to one visible slide without residual transforms", async ({
  page,
}) => {
  await page.goto("/");
  const example = await initializeExample(page, "inline-gallery");
  await waitForImage(example);
  await example.evaluate((root) => {
    const buttons = [...root.querySelectorAll<HTMLButtonElement>(".example__controls button")];
    const previous = buttons.find((button) => button.textContent.includes("Previous"));
    const next = buttons.find((button) => button.textContent.includes("Next"));
    for (let index = 0; index < 6; index += 1) next?.click();
    for (let index = 0; index < 3; index += 1) previous?.click();
  });
  await expect(example.locator(".demo-counter")).toHaveText("4 / 7");
  await expect(
    example.locator('.pl-page-view__slide[aria-hidden="false"] .pl-content--image'),
  ).toBeVisible();
  await expect(example.locator('.pl-page-view__slide[aria-hidden="false"]')).toHaveCount(1);
  await expect
    .poll(() =>
      example
        .locator(".demo-viewport")
        .evaluate((element) => element.style.getPropertyValue("--pl-track-offset")),
    )
    .toBe("0px");
  await expect
    .poll(async () =>
      Number(await example.locator("[data-role='diagnostics'] dd").nth(5).textContent()),
    )
    .toBe(0);
});

test("two rapid mixed-media Next interactions preserve both inputs and activate the video slide", async ({
  page,
}) => {
  await page.goto("/");
  const example = await initializeExample(page, "mixed-media");
  await waitForImage(example);
  await example.evaluate((root) => {
    const next = [...root.querySelectorAll<HTMLButtonElement>(".example__controls button")].find(
      (button) => button.textContent.includes("Next"),
    );
    next?.click();
    next?.click();
  });
  await expect(example.locator(".demo-counter")).toHaveText("3 / 3");
  const active = example.locator('.pl-page-view__slide[aria-hidden="false"]');
  await expect(active).toHaveAttribute("data-slide-id", "mixed-video");
  await expect(active.locator("video[controls]")).toBeVisible();
  await expect.poll(() => trackOffset(example.locator(".demo-viewport"))).toBe(0);
});

test("classic inline link opens the requested high-resolution slide", async ({ page }) => {
  await page.goto("/");
  const example = await initializeExample(page, "classic-lightbox");
  const inlineLink = example.getByRole("link", { name: /Open the panoramic photograph/ });
  await inlineLink.click();
  const dialog = page.locator("dialog[open]");
  await expect(dialog).toBeVisible();
  await expect(dialog.locator(".pl-ui__counter")).toHaveText("4 / 6");
  await expect(dialog.locator(".pl-ui__caption")).toHaveText("Panoramic ridge");
  const activeImage = dialog.locator(
    '.pl-page-view__slide[aria-hidden="false"] .pl-content--image',
  );
  await expect(activeImage).toHaveAttribute("src", /ridge-panorama\.jpg$/);
  await expect
    .poll(() => activeImage.evaluate((image) => (image as HTMLImageElement).naturalWidth))
    .toBe(2000);
  await page.keyboard.press("Escape");
  await expect(dialog).toHaveCount(0);
  await expect(inlineLink).toBeFocused();
});

test("virtual collection stays bounded at first, middle and last positions", async ({ page }) => {
  await page.goto("/");
  const example = await initializeExample(page, "virtual-gallery");
  await waitForImage(example);
  for (const name of ["First", "Middle", "Last"]) {
    await example.getByRole("button", { name, exact: true }).click();
    await expect
      .poll(async () => example.locator(".pl-page-view__slide").count(), { timeout: 2000 })
      .toBeLessThanOrEqual(4);
  }
  await expect(example.locator(".demo-counter")).toHaveText("100000 / 100000");
});

test("virtual gallery jump input stays synchronized and validates the full one-based range", async ({
  page,
}) => {
  await page.goto("/");
  const example = await initializeExample(page, "virtual-gallery");
  await waitForImage(example);
  const input = example.getByLabel("Item index from 1 to 100000");
  const counter = example.locator(".demo-counter");
  await expect(input).toHaveValue("1");
  await expect(counter).toHaveText("1 / 100000");

  await example.getByRole("button", { name: "Middle", exact: true }).click();
  await expect(input).toHaveValue("50000");
  await expect(counter).toHaveText("50000 / 100000");
  await input.fill("100000");
  await input.press("Enter");
  await expect(input).toHaveValue("100000");
  await expect(counter).toHaveText("100000 / 100000");

  for (const invalid of ["", "-1", "1.5", "100001"]) {
    await input.fill(invalid);
    await example.getByRole("button", { name: "Jump", exact: true }).click();
    await expect(input).toHaveAttribute("aria-invalid", "true");
    await expect(counter).toHaveText("100000 / 100000");
  }
  await input.fill("37");
  await input.press("Enter");
  await expect(counter).toHaveText("37 / 100000");
  await expect(input).toHaveValue("37");
  await example.getByRole("button", { name: "First", exact: true }).click();
  await expect(input).toHaveValue("1");
  await expect(counter).toHaveText("1 / 100000");
});

test("dynamic collection actions update size and preserve a visible active slide", async ({
  page,
}) => {
  await page.goto("/");
  const example = await initializeExample(page, "dynamic-collections");
  await waitForImage(example);
  await expect(example.locator(".collection-size")).toHaveText("5 items");
  await example.getByRole("button", { name: "Prepend" }).click();
  await expect(example.locator(".collection-size")).toHaveText("6 items");
  await example.getByRole("button", { name: "Replace current" }).click();
  await example.getByRole("button", { name: "Remove current" }).click();
  await expect(example.locator(".collection-size")).toHaveText("5 items");
  await expect(
    example.locator('.pl-page-view__slide[aria-hidden="false"] .pl-content--image'),
  ).toBeVisible();
});

test("mobile vertical scrolling is not hijacked over an inline gallery", async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await page.goto("/");
  const example = await initializeExample(page, "inline-gallery");
  await waitForImage(example);
  const box = required(await example.locator(".demo-viewport").boundingBox());
  await page.mouse.move(box.x + box.width / 2, box.y + box.height / 2);
  const before = await page.evaluate(() => scrollY);
  await page.mouse.wheel(0, 420);
  await expect.poll(() => page.evaluate(() => scrollY)).toBeGreaterThan(before + 100);
});

test("Classic toolbar initializes caption, zoom and fullscreen without page errors", async ({
  page,
}) => {
  const errors: string[] = [];
  page.on("pageerror", (error) => errors.push(error.message));
  await page.goto("/");
  const example = await initializeExample(page, "classic-lightbox");
  await expect(example.locator(".thumbnail-grid a")).toHaveCount(6);
  await example.locator(".thumbnail-grid a").first().click();
  const dialog = page.locator("dialog[open]");
  await expect(dialog).toBeVisible();
  await expect(dialog.locator(".pl-ui__counter")).toHaveText("1 / 6");
  await expect(dialog.locator(".pl-ui__caption")).toHaveText("Forest light");

  const zoom = dialog.getByRole("button", { name: "Toggle zoom" });
  await expect(zoom).toBeEnabled();
  await zoom.click();
  await expect(zoom).toHaveAttribute("aria-pressed", "true");
  await zoom.click();
  await expect(zoom).toHaveAttribute("aria-pressed", "false");

  const fullscreen = dialog.getByRole("button", { name: "Toggle fullscreen" });
  if (await fullscreen.isEnabled()) {
    await fullscreen.click();
    await expect
      .poll(() =>
        page.evaluate(
          () => document.fullscreenElement?.classList.contains("pl-dialog__viewport") ?? false,
        ),
      )
      .toBe(true);
    await fullscreen.click();
    await expect.poll(() => page.evaluate(() => document.fullscreenElement === null)).toBe(true);
  }
  await dialog.getByRole("button", { name: "Close gallery" }).click();
  await expect(dialog).toHaveCount(0);
  expect(errors).toEqual([]);
});

test("mixed, async, headless, crossfade, history and autoplay controls work consecutively without interference", async ({
  page,
}) => {
  await page.goto("/");

  const mixed = await initializeExample(page, "mixed-media");
  await waitForImage(mixed);
  await mixed.getByRole("button", { name: "Next →", exact: true }).click();
  await expect(mixed.locator(".demo-counter")).toHaveText("2 / 3");
  const input = mixed.getByPlaceholder("Type here…");
  await input.fill("native input remains usable");
  await expect(input).toHaveValue("native input remains usable");
  await mixed.getByRole("button", { name: "Next →", exact: true }).click();
  await expect(mixed.locator("video[controls]")).toBeVisible();

  const asyncExample = await initializeExample(page, "async-metadata");
  await waitForImage(asyncExample);
  await asyncExample.getByRole("button", { name: "Rapid next ×4" }).click();
  await page.waitForTimeout(150);
  await expect(
    asyncExample.locator('.pl-page-view__slide[aria-hidden="false"] .pl-content--image'),
  ).toBeVisible();
  await expect(asyncExample.locator(".demo-counter")).toHaveText("5 / 7", { timeout: 5000 });

  const headless = await initializeExample(page, "headless-ui");
  await waitForImage(headless);
  await headless.getByRole("button", { name: "NEXT", exact: true }).click();
  await expect(headless.locator(".headless-panel strong")).toHaveText("02 / 07");

  const crossfade = await initializeExample(page, "crossfade");
  await waitForImage(crossfade);
  await crossfade.getByLabel("Transition duration in milliseconds").fill("100");
  await crossfade.getByRole("button", { name: "Next both" }).click();
  await expect(crossfade.locator(".pl-ui__counter")).toHaveText(["2 / 7", "2 / 7"]);

  await page.evaluate(() =>
    history.replaceState(history.state, "", `${location.pathname}${location.search}#history`),
  );
  const historyExample = await initializeExample(page, "history");
  await waitForImage(historyExample);
  await expect
    .poll(() => page.evaluate(() => new URL(location.href).searchParams.get("pl-slide")))
    .toBeNull();
  await historyExample.getByRole("button", { name: "Next →", exact: true }).click();
  await expect
    .poll(() => page.evaluate(() => new URL(location.href).searchParams.get("pl-slide")))
    .toBe("mountain");
  await historyExample.getByRole("button", { name: "Next →", exact: true }).click();
  await expect
    .poll(() => page.evaluate(() => new URL(location.href).searchParams.get("pl-slide")))
    .toBe("lake");
  await page.goBack();
  await expect(historyExample.locator(".demo-counter")).toHaveText("2 / 7");
  await expect
    .poll(() => page.evaluate(() => new URL(location.href).searchParams.get("pl-slide")))
    .toBe("mountain");
  await page.goBack();
  await expect(historyExample.locator(".demo-counter")).toHaveText("1 / 7");
  await expect
    .poll(() => page.evaluate(() => new URL(location.href).searchParams.get("pl-slide")))
    .toBeNull();
  await expect.poll(() => page.evaluate(() => location.hash)).toBe("#history");
  await page.goForward();
  await expect(historyExample.locator(".demo-counter")).toHaveText("2 / 7");
  await page.goForward();
  await expect(historyExample.locator(".demo-counter")).toHaveText("3 / 7");
  await expect
    .poll(() => page.evaluate(() => new URL(location.href).searchParams.get("pl-slide")))
    .toBe("lake");

  const autoplay = await initializeExample(page, "autoplay");
  await waitForImage(autoplay);
  await autoplay.getByLabel("Autoplay interval").selectOption("1200");
  await autoplay.getByRole("button", { name: "▶ Play" }).click();
  await expect(autoplay.locator(".demo-counter")).toHaveText("2 / 7", { timeout: 2500 });
  await autoplay.getByRole("button", { name: "Pause", exact: true }).click();
  const pausedCounter = await autoplay.locator(".demo-counter").textContent();
  await page.waitForTimeout(1400);
  await expect(autoplay.locator(".demo-counter")).toHaveText(pausedCounter ?? "");
});

test("settles a click that interrupts the spring without starting a pan", async ({ page }) => {
  await page.goto("/");
  const example = await initializeExample(page, "inline-gallery");
  await waitForImage(example);
  const viewport = example.locator(".demo-viewport");
  await viewport.scrollIntoViewIfNeeded();
  const box = required(await viewport.boundingBox());
  await page.mouse.move(box.x + box.width * 0.35, box.y + box.height * 0.5);
  await viewport.press("ArrowRight");
  await page.waitForFunction(
    () =>
      Math.abs(
        parseFloat(
          document
            .querySelector<HTMLElement>("#inline-gallery .demo-viewport")
            ?.style.getPropertyValue("--pl-track-offset") ?? "",
        ),
      ) > 30,
  );
  await page.mouse.down();
  const held = await trackOffset(viewport);
  expect(Math.abs(held)).toBeGreaterThan(1);
  await viewport.evaluate(
    () => new Promise<void>((resolve) => requestAnimationFrame(() => resolve())),
  );
  expect(await trackOffset(viewport)).toBeCloseTo(held);
  await page.mouse.up();
  await expect.poll(() => trackOffset(viewport)).toBe(0);
  const active = example.locator('.pl-page-view__slide[aria-hidden="false"]');
  expect(required(await active.boundingBox()).x).toBeCloseTo(box.x, 0);
});

test("switches official presets and resets the gallery", async ({ page }) => {
  await page.goto("/");
  const example = await initializeExample(page, "presets");
  await example.locator("[data-preset-preview]").nth(1).click();
  await expect(example.locator(".pl-photo-count")).toHaveText(/^02 \//);
  for (const name of ["Editorial", "Product", "News", "Minimal"]) {
    await example.locator(".example__controls").getByRole("button", { name, exact: true }).click();
    await expect(example.locator(".pl-preset")).toHaveCount(1);
    await waitForImage(example);
    await expect(example.locator(".pl-photo-count, .pl-news-count")).toHaveText(/^02 \//);
  }
  await example.locator(".reset-button").click();
  await expect(example.locator(".pl-photo-minimal")).toHaveCount(1);
});
