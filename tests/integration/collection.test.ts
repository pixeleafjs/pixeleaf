import { afterEach, expect, it, vi } from "vitest";
import { PageView, type PageViewOptions } from "@pixeleafjs/page-view";

const galleries: PageView[] = [];

afterEach(() => {
  for (const gallery of galleries.splice(0)) gallery.destroy();
  document.body.replaceChildren();
});

const settle = (): Promise<void> => new Promise((resolve) => setTimeout(resolve, 0));

async function create(options: Partial<PageViewOptions> = {}) {
  const viewportElement = document.createElement("div");
  document.body.append(viewportElement);
  const gallery = new PageView({
    slideCount: 3,
    preload: 0,
    viewportElement,
    transition: "instant",
    slideRenderer: () => document.createElement("div"),
    ...options,
  });
  galleries.push(gallery);
  await settle();
  return gallery;
}

it("preserves the active instance and local count through refresh and repeated edits", async () => {
  const gallery = await create({ initialIndex: 1 });
  const active = gallery.currSlide;
  for (let i = 0; i < 250; i++) {
    gallery.replaceSlides({ start: 0, ids: [`new-${i}`] });
    gallery.replaceSlides({ start: 0, deleteCount: 1 });
  }
  gallery.replaceSlides({ start: 0, items: [{ id: "kept" }] });
  gallery.refresh();
  await settle();
  expect(gallery.slideCount).toBe(4);
  expect(gallery.currIndex).toBe(2);
  expect(gallery.currSlide).toBe(active);
  expect(gallery.currSlide?.id).toBe(1);
  gallery.setSlideCount(6);
  gallery.refresh();
  expect(gallery.slideCount).toBe(6);
});

it("respects a changed count provider without undoing local edits on every refresh", async () => {
  let count = 3;
  const gallery = await create({ slideCount: () => count });
  gallery.replaceSlides({ start: 1, ids: ["insert"] });
  gallery.refresh();
  expect(gallery.slideCount).toBe(4);
  count = 8;
  gallery.refresh();
  expect(gallery.slideCount).toBe(8);
  gallery.goTo(1);
  await settle();
  expect(gallery.currSlide?.id).toBe("insert");
});

it("releases deleted cached slides and explicit state, retaining moved IDs", async () => {
  const destroy = vi.fn();
  const gallery = await create({
    slideRenderer: ({ id }) => ({
      element: document.createElement("div"),
      mount() {},
      destroy: () => {
        destroy(id);
      },
    }),
  });
  gallery.replaceSlides({ start: 0, ids: ["a", "b"] });
  gallery.goTo(0);
  await settle();
  const slide = gallery.currSlide?.content;
  const state = gallery.slideStates.get("a");
  gallery.replaceSlides({ start: 0, deleteCount: 2, ids: ["b", "a"] });
  await settle();
  expect(gallery.currIndex).toBe(1);
  expect(gallery.currSlide?.content).toBe(slide);
  expect(gallery.slideStates.get("a")).toBe(state);
  gallery.goTo(3);
  await settle();
  gallery.replaceSlides({ start: 1, deleteCount: 1 });
  await settle();
  expect(destroy).toHaveBeenCalledWith("a");
  expect(gallery.slideStates.get("a")).not.toBe(state);
  gallery.setSlideCount(0);
  expect(gallery.diagnostics.cachedSlides).toBe(0);
  expect(gallery.diagnostics.mountedSlides).toBe(0);
});

it("does not revive a removed inserted ID after truncation and growth", async () => {
  const gallery = await create();
  gallery.replaceSlides({ start: 2, ids: ["discard"] });
  gallery.setSlideCount(2);
  gallery.setSlideCount(3);
  gallery.goTo(2);
  await settle();
  expect(gallery.currSlide?.id).toBe(2);
});

it("rejects fractional and invalid edits before changing the collection", async () => {
  const gallery = await create();
  expect(() => gallery.replaceSlides({ start: 0.5, ids: ["bad"] })).toThrow(RangeError);
  expect(() => gallery.replaceSlides({ start: 0, count: NaN })).toThrow(RangeError);
  expect(gallery.slideCount).toBe(3);
});

it("keeps a large lazy source and a bounded window when deleting a range", async () => {
  const getSlideId = vi.fn((index: number) => `source-${index}`);
  const gallery = await create({ slideCount: 100_000, initialIndex: 99_999, getSlideId });
  gallery.replaceSlides({ start: 1, deleteCount: 99_998 });
  await settle();
  expect(gallery.currIndex).toBe(1);
  expect(gallery.currSlide?.id).toBe("source-99999");
  expect(getSlideId.mock.calls.length).toBeLessThan(50);
  expect(gallery.diagnostics.mountedSlides).toBe(1);
});
