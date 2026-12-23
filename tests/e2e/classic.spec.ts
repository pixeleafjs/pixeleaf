import { expect, test } from "@playwright/test";
import { required } from "../required.js";

const demo = "http://127.0.0.1:4173/cases/";

test("Fit follows resize, compact controls navigate and Escape dismisses the active panel first", async ({
  page,
}) => {
  await page.goto(demo + "examples/gallery/basic/");
  await page.locator("#basic .previews a").first().click();
  const dialog = page.locator("dialog[open]");
  const image = dialog.locator("img[src$='woods-landscape.jpg']").first();
  await expect(image).toBeVisible();
  for (const [width, height] of [
    [1440, 900],
    [1920, 1080],
    [768, 1024],
    [390, 844],
    [844, 390],
    [360, 800],
  ] as const) {
    await page.setViewportSize({ width, height });
    await expect
      .poll(async () => {
        const box = required(await image.boundingBox());
        const scale = Math.min(width / 1600, height / 1067);
        return Math.max(Math.abs(box.width - 1600 * scale), Math.abs(box.height - 1067 * scale));
      })
      .toBeLessThan(1);
    expect(await dialog.evaluate((el) => [el.clientWidth, el.clientHeight])).toEqual([
      width,
      height,
    ]);
    expect(
      await dialog
        .locator("button:visible")
        .evaluateAll((buttons) =>
          buttons.every((button) => button.clientWidth + 2 >= 44 && button.clientHeight + 2 >= 44),
        ),
    ).toBe(true);
  }
  await expect(dialog.locator(".pl-ui__next")).toBeHidden();
  expect(
    await dialog
      .locator(".pl-page-view")
      .evaluate((el) => getComputedStyle(el, "::before").backgroundImage),
  ).toContain("http://127.0.0.1:4173/assets/thumbs/woods-landscape.webp");
  const info = dialog.locator(".pl-ui__info");
  await info.click();
  await expect(dialog.locator(".pl-ui__information")).toContainText("1600 × 1067");
  await page.keyboard.press("Escape");
  await expect(info).toBeFocused();
  await dialog.locator(".pl-ui__more").click();
  await dialog.getByRole("button", { name: "Next slide" }).click();
  await expect(dialog.locator(".pl-ui__caption")).toHaveText("Alpine blue");
  await dialog.locator(".pl-ui__thumbnails").click();
  await dialog.locator("[data-index='3']").click();
  await expect(dialog.locator(".pl-ui__caption")).toHaveText("Forest light");
});

test("virtual windows, edited identities, vertical and RTL controls remain independent", async ({
  page,
}) => {
  await page.emulateMedia({ reducedMotion: "reduce" });
  await page.goto(demo + "#virtual");
  await page.locator("#virtual .previews a").last().click();
  const dialog = page.locator("dialog[open]");
  await expect(dialog.locator(".pl-ui__counter")).toHaveText("100000 / 100000");
  await dialog.getByText("50,000").click();
  await expect(dialog.locator(".pl-ui__counter")).toHaveText("50000 / 100000");
  await dialog.locator(".pl-ui__thumbnails").click();
  await expect(dialog.locator("[data-index]")).toHaveCount(11);
  expect(await dialog.locator(".pl-page-view__slide").count()).toBeLessThanOrEqual(3);
  await dialog.locator(".pl-ui__close").click();
  await page.goto(demo + "examples/advanced/dynamic/");
  await page.locator("#dynamic .previews a").nth(2).click();
  await dialog.getByText("Prepend photo").click();
  await expect(dialog.locator(".pl-ui__counter")).toHaveText("4 / 5");
  await expect(dialog.locator(".pl-ui__caption")).toHaveText("Forest light");
  await dialog.getByText("Remove first photo").click();
  await expect(dialog.locator(".pl-ui__counter")).toHaveText("3 / 4");
  await page.keyboard.press("Escape");
  for (const [slug, key] of [
    ["rtl", "ArrowLeft"],
    ["vertical", "ArrowDown"],
  ] as const) {
    await page.goto(demo + "examples/advanced/" + slug + "/");
    await page
      .locator("#" + slug + " .previews a")
      .first()
      .click();
    await page.keyboard.press(key);
    await expect(dialog.locator(".pl-ui__counter")).toHaveText("2 / 4");
    await page.keyboard.press("Escape");
  }
});

test("playback indicators follow pause, resume, interval overrides", async ({ page }) => {
  await page.goto(demo + "#autoplay");
  await page.locator("#autoplay .previews a").first().click();
  const dialog = page.locator("dialog");
  const progress = dialog.locator("progress");
  await dialog.getByLabel("Play slideshow").click();
  await expect(dialog.locator(".pl-ui__countdown")).toHaveText("3 s");
  await expect
    .poll(() => progress.evaluate((el) => (el as HTMLProgressElement).value))
    .toBeGreaterThan(0.03);
  await dialog.getByLabel("Pause slideshow").click();
  const paused = await progress.evaluate((el) => (el as HTMLProgressElement).value);
  await dialog.getByLabel("Play slideshow").click();
  await expect
    .poll(() => progress.evaluate((el) => (el as HTMLProgressElement).value))
    .toBeGreaterThan(paused);
  await dialog.locator(".pl-ui__next").click();
  await expect(dialog.locator(".pl-ui__countdown")).toHaveText("5 s");
  await page.keyboard.press("Escape");
  await expect(dialog).toHaveCount(0);
});
test("actual toolbar state follows zoom, playback, share fallback and denied fullscreen", async ({
  page,
}) => {
  await page.addInitScript(() => {
    Object.defineProperty(navigator, "share", { value: undefined });
    Object.defineProperty(document, "fullscreenEnabled", { value: true });
    Element.prototype.requestFullscreen = () => Promise.reject(new Error("denied"));
  });
  await page.goto(demo + "examples/gallery/basic/");
  await page.getByText("Open the third photograph").click();
  const dialog = page.locator("dialog[open]");
  await expect(dialog.locator(".pl-ui__counter")).toHaveText("3 / 7");
  const zoom = dialog.locator(".pl-ui__zoom");
  await zoom.click();
  await expect(zoom).toHaveText("100 %");
  await dialog.locator(".pl-ui__plus").click();
  await expect(zoom).toHaveText("150 %");
  await dialog.locator(".pl-ui__minus").click();
  await expect(zoom).toHaveText("100 %");
  await zoom.click();
  await expect(zoom).toHaveAttribute("aria-pressed", "false");
  await dialog.locator(".pl-ui__fullscreen").click();
  await expect(dialog.locator(".pl-ui__fullscreen")).toHaveAttribute("aria-pressed", "false");
  await dialog.locator(".pl-ui__share").click();
  await expect(dialog.locator("input")).toHaveValue("http://127.0.0.1:4173/assets/lake-square.jpg");
  await dialog.getByLabel("Dismiss panel").click();
  await dialog.getByLabel("Play slideshow").click();
  await expect(dialog.locator(".pl-ui__counter")).toHaveText("4 / 7", { timeout: 8000 });
  await dialog.getByLabel("Pause slideshow").click();
  await expect(dialog.getByLabel("Play slideshow")).toBeVisible();
});

test("native video preserves geometry and pauses after navigation", async ({ page }) => {
  await page.goto(demo + "#video");
  await page.locator("#video .previews a").first().click();
  const video = page.locator("dialog video");
  await expect(video).toBeVisible();
  await video.evaluate(async (element) => {
    if (element instanceof HTMLVideoElement) {
      element.muted = true;
      await element.play();
    }
  });
  const box = required(await video.boundingBox());
  expect(box.width / box.height).toBeCloseTo(16 / 9, 2);
  await page.locator("dialog .pl-ui__next").click();
  await expect(page.locator("dialog .pl-ui__caption")).toHaveText("Forest light");
  await expect(video).toHaveCount(0);
});

test("a direct link can open the full gallery video beyond the preview grid", async ({ page }) => {
  await page.goto(demo + "?photo=flower#full-lightbox");
  await expect(page.locator("dialog video")).toBeVisible();
  await expect(page.locator("dialog .pl-ui__caption")).toHaveText("In bloom");
  await page.keyboard.press("Escape");
  await expect(page.locator("#full-lightbox .previews a").first()).toBeFocused();
});

test("history keeps the anchor and restores a direct modal selection", async ({ page }) => {
  const history = demo;
  await page.goto(demo + "#history");
  await page.locator("#history .previews a").nth(1).click();
  await expect(page).toHaveURL(history + "?lightbox=mountain-portrait#history");
  await page.locator("dialog .pl-ui__next").click();
  await expect(page).toHaveURL(history + "?lightbox=lake-square#history");
  await page.goBack();
  await expect(page.locator("dialog .pl-ui__caption")).toHaveText("Alpine blue");
  await page.goForward();
  await expect(page.locator("dialog .pl-ui__caption")).toHaveText("Still water");
  await page.reload();
  await expect(page.locator("dialog .pl-ui__caption")).toHaveText("Still water");
  await page.keyboard.press("Escape");
  await expect(page).toHaveURL(history + "#history");
  await page.locator("#history .inline-view").scrollIntoViewIfNeeded();
  await page.locator("#history .pl-ui__next").click();
  await expect(page).toHaveURL(history + "?inline=mountain-portrait#history");
});

test("information keeps the selected photo fitted and follows selection, resizing and focus", async ({
  page,
}) => {
  await page.setViewportSize({ width: 1440, height: 900 });
  await page.goto(demo);
  await page.locator("#full-lightbox .previews a").first().click();
  const dialog = page.locator("dialog");
  const info = dialog.locator(".pl-ui__information");
  await dialog.locator(".pl-ui__info").click();
  await expect(info.getByRole("button", { name: "Close information" })).toBeFocused();
  await expect(info).toHaveCSS("width", "380px");
  await expect(info).toHaveCSS("height", "900px");
  await expect
    .poll(
      async () =>
        required(await dialog.locator("img[src$='woods-landscape.jpg']").first().boundingBox())
          .width,
    )
    .toBeCloseTo(1060, 0);
  await page.keyboard.press("ArrowRight");
  await expect(info.locator(".pl-ui__heading")).toHaveText("Alpine blue");
  await page.setViewportSize({ width: 768, height: 1024 });
  await expect(info).toHaveCSS("height", "1024px");
  await expect.poll(async () => required(await info.boundingBox()).x).toBeGreaterThan(400);
  for (const [width, height] of [
    [844, 390],
    [390, 844],
  ] as const) {
    await page.setViewportSize({ width, height });
    await expect(info).toHaveCSS("width", `${width}px`);
    await expect
      .poll(async () => required(await info.boundingBox()).height)
      .toBeLessThanOrEqual(height / 2);
    await info.getByLabel("Expand information").click();
    await expect
      .poll(async () => required(await info.boundingBox()).height)
      .toBeCloseTo(height * 0.9, 0);
    await info.getByLabel("Collapse information").click();
  }
  const header = required(await info.locator(".pl-ui__handle").boundingBox());
  await page.mouse.move(60, header.y + 25);
  await page.mouse.down();
  await page.mouse.move(60, header.y + 112, { steps: 6 });
  await page.mouse.up();
  await expect(info).toBeHidden();
  await expect(dialog.locator(".pl-ui__info")).toBeFocused();
  await page.keyboard.press("Escape");
  await expect(dialog).toHaveCount(0);
  await page.setViewportSize({ width: 1440, height: 900 });
  const inline = page.locator("#full-inline .inline-view");
  await inline.scrollIntoViewIfNeeded();
  await inline.locator(".pl-ui__info").click();
  await inline.locator(".pl-ui__next").click();
  await expect(inline.locator(".pl-ui__heading")).toHaveText("Last light");
  await page.keyboard.press("Escape");
  await expect(inline.locator(".pl-ui__information")).toBeHidden();
});

test("thumbnail projection preserves the photo ratio and cancels on interaction", async ({
  page,
}) => {
  await page.goto(demo);
  const result = await page
    .locator("#full-lightbox .previews a")
    .nth(1)
    .evaluate(async (link) => {
      const image = link.querySelector("img");
      if (!image || !(link instanceof HTMLAnchorElement)) throw new Error("Missing thumbnail");
      await image.decode();
      link.click();
      const layer = document.querySelector(".pl-dialog__transition");
      const animation = layer?.getAnimations()[0];
      if (!layer || !animation) throw new Error("Missing opening animation");
      animation.pause();
      animation.currentTime = 130;
      const rect = layer.getBoundingClientRect();
      return rect.width / rect.height;
    });
  expect(result).toBeCloseTo(900 / 1350, 2);
  await page.keyboard.press("ArrowRight");
  await expect(page.locator(".pl-dialog__transition")).toHaveCount(0);
  await expect(page.locator("dialog .pl-ui__caption")).toHaveText("Still water");
  await page.keyboard.press("Escape");
  await expect(page.locator("dialog")).toHaveCount(0);
  await page.emulateMedia({ reducedMotion: "reduce" });
  await page.locator("#full-lightbox .previews a").first().click();
  await expect(page.locator("dialog .pl-ui__caption")).toHaveText("Last light");
  await expect(page.locator(".pl-dialog__transition")).toHaveCount(0);
});

test("long captions and metadata stay readable in both layouts and More dismisses before information", async ({
  page,
}) => {
  await page.goto(demo + "#captions");
  const section = page.locator("#captions");
  for (const modal of [true, false]) {
    await page.setViewportSize({ width: 1440, height: 900 });
    const root = modal ? page.locator("dialog") : section.locator(".inline-view");
    if (modal) await section.locator(".previews a").nth(1).click();
    else {
      await root.scrollIntoViewIfNeeded();
      await root.locator(".pl-ui__next").click();
    }
    const caption = root.locator(".pl-ui__caption-action");
    await expect(caption).toContainText("Evening light along the forest path");
    // Exercise additional glyphs inside the same clamped line box, outside the public copy.
    const text = caption.locator("span");
    const original = await text.textContent();
    await text.evaluate((el) => {
      el.textContent = "Příliš žluťoučký kůň úpěl ďábelské ódy — g, j, p, q, y. ".repeat(5);
    });
    expect(await text.evaluate((el) => el.scrollHeight > el.clientHeight)).toBe(true);
    expect(
      await caption
        .locator("span")
        .evaluate((el) => el.clientHeight <= 2 * parseFloat(getComputedStyle(el).lineHeight) + 1),
    ).toBe(true);
    await text.evaluate((el, title) => {
      el.textContent = title;
    }, original);
    await caption.click();
    const body = root.locator(".pl-ui__description");
    await expect(body.locator(".pl-ui__heading")).toContainText("distant peaks");
    expect(await body.locator(".pl-ui__prose").evaluate((el) => el.textContent.length)).toBe(10000);
    const more = root.locator(".pl-ui__more");
    await more.click();
    const panel = root.locator(".pl-ui__panel");
    await expect(panel.getByLabel("Previous slide")).toBeHidden();
    await expect(panel.getByRole("button", { name: "First slide Home" })).toBeFocused();
    await page.keyboard.press("ArrowDown");
    await expect(panel.getByRole("button", { name: "Last slide End" })).toBeFocused();
    await page.keyboard.press("Escape");
    await expect(more).toBeFocused();
    await expect(body).toBeVisible();
    await more.click();
    await body.locator(".pl-ui__heading").click();
    await expect(panel).toBeHidden();
    await more.click();
    await page.setViewportSize({ width: 390, height: 844 });
    await expect(panel).toBeHidden();
    await expect(root.getByLabel("Close information")).toBeFocused();
    for (const [width, height] of [
      [1440, 900],
      [768, 1024],
      [390, 844],
      [844, 390],
    ] as const) {
      await page.setViewportSize({ width, height });
      if (!modal) {
        // Center the inline host after the resized document has finished scroll anchoring.
        await root.evaluate(async (el) => {
          await new Promise<void>((resolve) =>
            requestAnimationFrame(() => requestAnimationFrame(() => resolve())),
          );
          el.scrollIntoView({ block: "center" });
        });
        await expect(root).toBeInViewport({ ratio: 0.98 });
        // Focus scrolling must never shift the PageView track or the information header.
        await root.evaluate((el) => {
          el.scrollLeft = el.clientWidth;
        });
        expect(await root.evaluate((el) => el.scrollLeft)).toBe(0);
      }
      await expect.poll(() => body.evaluate((el) => el.scrollWidth - el.clientWidth)).toBe(0);
      await body.evaluate((el) => {
        el.scrollTop = el.scrollHeight;
      });
      expect(await body.evaluate((el) => el.scrollTop)).toBeGreaterThan(0);
      await expect(root.getByLabel("Close information")).toBeInViewport();
    }
    await body.focus();
    await page.keyboard.press("ArrowRight");
    await expect(body.locator(".pl-ui__heading")).toContainText("after sunset");
    expect(await body.evaluate((el) => el.scrollTop)).toBe(0);
    await page.keyboard.press("ArrowRight");
    await expect(body.locator(".pl-ui__heading")).toHaveCSS("direction", "rtl");
    await page.keyboard.press("ArrowRight");
    await expect(body.locator(".pl-ui__heading")).toHaveCount(0);
    await expect(body.locator(".pl-ui__prose")).toHaveCount(0);
    await page.keyboard.press("Escape");
    await expect(body).toBeHidden();
    if (modal) {
      await page.keyboard.press("Escape");
      await expect(root).toHaveCount(0);
    }
  }
});

test("Classic zoom controls keep the shared toolbar background on hover", async ({ page }) => {
  await page.emulateMedia({ reducedMotion: "reduce" });
  await page.goto(demo + "examples/gallery/basic/");
  for (const mode of ["inline", "lightbox"]) {
    if (mode === "lightbox") await page.locator("#basic .previews a").first().click();
    const root = page.locator(mode === "inline" ? "#basic .inline-view" : "dialog");
    await root.locator(".pl-ui__plus").click();
    await expect(root.locator(".pl-ui__zoom")).toHaveAttribute("title", "Fit");
    for (const action of ["minus", "zoom", "plus"]) {
      const button = root.locator(".pl-ui__" + action);
      await button.hover();
      await expect(button).toHaveCSS("background-color", "rgba(0, 0, 0, 0)");
    }
  }
});
