import { expect, test, type Locator, type Page } from "@playwright/test";
import { required } from "../required.js";

const demo = "http://127.0.0.1:4173/cases/";
const variants = ["minimal", "editorial", "product"] as const;

async function drag(page: Page, frame: Locator): Promise<void> {
  await frame.evaluate((el) => el.scrollIntoView({ block: "center" }));
  const rect = required(await frame.boundingBox());
  const y = rect.y + rect.height / 2;
  await page.mouse.move(rect.x + rect.width * 0.8, y);
  await page.mouse.down();
  await page.mouse.move(rect.x + rect.width * 0.18, y, { steps: 10 });
  await page.mouse.up();
}

for (const variant of variants) {
  test(
    variant + " uses independent controls and synchronizes the lightbox selection",
    async ({ page }) => {
      await page.setViewportSize({ width: 1440, height: 900 });
      await page.goto(demo + "reader/" + variant);
      const root = page.locator("#headless-" + variant);
      const count = root.locator(".pl-photo-count");
      const product = variant === "product";
      const total = variant === "minimal" ? "10" : "04";
      const second = product ? "02 / 05" : "02 / " + total;
      const third = product ? "03 / 05" : "03 / " + total;
      await expect(count).toHaveText(product ? "01 / 05" : "01 / " + total);
      await expect(root.locator(".pl-ui")).toHaveCount(0);
      await drag(page, root.locator(".pl-photo-view"));
      await expect(count).toHaveText(second);
      const trigger = root.locator(".pl-photo-open");
      await trigger.focus();
      await trigger.scrollIntoViewIfNeeded();
      const top = await page.evaluate(() => scrollY);
      await page.keyboard.press("Enter");
      const dialog = page.locator("dialog[open]");
      await expect(dialog.locator(".pl-photo-" + variant + " .pl-photo-count")).toHaveText(second);
      await expect(dialog.locator(".pl-ui")).toHaveCount(0);
      await expect.poll(() => page.evaluate(() => !!document.fullscreenElement)).toBe(false);
      await page.keyboard.press("ArrowRight");
      await expect(dialog.locator(".pl-photo-count")).toHaveText(third);
      await expect(count).toHaveText(second);
      await dialog.getByLabel("Close gallery").click();
      await expect(trigger).toBeFocused();
      await expect(count).toHaveText(third);
      expect(await page.evaluate(() => scrollY)).toBe(top);
      await page.setViewportSize({ width: 390, height: 844 });
      await trigger.click();
      await expect(dialog.locator(".pl-photo-count")).toHaveText(third);
      await drag(page, dialog.locator(".pl-photo-view"));
      await expect(dialog.locator(".pl-photo-count")).toHaveText(
        product ? "04 / 05" : "04 / " + total,
      );
      await page.keyboard.press("Escape");
      await expect(trigger).toBeFocused();
      await expect(count).toHaveText(product ? "04 / 05" : "04 / " + total);
    },
  );
}

test("minimal uses ordinal progress, thumbnail focus and loop boundaries", async ({ page }) => {
  await page.goto(demo + "#headless");
  const root = page.locator("#headless-minimal");
  const line = root.locator(".pl-photo-position");
  const fraction = () =>
    line.evaluate(
      (el) => parseFloat(getComputedStyle(el, "::before").width) / el.getBoundingClientRect().width,
    );
  await expect.poll(fraction).toBeCloseTo(0.1);
  await root.locator(".pl-photo-previous").click();
  await expect.poll(fraction).toBeCloseTo(1);
  const link = root.locator(".pl-photo-links a").nth(1);
  await link.click();
  await expect(link).toHaveAttribute("aria-current", "true");
  await expect(root.locator(".pl-photo-count")).toHaveText("02 / 10");
  await expect(page.locator("dialog")).toHaveCount(0);
  await expect(link).toBeFocused();
  await root.locator(".pl-photo-view").click();
  await expect(page.locator("dialog .pl-photo-count")).toHaveText("02 / 10");
  await page.keyboard.press("Escape");
  await expect(root.locator(".pl-photo-view")).toBeFocused();
  await expect.poll(fraction).toBeCloseTo(0.2);
  await page.goto(demo + "examples/headless/editorial/");
  await page.locator("#editorial-gallery").scrollIntoViewIfNeeded();
  await expect(page.locator("#editorial-gallery .pl-photo-count")).toHaveText("01 / 04");
});

test("editorial keeps long text scrollable, resets it and updates the settled frame", async ({
  page,
}) => {
  await page.goto(demo + "#headless-editorial");
  for (const modal of [false, true]) {
    const inline = page.locator("#editorial-gallery");
    if (modal) await inline.locator(".pl-photo-open").click();
    const root = modal ? page.locator("dialog") : inline;
    const text = root.locator(".pl-photo-copy");
    await root.locator(".pl-photo-view").press("End");
    await expect(text).toContainText("distant peaks");
    await text.focus();
    await page.keyboard.press("PageDown");
    await expect.poll(() => text.evaluate((el) => el.scrollTop)).toBeGreaterThan(0);
    expect(await text.evaluate((el) => el.scrollWidth - el.clientWidth)).toBe(0);
    await expect(root.locator(".pl-photo-next")).toBeInViewport();
    await page.keyboard.press("ArrowRight");
    await expect(root.locator(".pl-photo-title")).toHaveText("Still water");
    expect(await text.evaluate((el) => el.scrollTop)).toBe(0);
    await root.locator(".pl-photo-next").evaluate((button) => {
      if (button instanceof HTMLButtonElement) {
        button.click();
        button.click();
      }
    });
    await expect(root.locator(".pl-photo-title")).toHaveText("Across the valley");
    await expect(root.locator(".pl-photo-count")).toHaveText("03 / 04");
    await expect(root.locator('[aria-hidden=false] img[src$="ridge-panorama.jpg"]')).toBeVisible();
    if (modal) await page.keyboard.press("Escape");
  }
});

test("product zoom pans without paging and keeps the selected thumbnail in view", async ({
  page,
}) => {
  await page.setViewportSize({ width: 360, height: 800 });
  await page.goto(demo + "#headless-product");
  for (const modal of [false, true]) {
    const inline = page.locator("#product-gallery");
    if (modal) await inline.locator(".pl-photo-open").click();
    const root = modal ? page.locator("dialog") : inline;
    const strip = root.locator(".pl-photo-strip");
    const count = root.locator(".pl-photo-count");
    const frame = root.locator(".pl-photo-view");
    await frame.press("Home");
    await expect(count).toHaveText("01 / 05");
    await expect(root.locator(".pl-photo-previous")).toBeDisabled();
    const zoom = root.locator(".pl-photo-plus");
    const slider = root.getByRole("slider", { name: "Zoom" });
    await expect(slider).toBeEnabled();
    await slider.press("ArrowRight");
    await expect(count).toHaveText("01 / 05");
    await zoom.click();
    await zoom.click();
    await expect(slider).toHaveAttribute(
      "aria-valuetext",
      await root.locator(".pl-photo-level").innerText(),
    );
    const image = frame.locator('[aria-hidden=false] img[src$="front.webp"]');
    await expect.poll(async () => required(await image.boundingBox()).width).toBeGreaterThan(620);
    const before = required(await image.boundingBox());
    await drag(page, frame);
    await expect(count).toHaveText("01 / 05");
    await expect
      .poll(async () => required(await image.boundingBox()).x)
      .toBeLessThan(before.x - 20);
    await strip.locator("button").nth(2).click();
    await expect(count).toHaveText("03 / 05");
    await expect(zoom).toHaveAccessibleName("Zoom in");
    const scroll = await page.evaluate(() => scrollY);
    await frame.press("End");
    await expect(count).toHaveText("05 / 05");
    await expect(root.locator(".pl-photo-next")).toBeDisabled();
    await expect(strip.locator("button").last()).toHaveAttribute("aria-current", "true");
    const right = required(await strip.boundingBox());
    const last = required(await strip.locator("button").last().boundingBox());
    expect(last.x + last.width).toBeLessThanOrEqual(right.x + right.width + 1);
    expect(await page.evaluate(() => scrollY)).toBe(scroll);
    await frame.press("Home");
    await expect(count).toHaveText("01 / 05");
    await expect
      .poll(async () => required(await image.boundingBox()).width)
      .toBeLessThanOrEqual(361);
    if (modal) await page.keyboard.press("Escape");
  }
});

for (const variant of variants) {
  test(
    variant + " exposes optional playback, zoom, metadata, sharing and thumbnails in both layouts",
    async ({ page }) => {
      await page.addInitScript(() =>
        Object.defineProperty(navigator, "share", { value: undefined }),
      );
      await page.setViewportSize({ width: 390, height: 844 });
      await page.goto(demo + "reader/" + variant);
      const inline = page.locator("#" + variant + "-gallery");
      for (const modal of [false, true]) {
        if (modal) await inline.locator(".pl-photo-open").click();
        const root = modal ? page.locator("dialog") : inline;
        await root.getByLabel("Play slideshow").click();
        await expect(root.locator(".pl-photo-time")).toHaveText(/^[1-5] s$/);
        const progress = root.locator("progress");
        await expect
          .poll(() => progress.evaluate((el) => (el as HTMLProgressElement).value))
          .toBeGreaterThan(0);
        await root.getByLabel("Pause slideshow").click();
        const more = root.locator(".pl-photo-more");
        await more.click();
        const panel = root.locator(".pl-photo-panel");
        await panel.getByText("1:1").click();
        await expect(root.locator(".pl-photo-level")).toHaveText("100%");
        if (variant === "product") await root.locator(".pl-photo-fit").click();
        else await panel.getByText("Fit to screen", { exact: true }).click();
        await expect(root.locator(".pl-photo-level")).not.toHaveText("100%");
        if (variant === "editorial") {
          await expect(panel.getByText("Information")).toHaveCount(0);
          await expect(root.locator(".pl-photo-copy")).toContainText("px");
        } else {
          if (variant === "product") await more.click();
          await panel.getByText("Information").click();
          await expect(panel).toBeHidden();
          await expect(root.locator(".pl-photo-information")).toContainText("px");
          await expect(root.getByLabel("Close information")).toBeFocused();
          await page.keyboard.press("Escape");
          await expect(more).toBeFocused();
          await more.click();
        }
        await panel.getByText("Share").click();
        const image = root.locator(
          ".pl-photo-view [aria-hidden=false] img:not(.pl-content--image-preview)",
        );
        const source = await image.evaluate((img: HTMLImageElement) => img.src);
        expect(source.startsWith("http://127.0.0.1:4173/assets/")).toBe(true);
        await expect(panel.getByLabel("Share link")).toHaveValue(source);
        await page.keyboard.press("Escape");
        await expect(more).toBeFocused();
        if (variant !== "product") {
          if (modal) await root.getByLabel("Thumbnails").click();
          else {
            await more.click();
            await panel.getByText("Thumbnails").click();
          }
        }
        await root
          .locator(".pl-photo-strip button")
          .nth(modal ? 2 : 1)
          .click();
        await expect(root.locator(".pl-photo-count")).toHaveText(
          variant === "product"
            ? modal
              ? "03 / 05"
              : "02 / 05"
            : (modal ? "03 / " : "02 / ") + (variant === "minimal" ? "10" : "04"),
        );
        if (modal) await page.keyboard.press("Escape");
      }
      await expect(page.locator("dialog")).toHaveCount(0);
    },
  );
}

test("headless lightboxes fit the entire image and keep controls reachable after resizing", async ({
  page,
}) => {
  await page.emulateMedia({ reducedMotion: "reduce" });
  for (const kind of variants) {
    await page.goto(demo + "reader/" + kind);
    await page.locator("#headless-" + kind + " .pl-photo-open").click();
    const modal = page.locator("dialog[open]");
    const frame = modal.locator(".pl-photo-view");
    if (kind === "product") await frame.press("End");
    await expect(modal.locator(".pl-photo-count")).toHaveText(
      kind === "product" ? "05 / 05" : kind === "minimal" ? "01 / 10" : "01 / 04",
    );
    for (const [width, height] of [
      [2560, 1440],
      [768, 1024],
      [360, 800],
      [844, 390],
    ] as const) {
      await page.setViewportSize({ width, height });
      await expect
        .poll(() =>
          modal.evaluate((el) => {
            const image = el.querySelector<HTMLImageElement>(
              "[aria-hidden=false] img:not(.pl-content--image-preview)",
            );
            if (!image?.naturalWidth) return false;
            const bounds = image.getBoundingClientRect();
            const view = el.querySelector(".pl-photo-view")?.getBoundingClientRect();
            if (
              !view ||
              bounds.left < view.left - 1 ||
              bounds.top < view.top - 1 ||
              bounds.right > view.right + 1 ||
              bounds.bottom > view.bottom + 1 ||
              Math.abs(bounds.width / bounds.height - image.naturalWidth / image.naturalHeight) >
                0.005
            )
              return false;
            const boxes = Array.from(el.querySelectorAll("button:not([data-index])"), (node) =>
              node.getBoundingClientRect(),
            ).filter((box) => box.width);
            // Firefox rounds the shared edges of adjacent buttons separately.
            const epsilon = 0.001;
            return boxes.every(
              (box, i) =>
                box.width >= 44 &&
                box.height >= 44 &&
                box.left >= 0 &&
                box.top >= 0 &&
                box.right <= innerWidth &&
                box.bottom <= innerHeight &&
                boxes
                  .slice(i + 1)
                  .every(
                    (other) =>
                      other.left >= box.right - epsilon ||
                      other.right <= box.left + epsilon ||
                      other.top >= box.bottom - epsilon ||
                      other.bottom <= box.top + epsilon,
                  ),
            );
          }),
        )
        .toBe(true);
      if (kind === "product")
        await expect(modal.locator("[aria-current=true]")).toBeInViewport({ ratio: 0.98 });
      await expect(modal.getByLabel("Close gallery")).toBeInViewport();
      await expect(modal.locator(".pl-photo-header")).toBeInViewport();
    }
    await modal.getByLabel("Close gallery").click();
    await expect(modal).toHaveCount(0);
  }
});

test("headless controls wait for image geometry and reveal the full title on request", async ({
  page,
}) => {
  let release: (() => void) | undefined;
  const pending = new Promise<void>((resolve) => {
    release = resolve;
  });
  await page.route("**/woods-landscape.jpg", async (route) => {
    await pending;
    await route.continue();
  });
  await page.setViewportSize({ width: 390, height: 844 });
  await page.goto(demo + "#headless-minimal", { waitUntil: "domcontentloaded" });
  await page.locator("#headless-minimal .pl-photo-open").click();
  const modal = page.locator("dialog[open]");
  const level = modal.locator(".pl-photo-level");
  try {
    await expect(modal.locator(".pl-photo-count")).toHaveText("01 / 10");
    await expect(level).toBeEmpty();
    await expect(modal.locator(".pl-photo-plus")).toBeDisabled();
  } finally {
    release?.();
  }
  await expect(level).toHaveText("24%");
  await expect(modal.locator(".pl-photo-plus")).toBeEnabled();
  await modal.locator(".pl-photo-next").click();
  await modal.locator(".pl-photo-next").click();
  const title = modal.locator(".pl-photo-copy");
  await expect(title).toContainText("Forest light");
  await title.click();
  await expect(modal.locator(".pl-photo-information")).toContainText("Forest light");
  await page.keyboard.press("Escape");
  await expect(title).toBeFocused();
  await page.keyboard.press("Escape");
  await expect(modal).toHaveCount(0);
});

test("headless information resizes independently of the action menu and follows selection", async ({
  page,
}) => {
  await page.emulateMedia({ reducedMotion: "reduce" });
  for (const kind of ["minimal", "product"]) {
    for (const modal of [false, true]) {
      await page.setViewportSize({ width: 1440, height: 900 });
      const inline = page.locator("#headless-" + kind);
      await page.goto(demo + "reader/" + kind);
      if (modal) await inline.locator(".pl-photo-open").click();
      const root = modal ? page.locator("dialog") : inline;
      const frame = root.locator(".pl-photo-view");
      const width = required(await frame.boundingBox()).width;
      const more = root.locator(".pl-photo-more");
      await more.click();
      await root.getByRole("button", { name: "Information", exact: true }).click();
      const panel = root.locator(".pl-photo-information");
      await expect(panel).toBeVisible();
      await expect(root.locator(".pl-photo-panel")).toBeHidden();
      await expect
        .poll(async () => required(await frame.boundingBox()).width)
        .toBeLessThan(width - 200);
      await root.locator(".pl-photo-next").click();
      await expect(panel).toContainText(kind === "product" ? "Side view" : "Across the valley");
      await more.click();
      await page.keyboard.press("Escape");
      await expect(panel).toBeVisible();
      await page.setViewportSize({ width: 390, height: 844 });
      await root.getByLabel("Expand information").click();
      await expect(root.getByLabel("Collapse information")).toBeVisible();
      await page.keyboard.press("Escape");
      await expect(more).toBeFocused();
      if (modal) await page.keyboard.press("Escape");
      await page.goto("about:blank");
    }
  }
});

test("native fullscreen keeps information inside the visible gallery", async ({
  page,
  browserName,
}) => {
  test.skip(
    browserName !== "chromium",
    "Native fullscreen geometry in the headless Chromium window",
  );
  await page.setViewportSize({ width: 2560, height: 1440 });
  for (const kind of ["minimal", "product"]) {
    await page.goto(demo + "examples/headless/" + kind + "/");
    for (const modal of [false, true]) {
      const inline = page.locator("#headless-" + kind);
      if (modal) await inline.locator(".pl-photo-open").click();
      const root = modal ? page.locator("dialog") : inline;
      await root.getByLabel("Enter fullscreen").click();
      await expect(root.getByLabel("Exit fullscreen")).toBeVisible();
      if (kind === "product") {
        await root.getByLabel("Play slideshow").click();
        await expect(root.locator(".pl-photo-header .pl-photo-time")).toBeInViewport();
        await expect(root.locator(".pl-photo-header progress")).toBeInViewport();
        await root.getByLabel("Pause slideshow").click();
      }
      await root.locator(".pl-photo-more").click();
      await root.getByRole("button", { name: "Information", exact: true }).click();
      const panel = root.locator(".pl-photo-information");
      await expect(panel).toBeInViewport({ ratio: 0.99 });
      await expect(panel).toContainText("px");
      await expect(root.getByLabel("Close information")).toBeInViewport();
      await root.locator(".pl-photo-next").click();
      await expect(panel).toContainText(kind === "minimal" ? "Across the valley" : "Side view");
      await root.getByLabel("Close information").click();
      await root.getByLabel("Exit fullscreen").click();
      await expect.poll(() => page.evaluate(() => !!document.fullscreenElement)).toBe(false);
      if (modal) await root.getByLabel("Close gallery").click();
    }
  }
});

test("Product keeps both playback indicators on the customizable toolbar", async ({ page }) => {
  await page.goto(demo + "examples/headless/product/");
  await page.addStyleTag({
    content:
      ".pl-photo-product { --product-toolbar-bg: #182237; --product-toolbar-fg: #fff; --product-toolbar-accent: #fad283; }",
  });
  const inline = page.locator("#product-gallery");
  for (const modal of [false, true]) {
    if (modal) await inline.locator(".pl-photo-open").click();
    const root = modal ? page.locator("dialog") : inline;
    const toolbar = root.locator(".pl-photo-header");
    await expect(toolbar).toHaveCSS("background-color", "rgb(24, 34, 55)");
    await root.getByLabel("Play slideshow").click();
    await expect(toolbar.locator(".pl-photo-time")).toBeVisible();
    await expect(toolbar.locator(".pl-photo-progress")).toHaveCSS("color", "rgb(250, 210, 131)");
    await root.getByLabel("Pause slideshow").click();
    for (const [width, height] of [
      [2560, 1440],
      [768, 1024],
      [390, 844],
      [844, 390],
    ] as const) {
      await page.setViewportSize({ width, height });
      const box = required(await toolbar.boundingBox());
      const progress = required(await toolbar.locator("progress").boundingBox());
      const time = required(await toolbar.locator(".pl-photo-time").boundingBox());
      expect(Math.abs(progress.y - box.y)).toBeLessThan(1);
      expect(Math.abs(progress.width - box.width)).toBeLessThan(1);
      expect(time.y).toBeGreaterThanOrEqual(box.y + progress.height);
      expect(time.y + time.height).toBeLessThanOrEqual(box.y + box.height);
    }
    await page.setViewportSize({ width: 1440, height: 900 });
    if (modal) await root.getByLabel("Close gallery").click();
  }
});
