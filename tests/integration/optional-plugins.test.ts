import { afterEach, expect, it, vi } from "vitest";
import { PageView } from "@pixeleafjs/page-view";
import { DeepZoomContent, ThumbnailPlugin, type TileSource } from "@pixeleafjs/plugins";
import { ZoomView } from "@pixeleafjs/zoom-view";
import { required } from "../required.js";

const cleanup: Array<() => void> = [];
const settle = (): Promise<void> => new Promise((resolve) => setTimeout(resolve, 0));

afterEach(() => {
  for (const dispose of cleanup.splice(0)) dispose();
  vi.restoreAllMocks();
  document.body.replaceChildren();
});

function gallery(): PageView {
  const view = new PageView({
    slideCount: 100_000,
    initialIndex: 50_000,
    preload: 0,
    viewportElement: document.createElement("div"),
    transition: "instant",
    slideRenderer: () => document.createElement("div"),
  });
  cleanup.push(() => view.destroy());
  return view;
}

it("keeps native wheel handling independent of the plugin registry", () => {
  const view = new ZoomView({
    content: { type: "test", mount: () => document.createElement("div"), destroy: vi.fn() },
    wheelMode: "zoom",
  });
  cleanup.push(() => view.destroy());
  expect(view.plugins.names).toEqual([]);
  expect(view.options.wheelMode).toBe("zoom");
  expect(view.plugins.hasCapability("wheel-zoom")).toBe(false);
  expect(view.plugins.hasCapability("wheel-pan")).toBe(false);
});

it("uses a bounded radius, preserves focus and leaves unrelated container children intact", async () => {
  const view = gallery();
  const container = document.createElement("nav");
  document.body.append(container);
  container.append(document.createTextNode("Original"));
  const render = vi.fn(({ index }: { index: number }) => document.createTextNode(String(index)));
  view.plugins.use(ThumbnailPlugin.create({ container, render, windowSize: 2 }));
  await settle();
  const buttons = (): HTMLButtonElement[] => [...container.querySelectorAll("button")];
  expect(buttons()).toHaveLength(5);
  const target = required(buttons()[3]);
  target.focus();
  render.mockClear();
  target.click();
  await settle();
  expect(view.currIndex).toBe(50_001);
  expect(document.activeElement === target).toBe(true);
  expect(target.getAttribute("aria-current")).toBe("true");
  expect(render.mock.calls.length).toBeLessThan(5);
  view.setSlideCount(0);
  expect(buttons()).toHaveLength(0);
  view.destroy();
  expect(container.textContent).toBe("Original");
});

it("rolls back failed thumbnail setup including partial buttons and subscriptions", () => {
  const view = gallery();
  const container = document.createElement("nav");
  const before = view.listenerCount("change");
  expect(() =>
    view.plugins.use(
      ThumbnailPlugin.create({
        container,
        render({ index }) {
          if (index === 50_000) throw new Error("failed renderer");
          return document.createElement("span");
        },
      }),
    ),
  ).toThrow("failed renderer");
  expect.soft(container.childElementCount).toBe(0);
  expect(view.listenerCount("change")).toBe(before);
});

it("releases the click listener when the thumbnail plugin is disposed", async () => {
  const view = gallery();
  const container = document.createElement("nav");
  view.plugins.use(
    ThumbnailPlugin.create({ container, render: () => document.createElement("span") }),
  );
  await settle();
  const button = required(container.querySelector("button"));
  view.plugins.destroy();
  button.click();
  expect(view.currIndex).toBe(50_000);
});

function tiles(options: Partial<TileSource> = {}) {
  const instance = new DeepZoomContent({
    width: 1024,
    height: 1024,
    maxLevel: 3,
    getTileUrl: () => "tile.jpg",
    ...options,
  });
  cleanup.push(() => instance.destroy());
  return instance;
}

function context() {
  const controller = new AbortController();
  return {
    controller,
    signal: controller.signal,
    viewportSize: { width: 1024, height: 1024 },
    container: document.body,
  };
}

it("validates source geometry and tile size before any request", () => {
  expect(() => tiles({ tileSize: 0 })).toThrow(RangeError);
  expect(() => tiles({ width: Infinity })).toThrow(RangeError);
  expect(() => tiles({ height: -1 })).toThrow(RangeError);
  expect(() => tiles({ maxLevel: 2.5 })).toThrow(RangeError);
});

it("bounds concurrent URL resolution and aborts even a resolver ignoring its signal", async () => {
  let release!: (url: string) => void;
  const gate = new Promise<string>((resolve) => {
    release = resolve;
  });
  const calls = vi.fn(() => gate);
  const content = tiles({ getTileUrl: calls });
  const mounted = content.mount(context());
  expect.soft(calls.mock.calls.length).toBeLessThanOrEqual(4);
  content.destroy();
  release("late.jpg");
  await expect(mounted).rejects.toMatchObject({ name: "AbortError" });
  expect(calls.mock.calls.length).toBeLessThanOrEqual(4);
});

it("uses both dimensions, waits for image readiness and releases owned images", async () => {
  const images: HTMLImageElement[] = [];
  vi.spyOn(HTMLImageElement.prototype, "src", "set").mockImplementation(function (
    this: HTMLImageElement,
  ) {
    images.push(this);
    queueMicrotask(() => this.dispatchEvent(new Event("load")));
  });
  const requests = vi.fn(() => "tile.jpg");
  const content = tiles({ width: 256, height: 4096, getTileUrl: requests });
  const root = await content.mount(context());
  document.body.append(root);
  expect.soft(requests).toHaveBeenCalledTimes(4);
  expect.soft(images).toHaveLength(4);
  content.destroy();
  expect(root.isConnected).toBe(false);
  expect(root.childElementCount).toBe(0);
});

it("rejects failed tiles and stops sibling requests", async () => {
  const signals: AbortSignal[] = [];
  vi.spyOn(HTMLImageElement.prototype, "src", "set").mockImplementation(function (
    this: HTMLImageElement,
  ) {
    queueMicrotask(() => this.dispatchEvent(new Event("error")));
  });
  const content = tiles({
    getTileUrl: ({ signal }) => {
      signals.push(signal);
      return "bad.jpg";
    },
  });
  await expect(content.mount(context())).rejects.toThrow();
  expect(signals.every((signal) => signal.aborted)).toBe(true);
});

it("aborts pending images on unmount and permits a fresh mount", async () => {
  const images: HTMLImageElement[] = [];
  vi.spyOn(HTMLImageElement.prototype, "src", "set").mockImplementation(function (
    this: HTMLImageElement,
  ) {
    images.push(this);
  });
  const content = tiles({ width: 128, height: 80 });
  const pending = content.mount(context());
  await settle();
  content.unmount();
  images[0]?.dispatchEvent(new Event("load"));
  await expect(pending).rejects.toMatchObject({ name: "AbortError" });
  const current = content.mount(context());
  await settle();
  images[1]?.dispatchEvent(new Event("load"));
  const root = await current;
  expect(root.childElementCount).toBe(1);
  expect(images[1]?.style.width).toBe("128px");
});

it("reports thumbnail update failures without breaking change delivery", async () => {
  const view = gallery();
  const report = vi.spyOn(console, "error").mockImplementation(() => undefined);
  const container = document.createElement("nav");
  view.plugins.use(
    ThumbnailPlugin.create({
      container,
      render({ index, active }) {
        if (active && index === 50_001) throw new Error("bad thumbnail");
        return document.createElement("span");
      },
    }),
  );
  await settle();
  const changed = vi.fn();
  view.on("change", changed);
  view.next();
  await settle();
  expect(changed).toHaveBeenCalledOnce();
  expect(report).toHaveBeenCalledOnce();
  view.next();
  await settle();
  expect(container.querySelector<HTMLElement>('[aria-current="true"]')?.dataset.index).toBe(
    "50002",
  );
});

it("settles an ignored URL lookup on parent abort and rejects pre-cancelled work", async () => {
  const pending = new Promise<string>(() => undefined);
  const getTileUrl = vi.fn(() => pending);
  const content = tiles({ getTileUrl });
  const mount = context();
  const result = content.mount(mount);
  mount.controller.abort();
  await expect(result).rejects.toMatchObject({ name: "AbortError" });
  await expect(content.mount(mount)).rejects.toMatchObject({ name: "AbortError" });
  expect(getTileUrl).toHaveBeenCalledTimes(4);
});
it("clips the last grid cell to the source dimensions", async () => {
  vi.spyOn(HTMLImageElement.prototype, "src", "set").mockImplementation(function (
    this: HTMLImageElement,
  ) {
    queueMicrotask(() => this.dispatchEvent(new Event("load")));
  });
  const root = await tiles({ width: 513, height: 257 }).mount(context());
  expect(root.children).toHaveLength(6);
  const edge = root.lastElementChild;
  if (!(edge instanceof HTMLImageElement)) throw Error("Missing edge");
  expect(edge.style.width).toBe("1px");
  expect(edge.style.height).toBe("1px");
});
