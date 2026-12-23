import { expect, test, type CDPSession, type Locator, type Page } from "@playwright/test";
import { mountArticles } from "../articles.js";
import { required } from "../required.js";

interface TouchPoint {
  x: number;
  y: number;
  id: number;
}

async function initialize(page: Page, slug: string): Promise<Locator> {
  const example = page.locator(`#${slug}`);
  await example.scrollIntoViewIfNeeded();
  await expect(example).toHaveAttribute("data-initialized", "true");
  return example;
}

async function touch(
  session: CDPSession,
  type: "touchStart" | "touchMove" | "touchEnd" | "touchCancel",
  points: TouchPoint[],
): Promise<void> {
  await session.send("Input.dispatchTouchEvent", {
    type,
    touchPoints: points.map((point) => ({ ...point, radiusX: 2, radiusY: 2, force: 1 })),
  });
}

async function swipe(
  session: CDPSession,
  from: TouchPoint,
  to: TouchPoint,
  steps = 8,
): Promise<void> {
  await touch(session, "touchStart", [from]);
  for (let step = 1; step <= steps; step += 1) {
    await touch(session, "touchMove", [
      {
        id: from.id,
        x: from.x + ((to.x - from.x) * step) / steps,
        y: from.y + ((to.y - from.y) * step) / steps,
      },
    ]);
    await new Promise((resolve) => setTimeout(resolve, 12));
  }
  await touch(session, "touchEnd", []);
}

test.beforeEach(async ({ page, browserName }) => {
  test.skip(
    browserName !== "chromium",
    "CDP touch injection is Chromium-specific; pointer coverage runs in Firefox/WebKit",
  );
  const session = await page.context().newCDPSession(page);
  await session.send("Emulation.setTouchEmulationEnabled", { enabled: true, maxTouchPoints: 5 });
  await session.detach();
  await page.setViewportSize({ width: 390, height: 844 });
});

test("real emulated touch preserves vertical page scrolling and recognizes horizontal inline swipes", async ({
  page,
}) => {
  await page.goto("/");
  const example = await initialize(page, "inline-gallery");
  const viewport = example.locator(".demo-viewport");
  await expect(viewport.locator(".pl-content--image").first()).toBeVisible();
  const session = await page.context().newCDPSession(page);
  await session.send("Emulation.setTouchEmulationEnabled", { enabled: true, maxTouchPoints: 5 });
  let box = required(await viewport.boundingBox());
  const before = await page.evaluate(() => scrollY);
  await swipe(
    session,
    { id: 1, x: box.x + box.width / 2, y: box.y + box.height * 0.7 },
    { id: 1, x: box.x + box.width / 2 + 8, y: box.y + box.height * 0.2 },
  );
  await expect.poll(() => page.evaluate(() => scrollY)).toBeGreaterThan(before + 60);

  await example.scrollIntoViewIfNeeded();
  box = required(await viewport.boundingBox());
  await swipe(
    session,
    { id: 2, x: box.x + box.width * 0.82, y: box.y + box.height / 2 },
    { id: 2, x: box.x + box.width * 0.18, y: box.y + box.height / 2 + 10 },
  );
  await expect(example.locator(".demo-counter")).toHaveText("2 / 7");
  await session.detach();
});

test("pinch, two-finger movement, pointer cancellation and double tap maintain coherent zoom state", async ({
  page,
}) => {
  await page.goto("/");
  const example = await initialize(page, "standalone-zoom");
  const viewport = example.locator(".pl-zoom-view");
  const image = viewport.locator(".pl-content--image");
  await expect(image).toBeVisible();
  const session = await page.context().newCDPSession(page);
  await session.send("Emulation.setTouchEmulationEnabled", { enabled: true, maxTouchPoints: 5 });
  const box = required(await viewport.boundingBox());
  const initial = required(await image.boundingBox());
  const center = { x: box.x + box.width * 0.55, y: box.y + box.height * 0.5 };

  await touch(session, "touchStart", [
    { id: 1, x: center.x - 35, y: center.y },
    { id: 2, x: center.x + 35, y: center.y },
  ]);
  for (let distance = 55; distance <= 125; distance += 14) {
    await touch(session, "touchMove", [
      { id: 1, x: center.x - distance, y: center.y + 10 },
      { id: 2, x: center.x + distance, y: center.y + 10 },
    ]);
    await page.waitForTimeout(16);
  }
  await touch(session, "touchEnd", []);
  await expect
    .poll(async () => (await image.boundingBox())?.width ?? 0)
    .toBeGreaterThan(initial.width * 1.25);

  const zoomed = required(await image.boundingBox());
  await swipe(
    session,
    { id: 3, x: center.x, y: center.y },
    { id: 3, x: center.x + 70, y: center.y + 35 },
    6,
  );
  await expect
    .poll(async () => (await image.boundingBox())?.x ?? zoomed.x)
    .toBeGreaterThan(zoomed.x + 15);

  await touch(session, "touchStart", [{ id: 4, x: center.x, y: center.y }]);
  await touch(session, "touchMove", [{ id: 4, x: center.x - 80, y: center.y }]);
  await touch(session, "touchCancel", []);
  await expect(image).toBeVisible();

  await example.getByRole("button", { name: "Fit", exact: true }).click();
  await page.waitForTimeout(350);
  for (let tap = 0; tap < 2; tap += 1) {
    await touch(session, "touchStart", [{ id: 10 + tap, ...center }]);
    await touch(session, "touchEnd", []);
    await page.waitForTimeout(80);
  }
  await expect
    .poll(async () => (await image.boundingBox())?.width ?? 0)
    .toBeGreaterThan(initial.width * 1.2);
  await session.detach();
});

test("pan and pinch take over from an interrupted zoom animation", async ({ page }) => {
  await page.goto("/");
  const example = await initialize(page, "standalone-zoom");
  const viewport = example.locator(".pl-zoom-view");
  const image = viewport.locator(".pl-content--image");
  await expect(image).toBeVisible();
  const session = await page.context().newCDPSession(page);
  await session.send("Emulation.setTouchEmulationEnabled", { enabled: true, maxTouchPoints: 5 });
  const box = required(await viewport.boundingBox());
  const initial = required(await image.boundingBox());
  const center = { x: box.x + box.width / 2, y: box.y + box.height / 2 };

  await example.getByRole("button", { name: "Original size", exact: true }).click();
  await expect
    .poll(async () => (await image.boundingBox())?.width ?? 0)
    .toBeGreaterThan(initial.width * 1.15);
  const beforePan = required(await image.boundingBox());
  await swipe(
    session,
    { id: 4, x: center.x, y: center.y },
    { id: 4, x: center.x + 70, y: center.y },
    6,
  );
  const afterPan = required(await image.boundingBox());
  expect(afterPan.x + afterPan.width / 2).toBeGreaterThan(beforePan.x + beforePan.width / 2 + 20);
  await page.waitForTimeout(500);
  expect(Math.abs(((await image.boundingBox())?.width ?? 0) - afterPan.width)).toBeLessThan(2);

  await example.getByRole("button", { name: "Reset", exact: true }).click();
  await example.getByRole("button", { name: "Original size", exact: true }).click();
  await expect
    .poll(async () => (await image.boundingBox())?.width ?? 0)
    .toBeGreaterThan(initial.width * 1.25);
  await touch(session, "touchStart", [
    { id: 5, x: center.x - 80, y: center.y },
    { id: 6, x: center.x + 80, y: center.y },
  ]);
  const pinchStartWidth = required(await image.boundingBox()).width;
  await touch(session, "touchMove", [
    { id: 5, x: center.x - 48, y: center.y },
    { id: 6, x: center.x + 48, y: center.y },
  ]);
  await page.waitForTimeout(16);
  await touch(session, "touchEnd", []);
  const afterPinch = required(await image.boundingBox()).width;
  expect(afterPinch).toBeLessThan(pinchStartWidth * 0.8);
  await page.waitForTimeout(500);
  expect(Math.abs(((await image.boundingBox())?.width ?? 0) - afterPinch)).toBeLessThan(2);
  await session.detach();
});

test("touch gestures do not steal native media controls and remain active in the lightbox", async ({
  page,
}) => {
  await page.goto("/");
  const session = await page.context().newCDPSession(page);
  await session.send("Emulation.setTouchEmulationEnabled", { enabled: true, maxTouchPoints: 5 });
  const mixed = await initialize(page, "mixed-media");
  await mixed.getByRole("button", { name: "Next →", exact: true }).click();
  await expect(mixed.locator(".demo-counter")).toHaveText("2 / 3");
  await expect(mixed.locator('.pl-page-view__slide[aria-hidden="false"]')).toHaveAttribute(
    "data-slide-id",
    "mixed-html",
  );
  await mixed.getByRole("button", { name: "Next →", exact: true }).click();
  await expect(mixed.locator(".demo-counter")).toHaveText("3 / 3");
  const active = mixed.locator('.pl-page-view__slide[aria-hidden="false"]');
  await expect(active).toHaveAttribute("data-slide-id", "mixed-video");
  const video = active.locator("video[controls]");
  await expect(video).toBeVisible();
  const videoBox = required(await video.boundingBox());
  await swipe(
    session,
    { id: 20, x: videoBox.x + videoBox.width * 0.7, y: videoBox.y + videoBox.height * 0.7 },
    { id: 20, x: videoBox.x + videoBox.width * 0.3, y: videoBox.y + videoBox.height * 0.7 },
  );
  await expect(mixed.locator(".demo-counter")).toHaveText("3 / 3");

  const classic = await initialize(page, "classic-lightbox");
  await classic.locator(".thumbnail-grid a").first().click();
  const dialog = page.locator("dialog[open]");
  await expect(dialog).toBeVisible();
  await expect(
    dialog.locator('.pl-page-view__slide[aria-hidden="false"] .pl-zoom-view[data-ready="true"]'),
  ).toBeVisible();
  await expect(dialog).toBeFocused();
  const dialogViewport = dialog.locator(".pl-dialog__viewport");
  const dialogBox = required(await dialogViewport.boundingBox());
  await swipe(
    session,
    { id: 30, x: dialogBox.x + dialogBox.width * 0.8, y: dialogBox.y + dialogBox.height / 2 },
    { id: 30, x: dialogBox.x + dialogBox.width * 0.2, y: dialogBox.y + dialogBox.height / 2 },
  );
  await expect(dialog.locator(".pl-ui__counter")).toHaveText("2 / 6");
  await page.keyboard.press("Escape");
  await session.detach();
});

test("demo supports tap, swipe and vertical drag close with the original trigger", async ({
  page,
}) => {
  await page.goto("http://127.0.0.1:4173/cases/#basic");
  const link = page.locator("#basic .previews a").nth(1);
  const session = await page.context().newCDPSession(page);
  await session.send("Emulation.setTouchEmulationEnabled", { enabled: true, maxTouchPoints: 5 });
  const box = required(await link.boundingBox());
  await touch(session, "touchStart", [{ id: 1, x: box.x + 10, y: box.y + 10 }]);
  await touch(session, "touchEnd", []);
  const counter = page.locator("dialog .pl-ui__counter");
  await expect(counter).toHaveText("2 / 7");
  await swipe(session, { id: 2, x: 320, y: 430 }, { id: 2, x: 50, y: 430 });
  await expect(counter).toHaveText("3 / 7");
  await swipe(session, { id: 3, x: 195, y: 360 }, { id: 3, x: 195, y: 700 });
  await expect(page.locator("dialog")).toHaveCount(0);
  await expect(link).toBeFocused();
  await session.detach();
});

test("the sheet scrolls independently and its handle dismisses without paging", async ({
  page,
}) => {
  const session = await page.context().newCDPSession(page);
  await page.goto("http://127.0.0.1:4173/cases/");
  await page.locator("#full-lightbox .previews a").first().click();
  const dialog = page.locator("dialog");
  await dialog.locator(".pl-ui__info").click();
  const body = dialog.locator(".pl-ui__description");
  await expect.poll(async () => required(await body.boundingBox()).y).toBeLessThan(500);
  await swipe(session, { id: 4, x: 150, y: 760 }, { id: 4, x: 150, y: 560 });
  await expect.poll(() => body.evaluate((el) => el.scrollTop)).toBeGreaterThan(0);
  await swipe(session, { id: 5, x: 90, y: 450 }, { id: 5, x: 90, y: 600 });
  await expect(body).toBeHidden();
  await expect(dialog.locator(".pl-ui__counter")).toHaveText("1 / 7");
  await page.keyboard.press("Escape");
  await expect(dialog).toHaveCount(0);
  const inline = page.locator("#full-inline .inline-view");
  // The home page ends just below this gallery. Leave space to scroll past the image.
  await inline.evaluate((el) => el.scrollIntoView({ block: "end" }));
  await expect(inline.locator(".pl-ui__caption")).toBeVisible();
  const box = required(await inline.boundingBox());
  const y = box.y + box.height / 2;
  const scroll = await page.evaluate(() => window.scrollY);
  await swipe(session, { id: 6, x: 190, y }, { id: 6, x: 190, y: y - 165 });
  await expect.poll(() => page.evaluate(() => window.scrollY)).toBeGreaterThan(scroll + 40);
  await session.detach();
});

test("headless galleries page with touch and preserve vertical document scrolling", async ({
  page,
}) => {
  const session = await page.context().newCDPSession(page);
  for (const name of ["minimal", "editorial", "product"]) {
    await page.goto("http://127.0.0.1:4173/cases/reader/" + name);
    const root = page.locator("#headless-" + name);
    const frame = root.locator(".pl-photo-view");
    await expect(root.locator(".pl-photo-count")).toHaveText(
      name === "product" ? "01 / 05" : name === "minimal" ? "01 / 10" : "01 / 04",
    );
    await frame.evaluate((el) => el.scrollIntoView({ block: "center" }));
    const box = required(await frame.boundingBox());
    const y = box.y + box.height / 2;
    await swipe(session, { id: 5, x: 300, y }, { id: 5, x: 60, y });
    await expect(root.locator(".pl-photo-count")).toHaveText(
      name === "product" ? "02 / 05" : name === "minimal" ? "02 / 10" : "02 / 04",
    );
    const top = await page.evaluate(() => scrollY);
    await swipe(session, { id: 6, x: 190, y }, { id: 6, x: 190, y: y - 180 });
    await expect.poll(() => page.evaluate(() => scrollY)).toBeGreaterThan(top + 10);
  }
  await session.detach();
});

test("headless lightboxes report pinch zoom, restore Fit and swipe to the next item", async ({
  page,
}) => {
  const session = await page.context().newCDPSession(page);
  await session.send("Emulation.setTouchEmulationEnabled", { enabled: true, maxTouchPoints: 5 });
  await page.emulateMedia({ reducedMotion: "reduce" });
  for (const kind of ["minimal", "editorial", "product"]) {
    await page.goto("http://127.0.0.1:4173/cases/reader/" + kind);
    await page.locator("#headless-" + kind + " .pl-photo-open").click();
    const dialog = page.locator("dialog[open]");
    const frame = dialog.locator(".pl-photo-view");
    const level = dialog.locator(".pl-photo-level");
    await expect(level).toHaveText(/\d+%/);
    const fit = await level.innerText();
    const box = required(await frame.boundingBox());
    const y = box.y + box.height / 2;
    const points = (distance: number) => [
      { id: 1, x: 195 - distance, y },
      { id: 2, x: 195 + distance, y },
    ];
    await touch(session, "touchStart", points(35));
    for (let d = 50; d <= 120; d += 10) await touch(session, "touchMove", points(d));
    await touch(session, "touchEnd", []);
    await expect
      .poll(async () => parseInt(await level.innerText()))
      .toBeGreaterThan(parseInt(fit) * 1.25);
    if (kind === "product") await dialog.locator(".pl-photo-fit").click();
    else {
      await dialog.locator(".pl-photo-more").click();
      await dialog.getByText("Fit to screen", { exact: true }).click();
      await page.keyboard.press("Escape");
    }
    await expect(level).toHaveText(fit);
    await swipe(session, { id: 3, x: 310, y }, { id: 3, x: 65, y });
    await expect(dialog.locator(".pl-photo-count")).toHaveText(
      kind === "product" ? "02 / 05" : kind === "minimal" ? "02 / 10" : "02 / 04",
    );
    await page.keyboard.press("Escape");
    await expect(dialog).toHaveCount(0);
  }
  await session.detach();
});

test("News uses native article scrolling, swipe and photo activation", async ({ page }) => {
  const session = await page.context().newCDPSession(page);
  await page.goto("http://127.0.0.1:4173/news/");
  const frame = page.locator(".pl-news-story .pl-news-frame");
  await frame.evaluate((element) => element.scrollIntoView({ block: "center" }));
  await expect(frame.locator("[data-ready]").first()).toBeVisible();
  const box = required(await frame.boundingBox());
  const y = box.y + box.height / 2;
  await swipe(session, { x: 290, y, id: 1 }, { x: 70, y, id: 1 });
  await expect(page.locator(".pl-news-story .pl-news-count")).toHaveText("04 / 12");
  await touch(session, "touchStart", [{ x: 190, y, id: 8 }]);
  await touch(session, "touchEnd", []);
  await expect(page.locator("dialog .pl-news-count")).toHaveText("04 / 12");
  await swipe(session, { x: 290, y: 370, id: 2 }, { x: 70, y: 370, id: 2 });
  await expect(page.locator("dialog .pl-news-count")).toHaveText("05 / 12");
  await page.locator("dialog .pl-photo-close").click();
  await expect(page.locator(".pl-news-story .pl-news-count")).toHaveText("05 / 12");
  const top = await page.evaluate(() => scrollY);
  await swipe(session, { x: 190, y, id: 3 }, { x: 190, y: y - 180, id: 3 });
  await expect.poll(() => page.evaluate(() => scrollY)).toBeGreaterThan(top + 10);
  await session.detach();
});

test("Mixed Media swipes both ways around native form and video controls", async ({ page }) => {
  await page.goto("http://127.0.0.1:4173/cases/examples/gallery/mixed/");
  const frame = page.locator("#mixed .inline-view");
  await frame.evaluate((element) => element.scrollIntoView({ block: "center" }));
  const current = frame.locator('.pl-page-view__slide[aria-hidden="false"]');
  const session = await page.context().newCDPSession(page);
  const move = async (from: number, to: number, height: number) => {
    const box = required(await frame.boundingBox());
    const y = box.y + box.height * height;
    await swipe(
      session,
      { id: 1, x: box.x + box.width * from, y },
      { id: 1, x: box.x + box.width * to, y: y + 5 },
    );
  };
  const slide = async (id: string) => {
    await expect(current).toHaveAttribute("data-slide-id", id);
    await expect(current.locator('[data-ready="true"]')).toBeVisible();
  };

  await slide("lake-square");
  // Chromium can suppress the click immediately after a fast swipe. Exercise
  // native taps first, then swipe through the full sequence in both directions.
  await frame.press("ArrowRight");
  await slide("notes");
  const field = current.locator("textarea");
  const label = required(await current.locator("label").boundingBox());
  await touch(session, "touchStart", [
    { id: 2, x: label.x + label.width * 0.88, y: label.y + label.height * 0.3 },
  ]);
  await touch(session, "touchEnd", []);
  await expect(field).toBeFocused();
  await field.blur();
  const input = required(await field.boundingBox());
  const center = { id: 3, x: input.x + input.width / 2, y: input.y + input.height / 2 };
  await touch(session, "touchStart", [center]);
  await touch(session, "touchEnd", []);
  await expect(field).toBeFocused();
  await field.fill("A field note");
  await move(0.76, 0.24, 0.43);
  await expect(field).toBeFocused();
  await expect(field).toHaveValue("A field note");
  await move(0.88, 0.12, 0.3);
  await slide("flower");
  const player = required(await current.locator("video").boundingBox());
  const point = (fraction: number) => ({
    id: 2,
    x: player.x + player.width * fraction,
    y: player.y + player.height * 0.4,
  });
  await swipe(session, point(0.85), point(0.15));
  await slide("flower");
  // Swipe on the exposed gallery margin above the video, clear of the toolbar.
  const margin = await frame.evaluate((root) => {
    const bounds = root.getBoundingClientRect();
    for (const fraction of [0.85, 0.65, 0.5]) {
      const target = document.elementFromPoint(
        bounds.left + bounds.width * fraction,
        bounds.top + bounds.height * 0.14,
      );
      if (target?.closest(".pl-page-view__slide") && !target.closest("video, button"))
        return fraction;
    }
    throw new Error("No exposed gallery margin above the video");
  });
  await move(margin, 0.08, 0.14);
  await slide("woods-landscape");
  await move(0.15, 0.85, 0.32);
  await slide("flower");
  await move(0.15, 0.85, 0.35);
  await slide("notes");
  await expect(field).toHaveValue("A field note");
  await move(0.12, 0.88, 0.3);
  await slide("lake-square");
  await move(0.85, 0.15, 0.32);
  await slide("notes");
  const box = required(await frame.boundingBox());
  const top = await page.evaluate(() => scrollY);
  await swipe(
    session,
    { id: 4, x: box.x + box.width * 0.86, y: box.y + 75 },
    { id: 4, x: box.x + box.width * 0.85, y: box.y - 65 },
  );
  await expect.poll(() => page.evaluate(() => scrollY)).toBeGreaterThan(top + 50);
  await slide("notes");
  await session.detach();
});

test("a nested article scrolls vertically and hands horizontal touches to the gallery", async ({
  page,
}) => {
  const frame = await mountArticles(page);
  const current = frame.locator('.pl-page-view__slide[aria-hidden="false"]');
  const article = current.locator("article");
  const session = await page.context().newCDPSession(page);
  const box = required(await article.boundingBox());
  const left = { id: 1, x: box.x + 45, y: box.y + 24 };
  const right = { id: 1, x: box.x + box.width - 45, y: box.y + 28 };
  await swipe(session, right, left);
  await expect(current).toHaveAttribute("data-slide-id", "1");
  await swipe(session, left, right);
  await expect(current).toHaveAttribute("data-slide-id", "0");
  await swipe(session, { ...right, y: box.y + 100 }, right);
  await expect.poll(() => article.evaluate((element) => element.scrollTop)).toBeGreaterThan(10);
  await expect(current).toHaveAttribute("data-slide-id", "0");
  await session.detach();
  await frame.dispatchEvent("dispose");
});
