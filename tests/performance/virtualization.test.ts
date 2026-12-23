import { afterEach, expect, it, vi } from "vitest";
import { PageView } from "@pixeleafjs/page-view";

afterEach(() => vi.useRealTimers());

it("keeps DOM usage bounded independent of collection size", async () => {
  const viewport = document.createElement("div");
  document.body.append(viewport);
  const gallery = new PageView({
    viewportElement: viewport,
    slideCount: 100_000,
    initialIndex: 75_000,
    preload: [2, 2],
    cache: { maxItems: 10 },
    getSlideId: (index) => "photo-" + String(index),
    slideRenderer: ({ id }) => {
      const photo = document.createElement("div");
      photo.dataset.photo = String(id);
      return photo;
    },
  });
  for (const index of [75_000, 75_001, 90_000, 100, 10_000, 99_999, 75_000]) {
    if (index !== gallery.currIndex)
      expect(gallery.goTo(index, { transition: "instant" })).toBe(true);
    await vi.waitFor(() => {
      expect(gallery.currSlide?.index).toBe(index);
      expect(gallery.diagnostics.pendingRequests).toBe(0);
    });
    const active = gallery.currSlide;
    expect(active?.id).toBe("photo-" + String(index));
    expect(active?.element.dataset.photo).toBe(active?.id);
    expect(active?.element.isConnected).toBe(true);
    const nodes = viewport.querySelectorAll(".pl-page-view__slide");
    expect(nodes.length).toBeGreaterThan(0);
    expect(nodes.length).toBeLessThanOrEqual(5);
    expect(gallery.diagnostics.mountedSlides).toBe(nodes.length);
    expect(gallery.diagnostics.cachedSlides).toBeLessThanOrEqual(10);
  }
  expect(gallery.diagnostics.cachedSlides).toBeGreaterThan(0);
  gallery.destroy();
  expect(viewport.querySelectorAll(".pl-page-view__slide")).toHaveLength(0);
  expect(gallery.diagnostics).toMatchObject({
    mountedSlides: 0,
    cachedSlides: 0,
    pendingRequests: 0,
  });
  viewport.remove();
});

it("does not report a cold navigation complete before simulated latency elapses", async () => {
  vi.useFakeTimers();
  const viewport = document.createElement("div");
  document.body.append(viewport);
  const gallery = new PageView({
    viewportElement: viewport,
    slideCount: 10,
    preload: 0,
    slideRenderer: async ({ index }) => {
      await new Promise((resolve) => setTimeout(resolve, 250));
      const element = document.createElement("div");
      element.textContent = String(index);
      return element;
    },
  });
  await vi.advanceTimersByTimeAsync(250);
  gallery.goTo(7);
  await vi.advanceTimersByTimeAsync(249);
  expect(gallery.currSlide?.index).not.toBe(7);
  await vi.advanceTimersByTimeAsync(1);
  expect(gallery.currSlide?.index).toBe(7);
  expect(gallery.diagnostics.pendingRequests).toBe(0);
  gallery.destroy();
  viewport.remove();
});
