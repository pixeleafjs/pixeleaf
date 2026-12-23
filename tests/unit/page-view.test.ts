import { afterEach, describe, expect, it, vi } from "vitest";
import { TypedEventEmitter } from "@pixeleafjs/core";
import { PageView } from "@pixeleafjs/page-view";
import { required } from "../required.js";

const views: PageView[] = [];
afterEach(() => {
  views.splice(0).forEach((view) => view.destroy());
  document.body.replaceChildren();
  vi.useRealTimers();
  vi.unstubAllGlobals();
});

function viewport(): HTMLElement {
  const element = document.createElement("div");
  Object.defineProperties(element, { clientWidth: { value: 800 }, clientHeight: { value: 600 } });
  element.getBoundingClientRect = () => ({
    x: 0,
    y: 0,
    left: 0,
    top: 0,
    right: 800,
    bottom: 600,
    width: 800,
    height: 600,
    toJSON: () => ({}),
  });
  document.body.append(element);
  return element;
}

async function settle(): Promise<void> {
  await Promise.resolve();
  await Promise.resolve();
  await new Promise((resolve) => setTimeout(resolve, 0));
}

describe("PageView virtualization", () => {
  it("uses directional velocity for swipe commit and emits a unified cancellable lifecycle", async () => {
    vi.stubGlobal("matchMedia", () => ({
      matches: true,
      addEventListener() {},
      removeEventListener() {},
    }));
    class NavigableView extends TypedEventEmitter<{
      navigationstart: { axis: "x" | "y" };
      navigationmove: { axis: "x" | "y"; offset: number; velocity: number };
      navigationend: { axis: "x" | "y"; offset: number; velocity: number; cancelled: boolean };
    }> {
      readonly element = document.createElement("div");
      mount(container: HTMLElement): void {
        container.append(this.element);
      }
      destroy(): void {
        this.element.remove();
      }
    }
    const slides: NavigableView[] = [];
    const view = new PageView({
      viewportElement: viewport(),
      slideCount: 3,
      preload: 0,
      slideRenderer: () => {
        const slide = new NavigableView();
        slides.push(slide);
        return slide;
      },
    });
    views.push(view);
    await settle();
    const before = vi.fn();
    const change = vi.fn();
    view.on("beforechange", before);
    view.on("change", change);
    const current = view.currSlide?.content as NavigableView;

    current.emit("navigationstart", { axis: "x" });
    current.emit("navigationmove", { axis: "x", offset: -400, velocity: -1 });
    current.emit("navigationmove", { axis: "x", offset: -185, velocity: 1 });
    current.emit("navigationend", { axis: "x", offset: -185, velocity: 1, cancelled: false });
    await settle();
    expect(view.currIndex).toBe(0);
    expect(before).not.toHaveBeenCalled();
    expect(change).not.toHaveBeenCalled();
    expect(view.element.style.getPropertyValue("--pl-track-offset")).toBe("0px");

    current.emit("navigationstart", { axis: "x" });
    current.emit("navigationmove", { axis: "x", offset: -20, velocity: -2 });
    current.emit("navigationend", { axis: "x", offset: -20, velocity: -2, cancelled: false });
    await settle();
    expect(view.currIndex).toBe(0);
    expect(before).not.toHaveBeenCalled();

    current.emit("navigationstart", { axis: "x" });
    current.emit("navigationmove", { axis: "x", offset: -80, velocity: -1 });
    current.emit("navigationend", { axis: "x", offset: -80, velocity: -1, cancelled: false });
    await settle();
    expect(view.currIndex).toBe(1);
    expect(before).toHaveBeenCalledOnce();
    expect(change).toHaveBeenCalledOnce();
  });

  it("snaps a cancelled gesture back without mutating index or emitting change", async () => {
    vi.stubGlobal("matchMedia", () => ({
      matches: true,
      addEventListener() {},
      removeEventListener() {},
    }));
    class NavigableView extends TypedEventEmitter<{
      navigationstart: { axis: "x" | "y" };
      navigationmove: { axis: "x" | "y"; offset: number; velocity: number };
      navigationend: { axis: "x" | "y"; offset: number; velocity: number; cancelled: boolean };
    }> {
      readonly element = document.createElement("div");
      mount(container: HTMLElement): void {
        container.append(this.element);
      }
      destroy(): void {
        this.element.remove();
      }
    }
    const before = vi.fn((action: { preventDefault(): void }) => action.preventDefault());
    const cancellingPlugin = {
      name: "cancel-navigation",
      setup: ({ host }: { host: PageView }) => host.on("beforechange", before),
    };
    const view = new PageView({
      viewportElement: viewport(),
      slideCount: 3,
      preload: 0,
      slideRenderer: () => new NavigableView(),
      plugins: [cancellingPlugin],
    });
    views.push(view);
    await settle();
    const current = view.currSlide?.content as NavigableView;
    const change = vi.fn();
    view.on("change", change);
    current.emit("navigationstart", { axis: "x" });
    current.emit("navigationmove", { axis: "x", offset: -500, velocity: 0 });
    current.emit("navigationend", { axis: "x", offset: -500, velocity: 0, cancelled: false });
    await settle();
    expect(before).toHaveBeenCalledOnce();
    expect(change).not.toHaveBeenCalled();
    expect(view.currIndex).toBe(0);
    expect(view.currSlide?.index).toBe(0);
    expect(view.element.style.getPropertyValue("--pl-track-offset")).toBe("0px");
  });

  it("mounts a bounded window for a 100,000 item collection", async () => {
    const view = new PageView({
      viewportElement: viewport(),
      slideCount: 100_000,
      initialIndex: 50_000,
      preload: [1, 2],
      slideRenderer: ({ index }) =>
        Object.assign(document.createElement("div"), { textContent: String(index) }),
    });
    views.push(view);
    await settle();
    expect(view.currIndex).toBe(50_000);
    expect(view.diagnostics.mountedSlides).toBeLessThanOrEqual(4);
  });

  it("settles rapid internal-control navigation at both collection boundaries", async () => {
    vi.stubGlobal("matchMedia", () => ({
      matches: false,
      addEventListener() {},
      removeEventListener() {},
    }));
    class SlideView {
      readonly element = document.createElement("div");
      mount(container: HTMLElement): void {
        container.append(this.element);
      }
      unmount(): void {
        this.element.remove();
      }
      destroy(): void {
        this.element.remove();
      }
    }
    const element = viewport();
    const internalControl = document.createElement("button");
    element.append(internalControl);
    const view = new PageView({
      viewportElement: element,
      slideCount: 7,
      preload: [1, 2],
      slideRenderer: () => new SlideView(),
    });
    views.push(view);
    await settle();

    for (let click = 0; click < 8; click += 1) {
      internalControl.dispatchEvent(new PointerEvent("pointerdown", { bubbles: true }));
      view.next();
      await new Promise((resolve) => setTimeout(resolve, 100));
    }
    await new Promise((resolve) => setTimeout(resolve, 800));
    expect(view.currIndex).toBe(6);
    expect(view.currSlide?.index).toBe(6);
    expect(element.style.getPropertyValue("--pl-track-offset")).toBe("0px");

    for (let click = 0; click < 8; click += 1) {
      internalControl.dispatchEvent(new PointerEvent("pointerdown", { bubbles: true }));
      view.prev();
      await new Promise((resolve) => setTimeout(resolve, 100));
    }
    await new Promise((resolve) => setTimeout(resolve, 800));
    expect(view.currIndex).toBe(0);
    expect(view.currSlide?.index).toBe(0);
    expect(element.style.getPropertyValue("--pl-track-offset")).toBe("0px");
  });

  it("aborts stale async rendering during rapid navigation", async () => {
    const aborted: number[] = [];
    const resolvers = new Map<number, () => void>();
    const view = new PageView({
      viewportElement: viewport(),
      slideCount: 20,
      preload: 0,
      slideRenderer: async ({ index, signal }) => {
        await new Promise<void>((resolve, reject) => {
          resolvers.set(index, resolve);
          signal.addEventListener(
            "abort",
            () => {
              aborted.push(index);
              reject(signal.reason);
            },
            { once: true },
          );
        });
        return document.createElement("div");
      },
    });
    views.push(view);
    view.goTo(5);
    view.goTo(9);
    resolvers.get(9)?.();
    await settle();
    expect(aborted).toContain(0);
    expect(aborted).toContain(5);
    expect(view.currIndex).toBe(9);
    expect(view.currSlide?.index).toBe(9);
  });

  it("aborts pending rendering when the collection becomes empty", async () => {
    let renderSignal: AbortSignal | undefined;
    const view = new PageView({
      viewportElement: viewport(),
      slideCount: 1,
      preload: 0,
      slideRenderer: ({ signal }) => {
        renderSignal = signal;
        return new Promise<HTMLElement>((_resolve, reject) => {
          signal.addEventListener("abort", () => reject(signal.reason), { once: true });
        });
      },
    });
    views.push(view);
    await Promise.resolve();

    view.setSlideCount(0);
    await settle();

    expect(renderSignal?.aborted).toBe(true);
    expect(view.diagnostics.pendingRequests).toBe(0);
    expect(view.diagnostics.mountedSlides).toBe(0);
  });

  it("destroys a delayed stale result even when its renderer ignores abort", async () => {
    const resolvers = new Map<number, (content: HTMLElement | StaleView) => void>();
    class StaleView {
      readonly element = document.createElement("div");
      readonly destroy = vi.fn(() => this.element.remove());
      mount(container: HTMLElement): void {
        container.append(this.element);
      }
    }
    const view = new PageView({
      viewportElement: viewport(),
      slideCount: 2,
      preload: 0,
      slideRenderer: ({ index }) =>
        new Promise<HTMLElement | StaleView>((resolve) => resolvers.set(index, resolve)),
    });
    views.push(view);
    await Promise.resolve();
    view.goTo(1);
    await Promise.resolve();
    resolvers.get(1)?.(document.createElement("div"));
    await settle();
    const stale = new StaleView();

    resolvers.get(0)?.(stale);
    await settle();

    expect(view.currIndex).toBe(1);
    expect(view.currSlide?.index).toBe(1);
    expect(stale.destroy).toHaveBeenCalledOnce();
  });

  it("does not let an old aborted rejection delete a newer request for the same stable ID", async () => {
    let firstCall = true;
    let resolveReplacement: (() => void) | undefined;
    const view = new PageView({
      viewportElement: viewport(),
      slideCount: 2,
      preload: 0,
      slideRenderer: ({ index, signal }) => {
        if (index === 1) return document.createElement("div");
        if (firstCall) {
          firstCall = false;
          return new Promise<HTMLElement>((_resolve, reject) => {
            signal.addEventListener(
              "abort",
              () => globalThis.setTimeout(() => reject(signal.reason), 20),
              { once: true },
            );
          });
        }
        return new Promise<HTMLElement>((resolve) => {
          resolveReplacement = () => resolve(document.createElement("div"));
        });
      },
    });
    views.push(view);
    await Promise.resolve();
    view.goTo(1);
    await settle();
    view.goTo(0);
    await new Promise((resolve) => setTimeout(resolve, 30));
    expect(view.diagnostics.pendingRequests).toBe(1);
    resolveReplacement?.();
    await settle();
    expect(view.currSlide?.index).toBe(0);
  });

  it("preserves active content by stable ID across consecutive collection edits", async () => {
    const ids = ["a", "b", "c", "d", "e"];
    const view = new PageView({
      viewportElement: viewport(),
      slideCount: ids.length,
      initialIndex: 3,
      preload: 0,
      transition: "instant",
      getSlideId: (index) => required(ids[index]),
      slideRenderer: () => document.createElement("div"),
    });
    views.push(view);
    await settle();

    view.replaceSlides({ start: 1, deleteCount: 2, ids: ["inserted"] });
    await settle();
    expect(view.currIndex).toBe(2);
    expect(view.currSlide?.id).toBe("d");

    view.replaceSlides({ start: 0, deleteCount: 0, ids: ["first", "second"] });
    await settle();
    expect(view.currIndex).toBe(4);
    expect(view.currSlide?.id).toBe("d");

    view.goTo(2);
    await settle();
    expect(view.currSlide?.id).toBe("a");
    view.goTo(3);
    await settle();
    expect(view.currSlide?.id).toBe("inserted");
  });

  it("clears the current record for an empty collection and retries an error record", async () => {
    let fails = true;
    const view = new PageView({
      viewportElement: viewport(),
      slideCount: 1,
      slideRenderer: () => {
        if (fails) throw new Error("temporary");
        return document.createElement("div");
      },
    });
    views.push(view);
    await settle();
    expect(view.element.querySelector(".pl-page-view__status")).not.toBeNull();
    fails = false;
    view.retry();
    await settle();
    expect(view.currSlide?.index).toBe(0);
    view.setSlideCount(0);
    await settle();
    expect(view.currSlide).toBeUndefined();
    expect(view.diagnostics.mountedSlides).toBe(0);
  });

  it("isolates and repeatedly destroys multiple instances", async () => {
    const first = new PageView({
      viewportElement: viewport(),
      slideCount: 3,
      slideRenderer: () => document.createElement("div"),
    });
    const second = new PageView({
      viewportElement: viewport(),
      slideCount: 3,
      slideRenderer: () => document.createElement("div"),
    });
    first.goTo(2);
    await settle();
    expect(first.currIndex).toBe(2);
    expect(second.currIndex).toBe(0);
    first.destroy();
    first.destroy();
    second.destroy();
    second.destroy();
  });

  it("converges after 100 alternating and distant navigation requests without leaked work", async () => {
    vi.stubGlobal("matchMedia", () => ({
      matches: true,
      addEventListener() {},
      removeEventListener() {},
    }));
    const changes: number[] = [];
    const view = new PageView({
      viewportElement: viewport(),
      slideCount: 100_000,
      preload: [1, 2],
      cache: { maxItems: 6 },
      transition: "instant",
      slideRenderer: ({ index }) =>
        Object.assign(document.createElement("div"), { textContent: String(index) }),
    });
    views.push(view);
    await settle();
    view.on("change", ({ index }) => changes.push(index));
    for (let request = 0; request < 100; request += 1) {
      if (request % 5 === 0) view.goTo(request * 997);
      else if (request % 2 === 0) view.next();
      else view.prev();
    }
    const expected = view.currIndex;
    await settle();
    expect(view.currIndex).toBe(expected);
    expect(view.currSlide?.index).toBe(expected);
    expect(view.currSlide?.id).toBe(expected);
    expect(view.diagnostics.pendingRequests).toBe(0);
    expect(view.diagnostics.mountedSlides).toBeLessThanOrEqual(4);
    expect(view.diagnostics.cachedSlides).toBeLessThanOrEqual(6);
    expect(view.element.style.getPropertyValue("--pl-track-offset")).toBe("0px");
    expect(changes).toEqual([expected]);
  });

  it("emits one cancellable lifecycle for programmatic, keyboard and plugin navigation", async () => {
    vi.stubGlobal("matchMedia", () => ({
      matches: true,
      addEventListener() {},
      removeEventListener() {},
    }));
    const attempts: Array<{ from: number; to: number }> = [];
    const view = new PageView({
      viewportElement: viewport(),
      slideCount: 5,
      preload: 0,
      transition: "instant",
      slideRenderer: () => document.createElement("div"),
      plugins: [
        {
          name: "lifecycle-recorder",
          setup: ({ host }) => host.on("beforechange", (action) => attempts.push(action.detail)),
        },
      ],
    });
    views.push(view);
    await settle();
    view.next();
    await settle();
    view.element.dispatchEvent(new KeyboardEvent("keydown", { key: "ArrowRight", bubbles: true }));
    await settle();
    view.goTo(4);
    await settle();
    expect(attempts).toEqual([
      { from: 0, to: 1 },
      { from: 1, to: 2 },
      { from: 2, to: 4 },
    ]);
    expect(view.currIndex).toBe(4);
  });

  it("configures a navigation-aware slide for continuous vertical movement", async () => {
    class NavigableView extends TypedEventEmitter<{
      navigationstart: { axis: "x" | "y" };
      navigationmove: { axis: "x" | "y"; offset: number };
      navigationend: { axis: "x" | "y"; offset: number; velocity: number; cancelled: boolean };
    }> {
      readonly element = document.createElement("div");
      axis: "x" | "y" = "x";
      setNavigationAxis(axis: "x" | "y"): void {
        this.axis = axis;
      }
      mount(container: HTMLElement): void {
        container.append(this.element);
      }
      destroy(): void {
        this.element.remove();
      }
    }
    const slides: NavigableView[] = [];
    const element = viewport();
    const view = new PageView({
      viewportElement: element,
      direction: "vertical",
      slideCount: 3,
      slideRenderer: () => {
        const slide = new NavigableView();
        slides.push(slide);
        return slide;
      },
    });
    views.push(view);
    await settle();
    const current = view.currSlide?.content as NavigableView;
    expect(current.axis).toBe("y");
    current.emit("navigationstart", { axis: "y" });
    current.emit("navigationmove", { axis: "y", offset: -180 });
    expect(element.style.getPropertyValue("--pl-track-offset")).toBe("-180px");
    current.emit("navigationend", { axis: "y", offset: -180, velocity: 0, cancelled: true });
  });
});

describe("PageView cache ownership", () => {
  class SlideView {
    readonly element = document.createElement("div");
    destroyCount = 0;

    mount(container: HTMLElement): void {
      container.append(this.element);
    }
    unmount(): void {
      this.element.remove();
    }

    destroy(): void {
      this.destroyCount += 1;
      this.element.remove();
    }
  }

  function createGallery(maxItems: number) {
    const slides: SlideView[] = [];
    const gallery = new PageView({
      viewportElement: viewport(),
      slideCount: 3,
      preload: 0,
      cache: { maxItems },
      transition: "instant",
      slideRenderer: () => {
        const slide = new SlideView();
        slides.push(slide);
        return slide;
      },
    });
    views.push(gallery);
    return { gallery, slides };
  }

  it("keeps A mounted and alive after A → B → A with one cache slot", async () => {
    const { gallery, slides } = createGallery(1);
    await settle();
    const first = gallery.currSlide?.content;

    gallery.next();
    await settle();
    expect(gallery.diagnostics.cachedSlides).toBe(1);

    gallery.prev();
    await settle();
    expect(gallery.currSlide?.content).toBe(first);
    expect(slides.map((slide) => slide.destroyCount)).toEqual([0, 0]);
    expect(gallery.currSlide?.element.isConnected).toBe(true);
    expect(gallery.diagnostics.cachedSlides).toBe(1);
  });

  it("destroys each instance exactly once across repeated evictions and teardown", async () => {
    const { gallery, slides } = createGallery(1);
    await settle();

    for (const index of [1, 0, 2, 1, 0]) {
      gallery.goTo(index);
      await settle();
      expect(gallery.currSlide?.index).toBe(index);
    }

    // A, B and C were evicted. Only the new B (cached) and new A (mounted) remain.
    const beforeDestroy = slides.map((slide) => slide.destroyCount);
    gallery.destroy();
    gallery.destroy();
    expect(slides.map((slide) => slide.destroyCount)).toEqual([1, 1, 1, 1, 1]);
    expect(beforeDestroy).toEqual([1, 1, 1, 0, 0]);
  });

  it("disposes outgoing views immediately when caching is disabled", async () => {
    const { gallery, slides } = createGallery(0);
    await settle();

    gallery.next();
    await settle();
    expect(slides.map((slide) => slide.destroyCount)).toEqual([1, 0]);

    gallery.prev();
    await settle();
    expect(gallery.diagnostics.cachedSlides).toBe(0);
    expect(slides.map((slide) => slide.destroyCount)).toEqual([1, 1, 0]);

    gallery.destroy();
    gallery.destroy();
    expect(slides.map((slide) => slide.destroyCount)).toEqual([1, 1, 1]);
  });
});
