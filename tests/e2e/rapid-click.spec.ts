import { expect, test, type Locator } from "@playwright/test";
import { required } from "../required.js";

test.describe.configure({ mode: "serial" });

interface TrackSample {
  time: number;
  track: number;
  activeId: string | null;
  centeredId: string | null;
}

interface TrackInterruption {
  time: number;
  beforeTrack: number;
  afterTrack: number;
  beforeSlides: Record<string, number>;
  afterSlides: Record<string, number>;
}

interface TrackDiagnostics {
  samples: TrackSample[];
  interruptions: TrackInterruption[];
}

interface ClickDiagnostics {
  events: Array<{ type: string; time: number; transform: string; width: number }>;
  transforms: Array<{ time: number; transform: string; width: number }>;
}

// Installed by the corresponding page.evaluate call in each isolated Playwright page.
declare global {
  interface Window {
    __trackDiagnostics: TrackDiagnostics & { stop(): void };
    __rapidClickDiagnostics: ClickDiagnostics;
  }
}

async function waitForStableWidth(locator: Locator, requiredFrames = 8): Promise<number> {
  return locator.evaluate(
    (element, frameCount) =>
      new Promise<number>((resolve) => {
        let stableFrames = 0;
        let previous = element.getBoundingClientRect().width;
        const inspect = (): void => {
          const current = element.getBoundingClientRect().width;
          stableFrames = Math.abs(current - previous) < 0.05 ? stableFrames + 1 : 0;
          previous = current;
          if (stableFrames >= frameCount) resolve(current);
          else requestAnimationFrame(inspect);
        };
        requestAnimationFrame(inspect);
      }),
    requiredFrames,
  );
}

async function waitForClickCadence(viewport: Locator, intervalMs: number): Promise<void> {
  await viewport.evaluate(async (element, interval) => {
    const pointerDownTime = Number((element as HTMLElement).dataset.lastPointerDownTime);
    while (performance.now() - pointerDownTime < interval) {
      await new Promise<void>((resolve) => requestAnimationFrame(() => resolve()));
    }
  }, intervalMs);
}

async function waitForStableTrack(viewport: Locator, requiredFrames = 8): Promise<number> {
  return viewport.evaluate(
    (element, frameCount) =>
      new Promise<number>((resolve) => {
        const read = (): number =>
          Number.parseFloat((element as HTMLElement).style.getPropertyValue("--pl-track-offset")) ||
          0;
        let stableFrames = 0;
        let previous = read();
        const inspect = (): void => {
          const current = read();
          stableFrames = Math.abs(current - previous) < 0.05 ? stableFrames + 1 : 0;
          previous = current;
          if (stableFrames >= frameCount) resolve(current);
          else requestAnimationFrame(inspect);
        };
        requestAnimationFrame(inspect);
      }),
    requiredFrames,
  );
}

async function startTrackDiagnostics(viewport: Locator, control: Locator): Promise<void> {
  await control.evaluate(
    (button, viewportElement) => {
      const viewport = viewportElement as HTMLElement;
      const samples: TrackSample[] = [];
      const interruptions: TrackInterruption[] = [];
      let running = true;
      const readTrack = (): number =>
        Number.parseFloat(viewport.style.getPropertyValue("--pl-track-offset")) || 0;
      const readSlides = (): Record<string, number> =>
        Object.fromEntries(
          [...viewport.querySelectorAll<HTMLElement>(".pl-page-view__slide")].map((slide) => [
            slide.dataset.slideId ?? "",
            slide.getBoundingClientRect().x,
          ]),
        );
      const sample = (): void => {
        if (!running) return;
        const viewportRect = viewport.getBoundingClientRect();
        const centerX = viewportRect.x + viewportRect.width / 2;
        const centerY = viewportRect.y + viewportRect.height / 2;
        const slides = [...viewport.querySelectorAll<HTMLElement>(".pl-page-view__slide")];
        const centered = slides.find((slide) => {
          const rect = slide.getBoundingClientRect();
          return (
            rect.left <= centerX &&
            rect.right >= centerX &&
            rect.top <= centerY &&
            rect.bottom >= centerY
          );
        });
        samples.push({
          time: performance.now(),
          track: readTrack(),
          activeId:
            viewport.querySelector<HTMLElement>('.pl-page-view__slide[aria-hidden="false"]')
              ?.dataset.slideId ?? null,
          centeredId: centered?.dataset.slideId ?? null,
        });
        requestAnimationFrame(sample);
      };
      button.addEventListener(
        "pointerdown",
        () => {
          (button as HTMLElement).dataset.lastPointerDownTime = String(performance.now());
        },
        { capture: true },
      );
      button.addEventListener(
        "click",
        () => {
          const beforeTrack = readTrack();
          const beforeSlides = readSlides();
          queueMicrotask(() =>
            interruptions.push({
              time: performance.now(),
              beforeTrack,
              afterTrack: readTrack(),
              beforeSlides,
              afterSlides: readSlides(),
            }),
          );
        },
        { capture: true },
      );
      window.__trackDiagnostics = {
        samples,
        interruptions,
        stop: () => {
          running = false;
        },
      };
      requestAnimationFrame(sample);
    },
    await viewport.elementHandle(),
  );
}

async function rapidClicks(control: Locator, count = 5): Promise<void> {
  const box = required(await control.boundingBox());
  const point = { x: box.x + box.width / 2, y: box.y + box.height / 2 };
  const intervalMs = 1000 / 30;
  for (let click = 0; click < count; click += 1) {
    await control.page().mouse.click(point.x, point.y);
    if (click < count - 1) await waitForClickCadence(control, intervalMs);
  }
}

async function stopTrackDiagnostics(viewport: Locator): Promise<TrackDiagnostics> {
  await waitForStableTrack(viewport);
  return viewport.evaluate(() => {
    const diagnostics = window.__trackDiagnostics;
    diagnostics.stop();
    return { samples: diagnostics.samples, interruptions: diagnostics.interruptions };
  });
}

function expectContinuousCoverage(diagnostics: TrackDiagnostics): void {
  const firstMotion = diagnostics.samples.findIndex((sample) => Math.abs(sample.track) > 0.5);
  expect(firstMotion).toBeGreaterThanOrEqual(0);
  expect(diagnostics.samples.slice(firstMotion).every((sample) => sample.centeredId !== null)).toBe(
    true,
  );
  for (const interruption of diagnostics.interruptions) {
    for (const [id, beforeX] of Object.entries(interruption.beforeSlides)) {
      const afterX = interruption.afterSlides[id];
      if (afterX !== undefined) expect(Math.abs(afterX - beforeX)).toBeLessThan(2);
    }
  }
}

test("mouse clicks at thirty per second do not strand the active photograph at an intermediate zoom", async ({
  page,
}, testInfo) => {
  await page.goto("/");
  const example = page.locator("#standalone-zoom");
  await example.scrollIntoViewIfNeeded();
  await expect(example).toHaveAttribute("data-initialized", "true");
  const viewport = example.locator(".pl-zoom-view");
  const content = viewport.locator(".pl-zoom-view__content");
  const image = viewport.locator(".pl-content--image");
  await expect(image).toBeVisible();
  let viewportBox = required(await viewport.boundingBox());
  let point = {
    x: viewportBox.x + viewportBox.width / 2,
    y: viewportBox.y + viewportBox.height / 2,
  };
  const initialWidth = required(await image.boundingBox()).width;

  await page.mouse.dblclick(point.x, point.y, { delay: 70 });
  await expect
    .poll(async () => (await image.boundingBox())?.width ?? 0)
    .toBeGreaterThan(initialWidth + 20);
  const secondaryWidth = await waitForStableWidth(image);
  await example.getByRole("button", { name: "Reset", exact: true }).click();
  await expect
    .poll(async () => Math.abs(((await image.boundingBox())?.width ?? 0) - initialWidth))
    .toBeLessThan(1);
  await viewport.scrollIntoViewIfNeeded();
  viewportBox = required(await viewport.boundingBox());
  point = { x: viewportBox.x + viewportBox.width / 2, y: viewportBox.y + viewportBox.height / 2 };

  await viewport.evaluate(
    (element, contentElement) => {
      const target = contentElement as HTMLElement;
      const diagnostics: ClickDiagnostics = { events: [], transforms: [] };
      for (const type of ["pointerdown", "pointerup", "click"] as const) {
        element.addEventListener(
          type,
          () => {
            if (type === "pointerdown")
              (element as HTMLElement).dataset.lastPointerDownTime = String(performance.now());
            diagnostics.events.push({
              type,
              time: performance.now(),
              transform: target.style.transform,
              width: target.getBoundingClientRect().width,
            });
          },
          { capture: true },
        );
      }
      new MutationObserver(() => {
        diagnostics.transforms.push({
          time: performance.now(),
          transform: target.style.transform,
          width: target.getBoundingClientRect().width,
        });
      }).observe(target, { attributes: true, attributeFilter: ["style"] });
      window.__rapidClickDiagnostics = diagnostics;
    },
    await content.elementHandle(),
  );

  const clickCount = 5;
  const clickIntervalMs = 1000 / 30;
  for (let click = 0; click < clickCount; click += 1) {
    await page.mouse.click(point.x, point.y);
    if (click < clickCount - 1) await waitForClickCadence(viewport, clickIntervalMs);
  }

  const finalWidth = await waitForStableWidth(image);
  const internalZoom = await example.locator("[data-role='diagnostics'] dd").nth(2).textContent();
  const diagnostics = await page.evaluate(() => window.__rapidClickDiagnostics);
  await testInfo.attach("rapid-click-diagnostics.json", {
    body: Buffer.from(
      JSON.stringify(
        {
          clickCount,
          clicksPerSecond: 30,
          initialWidth,
          secondaryWidth,
          finalWidth,
          internalZoom,
          ...diagnostics,
        },
        null,
        2,
      ),
    ),
    contentType: "application/json",
  });

  expect(diagnostics.events.filter((event) => event.type === "pointerdown")).toHaveLength(
    clickCount,
  );
  expect(new Set(diagnostics.transforms.map((sample) => sample.transform)).size).toBeGreaterThan(2);
  expect(
    Math.min(Math.abs(finalWidth - initialWidth), Math.abs(finalWidth - secondaryWidth)),
  ).toBeLessThan(2);
});

test("rapid photograph navigation never strands the track between slides", async ({
  page,
}, testInfo) => {
  await page.goto("/");
  const example = page.locator("#inline-gallery");
  await example.scrollIntoViewIfNeeded();
  await expect(example).toHaveAttribute("data-initialized", "true");
  const viewport = example.locator(".demo-viewport");
  const next = example.getByRole("button", { name: "Next →", exact: true });
  await next.scrollIntoViewIfNeeded();
  await startTrackDiagnostics(viewport, next);

  await rapidClicks(next);
  await expect(example.locator(".demo-counter")).toHaveText("6 / 7");
  const diagnostics = await stopTrackDiagnostics(viewport);
  await testInfo.attach("rapid-track-diagnostics.json", {
    body: Buffer.from(JSON.stringify(diagnostics, null, 2)),
    contentType: "application/json",
  });

  expectContinuousCoverage(diagnostics);
  expect(diagnostics.samples.at(-1)?.track).toBe(0);
  expect(diagnostics.samples.at(-1)?.centeredId).toBe("coast");
});

test("rapid mixed-media navigation carries motion through to the active video", async ({
  page,
}, testInfo) => {
  await page.goto("/");
  const mixed = page.locator("#mixed-media");
  await mixed.scrollIntoViewIfNeeded();
  await expect(mixed).toHaveAttribute("data-initialized", "true");
  const mixedViewport = mixed.locator(".demo-viewport");
  const next = mixed.getByRole("button", { name: "Next →", exact: true });
  await next.scrollIntoViewIfNeeded();
  await startTrackDiagnostics(mixedViewport, next);

  await rapidClicks(next);
  await expect(mixed.locator(".demo-counter")).toHaveText("3 / 3");
  const activeVideoSlide = mixed.locator('.pl-page-view__slide[aria-hidden="false"]');
  await expect(activeVideoSlide).toHaveAttribute("data-slide-id", "mixed-video");
  const video = activeVideoSlide.locator("video[controls]");
  await expect(video).toBeVisible();
  const diagnostics = await stopTrackDiagnostics(mixedViewport);
  const finalTrack = diagnostics.samples.at(-1)?.track ?? Number.NaN;
  const [mixedViewportBox, activeVideoBox] = await Promise.all([
    mixedViewport.boundingBox(),
    activeVideoSlide.boundingBox(),
  ]);
  await testInfo.attach("video-transition-diagnostics.json", {
    body: Buffer.from(
      JSON.stringify({ clickCount: 5, clicksPerSecond: 30, finalTrack, ...diagnostics }, null, 2),
    ),
    contentType: "application/json",
  });

  expectContinuousCoverage(diagnostics);
  expect(Math.min(...diagnostics.samples.map((sample) => sample.track))).toBeLessThan(
    -required(mixedViewportBox).width * 1.5,
  );
  const secondInputTime = required(diagnostics.interruptions[1]).time;
  const afterTakeover = diagnostics.samples.filter((sample) => sample.time >= secondInputTime);
  const completionIndex = afterTakeover.findIndex(
    (sample) =>
      sample.track === 0 &&
      sample.activeId === "mixed-video" &&
      sample.centeredId === "mixed-video",
  );
  expect(completionIndex).toBeGreaterThan(0);
  expect(afterTakeover.slice(0, completionIndex).every((sample) => sample.track !== 0)).toBe(true);
  for (let index = 1; index < completionIndex; index += 1) {
    expect(required(afterTakeover[index]).track).toBeLessThanOrEqual(
      required(afterTakeover[index - 1]).track + 2,
    );
  }
  expect(finalTrack).toBe(0);
  expect(Math.abs((activeVideoBox?.x ?? 0) - (mixedViewportBox?.x ?? 0))).toBeLessThan(2);
  const hitSlideId = await video.evaluate((element) => {
    const rect = element.getBoundingClientRect();
    return (
      document
        .elementsFromPoint(rect.x + rect.width / 2, rect.y + rect.height / 2)
        .map((candidate) => candidate.closest<HTMLElement>(".pl-page-view__slide")?.dataset.slideId)
        .find((id) => id !== undefined) ?? null
    );
  });
  expect(hitSlideId).toBe("mixed-video");
});
