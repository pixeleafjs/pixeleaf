import { afterEach, expect, it, vi } from "vitest";
import { ZoomView, type ZoomViewOptions } from "@pixeleafjs/zoom-view";

const views: ZoomView[] = [];

afterEach(() => {
  for (const view of views.splice(0)) view.destroy();
  document.body.replaceChildren();
  vi.restoreAllMocks();
});

async function create(options: Partial<ZoomViewOptions> = {}) {
  const viewportElement = document.createElement("div");
  viewportElement.getBoundingClientRect = () => new DOMRect(0, 0, 600, 400);
  document.body.append(viewportElement);
  const view = new ZoomView({
    viewportElement,
    content: {
      type: "image",
      intrinsicSize: { width: 1200, height: 800 },
      mount: () => document.createElement("img"),
      destroy: vi.fn(),
    },
    ...options,
  });
  views.push(view);
  view.mount();
  await Promise.resolve();
  return view;
}

it("resolves the same constrained initial zoom for mount and reset", async () => {
  const view = await create({ initialZoom: 4, maxZoomLevel: 2 });
  expect(view.zoom).toBe(2);
  view.zoomTo(1);
  view.reset();
  expect(view.zoom).toBe(2);
  expect(view.initialZoom).toBe(2);
});

it("applies an explicit minimum above the automatic maximum on mount and rotation", async () => {
  const view = await create({ minZoomLevel: 3 });
  expect(view.zoom).toBe(3);
  view.setRotation(90);
  expect(view.zoom).toBe(3);
});

it("rejects non-finite content dimensions before committing geometry or styles", async () => {
  const view = await create();
  const state = view.state.value;
  expect(() => view.setContentSize({ width: Infinity, height: 500 })).toThrow(RangeError);
  expect(() => view.setContentSize({ width: 500, height: NaN })).toThrow(RangeError);
  expect(view.state.value).toBe(state);
});

it("restores a borrowed viewport and keeps unrelated children on teardown", async () => {
  const viewportElement = document.createElement("figure");
  viewportElement.dataset.ready = "pending";
  const child = document.createElement("figcaption");
  viewportElement.append(child);
  document.body.append(viewportElement);
  const view = await create({ viewportElement });
  view.destroy();
  expect(viewportElement.isConnected).toBe(true);
  expect([...viewportElement.children]).toEqual([child]);
  expect(viewportElement.hasAttribute("tabindex")).toBe(false);
  expect(viewportElement.classList.contains("pl-zoom-view")).toBe(false);
  expect(viewportElement.dataset.ready).toBe("pending");
});

it("keeps the published snapshot and transform coherent through a reentrant update", async () => {
  const view = await create();
  const seen: number[] = [];
  view.on("change", (snapshot) => seen.push(snapshot.zoom));
  view.state.subscribe(({ zoom }) => {
    if (zoom === 1) view.zoomTo(1.5);
  });
  view.zoomTo(1);
  expect(view.zoom).toBe(1.5);
  expect(view.contentElement.style.transform).toContain("scale(1.5)");
  expect(seen).toEqual([1.5]);
});

it("reports an already failed standalone mount when later attached by another host", async () => {
  const error = new Error("load failed");
  const content = {
    type: "image",
    mount: vi.fn(() => Promise.reject<HTMLElement>(error)),
    destroy: vi.fn(),
  };
  const view = await create({ content });
  view.unmount();
  const report = vi.fn();
  view.on("error", report);
  view.mount(document.body);
  expect(report).toHaveBeenCalledWith({ error });
  expect(content.mount).toHaveBeenCalledOnce();
});

it("does not rearm the animation frame when a zoom subscriber destroys the view", async () => {
  const view = await create();
  const frames: FrameRequestCallback[] = [];
  vi.spyOn(globalThis, "requestAnimationFrame").mockImplementation((callback) =>
    frames.push(callback),
  );
  view.once("change", () => view.destroy());
  view.zoomTo(2, undefined, { animate: true });
  expect(frames).toHaveLength(1);
  frames.shift()?.(performance.now() + 16);
  expect(frames).toHaveLength(0);
});

it("restores the exact Fit value at a half-percentage boundary after zoom", async () => {
  const view = await create({ initialZoom: 0.325, minZoomLevel: 0.2 });
  view.zoomTo(1.1);
  view.reset();
  expect(view.zoom).toBe(view.initialZoom);
  expect(Math.round(view.zoom * 100)).toBe(33);
});
it("returns both axes exactly to fit after an asymmetric zoom", async () => {
  const view = new ZoomView({
    content: {
      type: "test",
      intrinsicSize: { width: 1600, height: 1200 },
      mount: () => document.createElement("div"),
      destroy() {},
    },
  });
  view.element.getBoundingClientRect = () => new DOMRect(0, 0, 800, 600);
  view.mount(document.body);
  await Promise.resolve();
  view.zoomTo(1, { x: 120, y: 220 });
  expect(view.zoom).toBeGreaterThan(view.initialZoom);
  view.reset({ animate: false });
  expect(view.pan).toEqual({ x: 0, y: 0 });
  expect(view.zoom).toBe(view.initialZoom);
  view.destroy();
});
