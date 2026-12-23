import { afterEach, expect, it, vi } from "vitest";
import { ZoomView } from "@pixeleafjs/zoom-view";
import { PageView } from "@pixeleafjs/page-view";

const galleries: PageView[] = [];
const settle = (): Promise<void> => new Promise((resolve) => setTimeout(resolve, 0));

afterEach(() => {
  for (const gallery of galleries.splice(0)) gallery.destroy();
  vi.restoreAllMocks();
  document.body.replaceChildren();
});

function viewport(): HTMLElement {
  const element = document.createElement("div");
  document.body.append(element);
  return element;
}

it("keeps requested, mounted and visual positions distinct until settlement", async () => {
  let render!: (element: HTMLElement) => void;
  let finish!: () => void;
  const target = new Promise<HTMLElement>((resolve) => {
    render = resolve;
  });
  const transition = new Promise<void>((resolve) => {
    finish = resolve;
  });
  const gallery = new PageView({
    slideCount: 3,
    viewportElement: viewport(),
    preload: 0,
    slideRenderer: ({ index }) => (index === 2 ? target : document.createElement("div")),
    transition: ({ to }) => (to.index === 2 ? transition : undefined),
  });
  galleries.push(gallery);
  await settle();
  const events: string[] = [];
  gallery.on("change", () => events.push("change"));
  gallery.on("renderend", () => events.push("renderend"));
  gallery.goTo(2);
  expect(gallery.currIndex).toBe(2);
  expect(gallery.currSlide?.index).toBe(0);
  expect(gallery.diagnostics.pendingRequests).toBe(1);
  render(document.createElement("div"));
  await settle();
  const host = gallery.currSlide?.element.parentElement;
  expect(gallery.currSlide?.index).toBe(2);
  expect(host?.style.getPropertyValue("--pl-offset")).toBe("2");
  expect(events).toEqual(["renderend"]);
  finish();
  await settle();
  expect(host?.style.getPropertyValue("--pl-offset")).toBe("0");
  expect(events).toEqual(["renderend", "change"]);
  expect(gallery.diagnostics).toMatchObject({
    mountedSlides: 1,
    cachedSlides: 1,
    pendingRequests: 0,
  });
});

it("finishes disposing the window when one custom destroy hook throws", async () => {
  const cleanup = vi.fn();
  const error = new Error("custom destroy");
  const report = vi.spyOn(console, "error").mockImplementation(() => undefined);
  const gallery = new PageView({
    slideCount: 3,
    viewportElement: viewport(),
    transition: "instant",
    slideRenderer: ({ index }) => ({
      element: document.createElement("div"),
      mount() {},
      destroy() {
        cleanup(index);
        if (!index) throw error;
      },
    }),
  });
  galleries.push(gallery);
  await settle();
  gallery.destroy();
  gallery.destroy();
  expect(cleanup).toHaveBeenCalledTimes(3);
  expect(gallery.diagnostics.mountedSlides).toBe(0);
  expect(gallery.element.children).toHaveLength(0);
  expect(report).toHaveBeenCalledWith(expect.any(String), error);
});

it("discards a failed unmount instead of caching an unusable view", async () => {
  const report = vi.spyOn(console, "error").mockImplementation(() => undefined);
  const cleanup = vi.fn();
  const gallery = new PageView({
    slideCount: 2,
    viewportElement: viewport(),
    preload: 0,
    transition: "instant",
    slideRenderer: ({ index }) =>
      index
        ? document.createElement("div")
        : {
            element: document.createElement("div"),
            mount() {},
            unmount() {
              throw new Error("cannot detach");
            },
            destroy: cleanup,
          },
  });
  galleries.push(gallery);
  await settle();
  gallery.next();
  await settle();
  expect(cleanup).toHaveBeenCalledOnce();
  expect(gallery.diagnostics.cachedSlides).toBe(0);
  expect(gallery.element.children).toHaveLength(1);
  expect(report).toHaveBeenCalledOnce();
});

it("restores borrowed viewport attributes and track styles on destroy", async () => {
  const element = viewport();
  element.dir = "ltr";
  element.className = "custom pl-page-view";
  element.style.setProperty("--pl-track-offset", "7px");
  const gallery = new PageView({
    slideCount: 1,
    viewportElement: element,
    rtl: true,
    direction: "vertical",
    slideRenderer: () => document.createElement("div"),
  });
  galleries.push(gallery);
  await settle();
  gallery.destroy();
  expect(element.dir).toBe("ltr");
  expect(element.className).toBe("custom pl-page-view");
  expect(element.hasAttribute("tabindex")).toBe(false);
  expect(element.style.getPropertyValue("--pl-track-offset")).toBe("7px");
});

it("validates the cache before acquiring a viewport observer", () => {
  const observe = vi.spyOn(ResizeObserver.prototype, "observe");
  const element = viewport();
  expect(
    () =>
      new PageView({
        slideCount: 1,
        viewportElement: element,
        cache: { maxItems: -1 },
        slideRenderer: () => document.createElement("div"),
      }),
  ).toThrow(RangeError);
  expect(observe).not.toHaveBeenCalled();
  expect(element.className).toBe("");
});

it("releases cached content even if the cached error disposer throws", async () => {
  const report = vi.spyOn(console, "error").mockImplementation(() => undefined);
  const destroy = vi.fn();
  let errors = 0;
  const gallery = new PageView({
    slideCount: 2,
    viewportElement: viewport(),
    preload: 0,
    transition: "instant",
    slideRenderer: ({ index }) =>
      index
        ? document.createElement("div")
        : {
            element: document.createElement("div"),
            mount() {},
            destroy,
            on(name: string) {
              const cached = name === "error" && ++errors > 1;
              return () => {
                if (cached) throw new Error("broken disposer");
              };
            },
          },
  });
  galleries.push(gallery);
  await settle();
  gallery.next();
  await settle();
  expect(gallery.diagnostics.cachedSlides).toBe(1);
  gallery.destroy();
  expect(destroy).toHaveBeenCalledOnce();
  expect(report).toHaveBeenCalledOnce();
});

it("extends a contiguous swipe without rebasing when the next input arrives past halfway", async () => {
  const element = viewport();
  vi.spyOn(element, "getBoundingClientRect").mockReturnValue(new DOMRect(0, 0, 1000, 500));
  const frames: FrameRequestCallback[] = [];
  vi.spyOn(globalThis, "requestAnimationFrame").mockImplementation((callback) =>
    frames.push(callback),
  );
  const gallery = new PageView({
    slideCount: 3,
    viewportElement: element,
    slideRenderer: () => document.createElement("div"),
  });
  galleries.push(gallery);
  await settle();
  gallery.next();
  await settle();
  const read = (): number => parseFloat(element.style.getPropertyValue("--pl-track-offset"));
  frames.shift()?.(performance.now() + 64);
  const halfway = read();
  expect(halfway).toBeLessThan(-500);
  gallery.next();
  await settle();
  expect(read()).toBe(halfway);
  expect(gallery.currIndex).toBe(2);
  expect(gallery.currSlide?.element.parentElement?.style.getPropertyValue("--pl-offset")).toBe("2");
});

it.each(["swipe", "custom"])(
  "trims 200 interrupted %s requests even without a pan",
  async (mode) => {
    const element = viewport();
    vi.spyOn(element, "getBoundingClientRect").mockReturnValue(new DOMRect(0, 0, 640, 400));
    const gallery = new PageView({
      slideCount: 100_000,
      preload: 0,
      viewportElement: element,
      transition:
        mode === "swipe"
          ? "swipe"
          : ({ from, signal }) => {
              if (!from) return;
              return new Promise<void>((resolve) =>
                signal.addEventListener("abort", () => resolve(), { once: true }),
              );
            },
      slideRenderer: () => document.createElement("div"),
    });
    galleries.push(gallery);
    await settle();
    for (let i = 1; i <= 200; i++) {
      const started = new Promise<void>((resolve) => {
        const off = gallery.on("motionchange", ({ active }) => {
          if (active) {
            off();
            resolve();
          }
        });
      });
      gallery.goTo(i);
      await started;
      expect(gallery.currSlide?.index).toBe(i);
    }
    element.dispatchEvent(new PointerEvent("pointerdown", { bubbles: true }));
    element.dispatchEvent(new PointerEvent("pointerup", { bubbles: true }));
    await settle();
    expect(gallery.isMoving).toBe(false);
    expect(gallery.diagnostics).toMatchObject({ mountedSlides: 1, pendingRequests: 0 });
    expect(element.children).toHaveLength(1);
    expect(gallery.diagnostics.cachedSlides).toBeLessThanOrEqual(10);
  },
);

it("also releases temporary neighbors when a pan takes over and is cancelled", async () => {
  const element = viewport();
  vi.spyOn(element, "getBoundingClientRect").mockReturnValue(new DOMRect(0, 0, 640, 400));
  const slide = new ZoomView({
    content: { type: "test", mount: () => document.createElement("div"), destroy: vi.fn() },
  });
  const gallery = new PageView({
    slideCount: 100_000,
    preload: 0,
    viewportElement: element,
    transition: ({ from, signal }) => {
      if (!from) return;
      return new Promise<void>((resolve) =>
        signal.addEventListener("abort", () => resolve(), { once: true }),
      );
    },
    slideRenderer: ({ index }) => (index === 0 ? slide : document.createElement("div")),
  });
  galleries.push(gallery);
  await settle();
  gallery.goTo(5);
  await settle();
  element.dispatchEvent(new PointerEvent("pointerdown", { bubbles: true }));
  slide.emit("navigationstart", { axis: "x" });
  await settle();
  slide.emit("navigationend", { axis: "x", velocity: 0, offset: 0, cancelled: true });
  element.dispatchEvent(new PointerEvent("pointerup", { bubbles: true }));
  await settle();
  expect(gallery.diagnostics).toMatchObject({ mountedSlides: 1, pendingRequests: 0 });
  expect(gallery.currSlide?.id).toBe(0);
});
