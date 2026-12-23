import { afterEach, describe, expect, it, vi } from "vitest";
import { TypedEventEmitter } from "@pixeleafjs/core";
import { PageView, type PageViewOptions } from "@pixeleafjs/page-view";
import { ZoomView } from "@pixeleafjs/zoom-view";
import { required } from "../required.js";

class Slide extends TypedEventEmitter<{ error: { error: unknown } }> {
  readonly element = document.createElement("div");
  readonly mount = vi.fn((host: HTMLElement) => {
    host.append(this.element);
  });
  readonly destroy = vi.fn(() => {
    this.element.remove();
  });
  unmount(): void {
    this.element.remove();
  }
}

function deferred<T = void>() {
  let resolve!: (value: T) => void;
  let reject!: (error: Error) => void;
  const promise = new Promise<T>((accept, fail) => {
    resolve = accept;
    reject = fail;
  });
  return { promise, resolve, reject };
}

const galleries: PageView[] = [];

function createGallery(options: Partial<PageViewOptions>): PageView {
  const viewportElement = document.createElement("div");
  document.body.append(viewportElement);
  const gallery = new PageView({
    viewportElement,
    slideCount: 3,
    preload: 0,
    transition: "instant",
    slideRenderer: () => new Slide(),
    ...options,
  });
  galleries.push(gallery);
  return gallery;
}

function settle(): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, 0));
}

afterEach(() => {
  for (const gallery of galleries.splice(0)) gallery.destroy();
  document.body.replaceChildren();
});

describe("PageView request isolation", () => {
  it("keeps navigation to 2 alive when preloaded 1 fails", async () => {
    const neighbor = new Slide();
    const target = deferred<Slide>();
    const gallery = createGallery({
      preload: 1,
      slideRenderer: ({ index }) => {
        if (index === 1) return neighbor;
        if (index === 2) return target.promise;
        return new Slide();
      },
    });
    await settle();
    const errors = vi.fn();
    gallery.on("error", errors);
    gallery.goTo(2);
    neighbor.emit("error", { error: new Error("neighbor") });
    target.resolve(new Slide());
    await settle();

    expect(errors).toHaveBeenCalledWith(expect.objectContaining({ id: 1 }));
    expect(gallery.currIndex).toBe(2);
    expect.soft(gallery.currSlide?.id).toBe(2);
    expect(gallery.diagnostics.pendingRequests).toBe(0);
    gallery.destroy();
    expect(neighbor.destroy).toHaveBeenCalledOnce();
  });

  it("isolates an immediate neighbor retry from the pending destination", async () => {
    const neighbor = new Slide();
    const target = deferred<Slide>();
    const signals: AbortSignal[] = [];
    let attempts = 0;
    const gallery = createGallery({
      preload: 1,
      slideRenderer: ({ index, signal }) => {
        if (index === 1 && ++attempts === 1) return neighbor;
        if (index === 2) {
          signals.push(signal);
          return target.promise;
        }
        return new Slide();
      },
    });
    await settle();
    gallery.once("error", ({ retry }) => retry());
    gallery.goTo(2);
    neighbor.emit("error", { error: new Error("neighbor") });
    expect(signals).toHaveLength(1);
    expect(signals[0]?.aborted).toBe(false);
    target.resolve(new Slide());
    await settle();
    expect(attempts).toBe(2);
    expect(gallery.currSlide?.id).toBe(2);
    expect(gallery.diagnostics.pendingRequests).toBe(0);
  });

  it("releases a stale preload still inside the new window while the target loads", async () => {
    const first = deferred<Slide>();
    const target = deferred<Slide>();
    let attempts = 0;
    const gallery = createGallery({
      preload: 1,
      slideRenderer: ({ index }) => {
        if (index === 1 && ++attempts === 1) return first.promise;
        if (index === 2) return target.promise;
        return new Slide();
      },
    });
    await settle();
    gallery.goTo(2);
    const stale = new Slide();
    first.resolve(stale);
    await settle();
    expect(stale.destroy).toHaveBeenCalledOnce();
    expect(gallery.diagnostics.pendingRequests).toBe(1);

    target.resolve(new Slide());
    await settle();
    expect(attempts).toBe(2);
    expect(gallery.diagnostics.pendingRequests).toBe(0);
  });

  it("keeps a replacement request when the old renderer ignores abort", async () => {
    const old = deferred<Slide>();
    const replacement = deferred<Slide>();
    const signals: AbortSignal[] = [];
    const gallery = createGallery({
      getSlideId: () => "stable",
      slideCount: 1,
      slideRenderer: ({ signal }) => {
        signals.push(signal);
        return signals.length === 1 ? old.promise : replacement.promise;
      },
    });
    gallery.refresh();
    expect(signals[0]?.aborted).toBe(true);
    const stale = new Slide();
    old.resolve(stale);
    await settle();
    expect(gallery.diagnostics.pendingRequests).toBe(1);
    expect(stale.destroy).toHaveBeenCalledOnce();

    const fresh = new Slide();
    replacement.resolve(fresh);
    await settle();
    expect(gallery.currSlide?.content).toBe(fresh);
    expect(gallery.diagnostics.pendingRequests).toBe(0);
  });

  it("does not restart a newer navigation from a retry abort listener", async () => {
    const rendered: number[] = [];
    const gallery = createGallery({
      slideRenderer: ({ index, signal }) => {
        rendered.push(index);
        if (index !== 0) return new Slide();
        return new Promise<Slide>((_, reject) => {
          signal.addEventListener(
            "abort",
            () => {
              gallery.next();
              reject(signal.reason);
            },
            { once: true },
          );
        });
      },
    });
    gallery.retry();
    await settle();
    expect(gallery.currSlide?.id).toBe(1);
    expect(rendered).toEqual([0, 1]);
    expect(gallery.diagnostics.pendingRequests).toBe(0);
  });

  it("retries a rejected renderer once and ignores the old retry callback", async () => {
    const result = deferred<Slide>();
    const fresh = new Slide();
    const renderer = vi
      .fn(() => result.promise)
      .mockImplementationOnce(() => Promise.reject(new Error("load")));
    const gallery = createGallery({ slideRenderer: renderer });
    let retry: (() => void) | undefined;
    gallery.once("error", (event) => {
      retry = event.retry;
    });
    await settle();
    expect(gallery.diagnostics.pendingRequests).toBe(0);
    expect(retry).toBeDefined();
    retry?.();
    retry?.();
    result.resolve(fresh);
    await settle();
    expect(renderer).toHaveBeenCalledTimes(2);
    expect(gallery.currSlide?.content).toBe(fresh);
    expect(fresh.destroy).not.toHaveBeenCalled();
  });

  it("disposes late results without mounting or writing after destroy", async () => {
    const result = deferred<Slide>();
    const gallery = createGallery({ slideRenderer: () => result.promise });
    gallery.destroy();
    const markup = gallery.element.outerHTML;
    const late = new Slide();
    result.resolve(late);
    await settle();
    expect(late.mount).not.toHaveBeenCalled();
    expect(late.destroy).toHaveBeenCalledOnce();
    expect(gallery.element.outerHTML).toBe(markup);
    expect(gallery.diagnostics.pendingRequests).toBe(0);
  });
});

describe("PageView reentrancy", () => {
  it("stops before preloading when change destroys the gallery", async () => {
    const rendered: number[] = [];
    const gallery = createGallery({
      preload: 1,
      slideRenderer: ({ index }) => {
        rendered.push(index);
        return new Slide();
      },
    });
    gallery.once("change", () => gallery.destroy());
    await settle();
    expect.soft(rendered).toEqual([0]);
    expect.soft(gallery.diagnostics.pendingRequests).toBe(0);
    expect(gallery.currSlide?.id).toBeUndefined();
  });

  it.each(["renderstart", "diagnostics", "beforechange"] as const)(
    "stops navigation when %s destroys the gallery",
    async (event) => {
      const renderer = vi.fn(() => new Slide());
      const gallery = createGallery({ slideRenderer: renderer });
      await settle();
      gallery.once(event, () => gallery.destroy());
      gallery.next();
      await settle();
      expect(renderer).toHaveBeenCalledOnce();
      expect(gallery.diagnostics.pendingRequests).toBe(0);
      if (event === "beforechange") expect(gallery.currIndex).toBe(0);
    },
  );

  it("lets a new navigation inside change supersede the old preload loop", async () => {
    const rendered: number[] = [];
    const gallery = createGallery({
      preload: 1,
      slideRenderer: ({ index }) => {
        rendered.push(index);
        return new Slide();
      },
    });
    gallery.once("change", () => gallery.goTo(2));
    await settle();
    expect(gallery.currSlide?.id).toBe(2);
    expect(rendered).toEqual([0, 2, 1]);
  });

  it("does not start a transition after a motionchange listener destroys the gallery", async () => {
    const transition = vi.fn();
    const gallery = createGallery({ transition });
    gallery.once("motionchange", () => gallery.destroy());
    await settle();
    expect(transition).not.toHaveBeenCalled();
    expect(gallery.isMoving).toBe(false);
  });

  it("keeps a valid mounted slide and reports a rejected custom transition", async () => {
    const error = new Error("transition");
    const gallery = createGallery({ transition: () => Promise.reject(error) });
    const errors = vi.fn();
    gallery.on("error", errors);
    await settle();
    expect(errors).toHaveBeenCalledWith(expect.objectContaining({ error, id: 0 }));
    expect(gallery.currSlide?.element.isConnected).toBe(true);
    expect(gallery.isMoving).toBe(false);
  });

  it("keeps retry visible when the destination fails during a transition", async () => {
    const transition = deferred();
    const failed = new Slide();
    let attempts = 0;
    const gallery = createGallery({
      transition: ({ to }) => (to.content === failed ? transition.promise : undefined),
      slideRenderer: ({ index }) => (index === 1 && ++attempts === 1 ? failed : new Slide()),
    });
    await settle();
    const change = vi.fn();
    gallery.on("change", change);
    gallery.next();
    await settle();
    expect(gallery.isMoving).toBe(true);
    failed.emit("error", { error: new Error("load") });
    transition.reject(new Error("cancelled"));
    await settle();
    expect(gallery.isMoving).toBe(false);
    expect(change).not.toHaveBeenCalled();
    const button = gallery.element.querySelector('[aria-hidden="false"] button');
    expect(button).not.toBeNull();
    if (button instanceof HTMLButtonElement) button.click();
    await settle();
    expect(gallery.currSlide?.id).toBe(1);
    expect(attempts).toBe(2);
    expect(failed.destroy).toHaveBeenCalledOnce();
  });

  it("ignores a custom transition rejection after destroy", async () => {
    const transition = deferred();
    const gallery = createGallery({ transition: () => transition.promise });
    await settle();
    expect(gallery.isMoving).toBe(true);
    gallery.destroy();
    gallery.element.style.setProperty("--pl-track-offset", "7px");
    const markup = gallery.element.outerHTML;
    transition.reject(new Error("late"));
    await settle();
    expect(gallery.element.outerHTML).toBe(markup);
    expect(gallery.isMoving).toBe(false);
  });

  it("does not publish change for content that failed during renderend", async () => {
    const slide = new Slide();
    const gallery = createGallery({ slideRenderer: () => slide });
    const change = vi.fn();
    gallery.once("renderend", () => slide.emit("error", { error: new Error("content") }));
    gallery.on("change", change);
    await settle();
    expect(change).not.toHaveBeenCalled();
    expect(gallery.currSlide).toBeUndefined();
    expect(gallery.element.querySelector("[role=alert]")).not.toBeNull();
    expect(slide.destroy).toHaveBeenCalledOnce();
  });

  it("rolls back a view that destroys the gallery inside mount", async () => {
    const slide = new Slide();
    const gallery = createGallery({ slideRenderer: () => slide });
    slide.mount.mockImplementation((host) => {
      host.append(slide.element);
      gallery.destroy();
    });
    await settle();
    expect(slide.destroy).toHaveBeenCalledOnce();
    expect(gallery.element.childElementCount).toBe(0);
    expect(gallery.diagnostics.mountedSlides).toBe(0);
    expect(slide.listenerCount("error")).toBe(0);
  });
});

describe("PageView content ownership", () => {
  it.each(["fresh", "cached"])("rolls back a failed %s mount and allows retry", async (source) => {
    const failed = new Slide();
    const fresh = new Slide();
    let attempts = 0;
    const gallery = createGallery({
      cache: { maxItems: 1 },
      slideRenderer: ({ index }) => {
        if (index !== 0) return new Slide();
        return ++attempts === 1 ? failed : fresh;
      },
    });
    const error = new Error("mount");
    const errors = vi.fn();
    gallery.on("error", errors);
    if (source === "cached") {
      await settle();
      gallery.next();
      await settle();
      expect(gallery.diagnostics.cachedSlides).toBe(1);
    }
    failed.mount.mockImplementation((host) => {
      host.append(failed.element);
      throw error;
    });
    if (source === "cached") gallery.prev();
    await settle();
    expect.soft(gallery.element.childElementCount).toBe(gallery.diagnostics.mountedSlides);
    expect.soft(failed.destroy).toHaveBeenCalledOnce();
    expect(failed.listenerCount("error")).toBe(0);
    expect(errors).toHaveBeenCalledWith(expect.objectContaining({ id: 0, error }));
    const retry = gallery.element.querySelector("button");
    expect(retry).not.toBeNull();
    retry?.click();
    await settle();
    expect(gallery.currSlide?.content).toBe(fresh);
    gallery.destroy();
    expect(gallery.element.childElementCount).toBe(0);
    expect(failed.destroy).toHaveBeenCalledOnce();
    expect(fresh.destroy).toHaveBeenCalledOnce();
  });

  it("handles a synchronous ZoomView content error before publishing renderend", async () => {
    const destroy = vi.fn();
    const gallery = createGallery({
      slideRenderer: () =>
        new ZoomView({
          content: {
            type: "test",
            mount: () => {
              throw new Error("content");
            },
            destroy,
          },
        }),
    });
    const mounted = vi.fn();
    gallery.on("renderend", mounted);
    await settle();
    expect(mounted).not.toHaveBeenCalled();
    expect(gallery.element.querySelector("[role=alert]")).not.toBeNull();
    expect(destroy).toHaveBeenCalledOnce();
  });

  it("detaches the cached error listener on take, eviction and destroy", async () => {
    const slides = [new Slide(), new Slide(), new Slide()];
    const gallery = createGallery({
      cache: { maxItems: 1 },
      slideRenderer: ({ index }) => required(slides[index]),
    });
    await settle();
    for (const index of [1, 0, 2]) {
      gallery.goTo(index);
      await settle();
    }
    expect(slides.map((slide) => slide.listenerCount("error"))).toEqual([1, 0, 1]);
    gallery.destroy();
    expect(slides.map((slide) => slide.listenerCount("error"))).toEqual([0, 0, 0]);
    for (const slide of slides) expect(slide.destroy).toHaveBeenCalledOnce();
  });

  it.each(["failure", "success"])(
    "handles a cached ZoomView load ending in %s",
    async (outcome) => {
      const load = deferred<HTMLElement>();
      const destroy = vi.fn();
      const first = new ZoomView({ content: { type: "test", mount: () => load.promise, destroy } });
      const ready = vi.fn();
      first.on("ready", ready);
      const image = document.createElement("img");
      let attempts = 0;
      const gallery = createGallery({
        slideRenderer: ({ index }) => {
          if (index !== 0) return new Slide();
          if (++attempts === 1) return first;
          return new ZoomView({ content: { type: "test", mount: () => image, destroy: vi.fn() } });
        },
      });
      const mounted = vi.fn();
      gallery.on("renderend", mounted);
      await settle();
      expect(mounted).toHaveBeenCalledOnce();
      expect(ready).not.toHaveBeenCalled();
      gallery.next();
      await settle();
      expect(gallery.diagnostics.cachedSlides).toBe(1);
      if (outcome === "failure") load.reject(new Error("cached"));
      else load.resolve(image);
      await settle();
      expect(gallery.currSlide?.id).toBe(1);
      gallery.prev();
      await settle();
      expect(attempts).toBe(outcome === "failure" ? 2 : 1);
      expect(gallery.currSlide?.element.dataset.ready).toBe("true");
      expect(image.isConnected).toBe(true);
      gallery.destroy();
      expect(destroy).toHaveBeenCalledOnce();
    },
  );
});
it("commits an accepted index before custom motion and settles change after it", async () => {
  const gate = deferred();
  const events: string[] = [];
  const gallery = createGallery({
    transition: ({ to }) => {
      events.push("effect " + String(to.index));
      return gate.promise;
    },
  });
  await settle();
  gallery.on("navigationstart", () => events.push("start " + String(gallery.currIndex)));
  gallery.index.subscribe((index) => events.push("index " + String(index)));
  gallery.on("change", ({ index }) => events.push("change " + String(index)));
  expect(gallery.next()).toBe(true);
  await settle();
  expect(events).toEqual(["effect 0", "start 0", "index 1", "effect 1"]);
  gate.resolve();
  await settle();
  expect(events).toEqual(["effect 0", "start 0", "index 1", "effect 1", "change 1"]);
});
