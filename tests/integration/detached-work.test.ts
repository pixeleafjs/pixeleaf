import { afterEach, expect, it, vi } from "vitest";
import { AnimationCoordinator, ImageContent } from "@pixeleafjs/core";
import { GalleryDialog } from "@pixeleafjs/dialog";
import { PageView } from "@pixeleafjs/page-view";
import { ClassicUI } from "@pixeleafjs/preset-classic";
import { ZoomView } from "@pixeleafjs/zoom-view";
import { required } from "../required.js";

const cleanup: Array<() => void> = [];
afterEach(() => {
  for (const dispose of cleanup.splice(0).reverse()) dispose();
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
});

function settle(): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, 0));
}

function createGallery(first?: ZoomView): PageView {
  const view = new PageView({
    viewportElement: document.createElement("div"),
    slideCount: 4,
    preload: 1,
    transition: "instant",
    slideRenderer: ({ index }) => (index === 0 && first ? first : document.createElement("div")),
  });
  cleanup.push(() => view.destroy());
  return view;
}

function createDialog(): GalleryDialog {
  const dialog = new GalleryDialog({
    view: { element: document.createElement("div"), mount: vi.fn(), destroy: vi.fn() },
    transitionDuration: 0,
  });
  cleanup.push(() => dialog.destroy());
  return dialog;
}

it("reports a throwing change listener and finishes navigation and preload", async () => {
  const report = vi.spyOn(console, "error").mockImplementation(() => undefined);
  const view = createGallery();
  await settle();
  const failure = new Error("change failed");
  view.once("change", () => {
    throw failure;
  });
  view.next();
  await settle();
  expect(report).toHaveBeenCalledExactlyOnceWith(expect.any(String), failure);
  expect(view.currIndex).toBe(1);
  expect(view.currSlide?.index).toBe(1);
  expect(view.isMoving).toBe(false);
  expect(view.diagnostics).toMatchObject({ mountedSlides: 3, pendingRequests: 0 });
  view.next();
  await settle();
  expect(view.currSlide?.index).toBe(2);
});

it("reports a throwing beforeclose listener on Escape and releases the session", async () => {
  const report = vi.spyOn(console, "error").mockImplementation(() => undefined);
  const dialog = createDialog();
  await dialog.open();
  const failure = new Error("beforeclose failed");
  const closed = vi.fn();
  dialog.on("close", closed);
  dialog.once("beforeclose", () => {
    throw failure;
  });
  dialog.element.dispatchEvent(new Event("cancel", { cancelable: true }));
  await settle();
  expect(report).toHaveBeenCalledExactlyOnceWith(expect.any(String), failure);
  expect(closed).toHaveBeenCalledOnce();
  expect(dialog.isOpen).toBe(false);
  expect(dialog.element.open).toBe(false);
  expect(document.body.classList.contains("pl-scroll-locked")).toBe(false);
  await dialog.open();
  expect(dialog.isOpen).toBe(true);
  await dialog.close();
});

it("rejects a directly awaited close with the original error after cleanup", async () => {
  const report = vi.spyOn(console, "error").mockImplementation(() => undefined);
  const dialog = createDialog();
  await dialog.open();
  const failure = new Error("direct close failed");
  dialog.once("beforeclose", () => {
    throw failure;
  });
  await expect(dialog.close()).rejects.toBe(failure);
  expect(report).not.toHaveBeenCalled();
  expect(dialog.element.open).toBe(false);
  await dialog.open();
  await dialog.close();
});

it.each(["backdrop", "button"])("reports close failures from the %s", async (source) => {
  const report = vi.spyOn(console, "error").mockImplementation(() => undefined);
  const dialog = createDialog();
  const ui = new ClassicUI({ gallery: createGallery(), dialog });
  cleanup.push(() => ui.destroy());
  await dialog.open();
  const failure = new Error("close failed");
  dialog.once("close", () => {
    throw failure;
  });
  if (source === "backdrop") dialog.element.click();
  else
    required(ui.toolbar.querySelector<HTMLButtonElement>('[aria-label="Close gallery"]')).click();
  await settle();
  expect(report).toHaveBeenCalledExactlyOnceWith(expect.any(String), failure);
  expect(dialog.isOpen).toBe(false);
});

it("reports fullscreen rejection on toolbar clicks and leaves direct rejection to the caller", async () => {
  const report = vi.spyOn(console, "error").mockImplementation(() => undefined);
  const dialog = createDialog();
  const failure = new Error("denied");
  dialog.viewportElement.requestFullscreen = () => Promise.reject(failure);
  const ui = new ClassicUI({ gallery: createGallery(), dialog });
  cleanup.push(() => ui.destroy());
  const button = required(
    ui.toolbar.querySelector<HTMLButtonElement>('[aria-label="Toggle fullscreen"]'),
  );
  button.disabled = false;
  button.click();
  await settle();
  await expect(dialog.toggleFullscreen()).rejects.toBe(failure);
  expect(report).toHaveBeenCalledExactlyOnceWith(expect.any(String), failure);
});

it.each(["current", "preload"])(
  "keeps a mounted %s slide if renderend throws",
  async (priority) => {
    const report = vi.spyOn(console, "error").mockImplementation(() => undefined);
    const view = createGallery();
    const failure = new Error("renderend failed");
    view.on("renderend", ({ index }) => {
      if (index === (priority === "current" ? 0 : 1)) throw failure;
    });
    await settle();
    expect(report).toHaveBeenCalledExactlyOnceWith(expect.any(String), failure);
    expect(view.currSlide?.index).toBe(0);
    expect(view.diagnostics).toMatchObject({ mountedSlides: 2, pendingRequests: 0 });
  },
);

function zoomView(mount = () => document.createElement("div")): ZoomView {
  return new ZoomView({
    content: { type: "test", intrinsicSize: { width: 800, height: 600 }, mount, destroy: vi.fn() },
  });
}

it.each(["beforechange", "change", "index"] as const)(
  "releases the swipe after a throwing %s listener",
  async (name) => {
    vi.stubGlobal("matchMedia", () => ({ matches: true }));
    const report = vi.spyOn(console, "error").mockImplementation(() => undefined);
    const first = zoomView();
    const view = createGallery(first);
    await settle();
    const failure = new Error("swipe failed");
    const fail = (): never => {
      throw failure;
    };
    const unsubscribe = name === "index" ? view.index.subscribe(fail) : view.once(name, fail);
    first.emit("navigationstart", { axis: "x" });
    first.emit("navigationmove", { axis: "x", offset: -100, velocity: -1 });
    first.emit("navigationend", { axis: "x", offset: -100, velocity: -1, cancelled: false });
    await settle();
    expect(report).toHaveBeenCalledExactlyOnceWith(expect.any(String), failure);
    unsubscribe();
    expect(view.isMoving).toBe(false);
    expect(view.isShifted).toBe(false);
    expect(view.currIndex).toBe(name === "beforechange" ? 0 : 1);
    expect(view.currSlide?.index).toBe(view.currIndex);
    expect(view.diagnostics.mountedSlides).toBe(name === "beforechange" ? 2 : 3);
    view.next();
    await settle();
    expect(view.currSlide?.index).toBe(name === "beforechange" ? 1 : 2);
  },
);

it.each(["ready", "change", "error"] as const)(
  "contains a throwing ZoomView %s listener without changing the load outcome",
  async (name) => {
    const report = vi.spyOn(console, "error").mockImplementation(() => undefined);
    const failure = new Error("zoom listener failed");
    const loadError = new Error("load failed");
    const view = zoomView(() => {
      if (name === "error") throw loadError;
      return document.createElement("div");
    });
    cleanup.push(() => view.destroy());
    view.element.getBoundingClientRect = () => new DOMRect(0, 0, 600, 400);
    const errors = vi.fn();
    view.on("error", errors);
    view.once(name, () => {
      throw failure;
    });
    view.mount(document.createElement("div"));
    await settle();
    expect(report).toHaveBeenCalledExactlyOnceWith(expect.any(String), failure);
    if (name === "error") expect(errors).toHaveBeenCalledWith({ error: loadError });
    else {
      expect(errors).not.toHaveBeenCalled();
      expect(view.element.dataset.ready).toBe("true");
    }
  },
);

it("rejects and releases a failed animation frame", async () => {
  const coordinator = new AnimationCoordinator();
  cleanup.push(() => coordinator.destroy());
  const frame = vi.fn<(callback: FrameRequestCallback) => number>(() => 1);
  vi.stubGlobal("requestAnimationFrame", frame);
  const failure = new Error("update failed");
  const animation = coordinator.spring({
    from: 0,
    to: 1,
    onUpdate: () => {
      throw failure;
    },
  });
  required(frame.mock.calls[0])[0](performance.now());
  await expect(animation).rejects.toBe(failure);
  expect(coordinator.isRunning).toBe(false);
});

it("releases ZoomView motion when its animated change listener throws", async () => {
  const report = vi.spyOn(console, "error").mockImplementation(() => undefined);
  const view = zoomView();
  cleanup.push(() => view.destroy());
  view.mount(document.createElement("div"));
  await settle();
  const frame = vi.fn<(callback: FrameRequestCallback) => number>(() => 1);
  vi.stubGlobal("requestAnimationFrame", frame);
  const failure = new Error("animated change failed");
  view.once("change", () => {
    throw failure;
  });
  view.panTo({ x: 0, y: 0 }, { animate: true });
  required(frame.mock.calls[0])[0](performance.now());
  await settle();
  expect(report).toHaveBeenCalledExactlyOnceWith(expect.any(String), failure);
  expect(view.isAnimating).toBe(false);
  view.reset();
});

it("distinguishes WAAPI cancellation from an unexpected animation failure", async () => {
  const coordinator = new AnimationCoordinator();
  cleanup.push(() => coordinator.destroy());
  const element = document.createElement("div");
  let failure: Error = new DOMException("cancelled", "AbortError");
  Object.defineProperty(element, "animate", {
    value: () => ({ finished: Promise.reject(failure) }),
  });
  await coordinator.animate(element, [], { duration: 10 });
  failure = new Error("animation failed");
  await expect(coordinator.animate(element, [], { duration: 10 })).rejects.toBe(failure);
  expect(coordinator.isRunning).toBe(false);
});

it.each(["close", "destroy"] as const)(
  "reports failed fullscreen cleanup on %s",
  async (operation) => {
    const report = vi.spyOn(console, "error").mockImplementation(() => undefined);
    const dialog = createDialog();
    await dialog.open();
    const failure = new Error("exit failed");
    Object.defineProperties(document, {
      fullscreenElement: { configurable: true, value: dialog.viewportElement },
      exitFullscreen: { configurable: true, value: () => Promise.reject(failure) },
    });
    cleanup.push(() => {
      Reflect.deleteProperty(document, "fullscreenElement");
      Reflect.deleteProperty(document, "exitFullscreen");
    });
    if (operation === "close") await dialog.close();
    else dialog.destroy();
    await settle();
    expect(report).toHaveBeenCalledExactlyOnceWith(expect.any(String), failure);
    expect(dialog.element.open).toBe(false);
  },
);

it("preserves the first close failure when a cleanup listener also fails", async () => {
  const report = vi.spyOn(console, "error").mockImplementation(() => undefined);
  const dialog = createDialog();
  await dialog.open();
  const first = new Error("beforeclose failed");
  const second = new Error("close failed");
  dialog.once("beforeclose", () => {
    throw first;
  });
  dialog.once("close", () => {
    throw second;
  });
  await expect(dialog.close()).rejects.toBe(first);
  expect(report).toHaveBeenCalledExactlyOnceWith(expect.any(String), second);
  expect(dialog.isOpen).toBe(false);
});

it("keeps a replacement session when beforeclose reopens and throws", async () => {
  const dialog = createDialog();
  await dialog.open();
  const failure = new Error("previous session");
  const closed = vi.fn();
  dialog.on("close", closed);
  let reopening: Promise<void> | undefined;
  dialog.once("beforeclose", () => {
    reopening = dialog.open();
    throw failure;
  });
  await expect(dialog.close()).rejects.toBe(failure);
  await reopening;
  expect(closed).not.toHaveBeenCalled();
  expect(dialog.element.open).toBe(true);
  await dialog.close();
  expect(closed).toHaveBeenCalledOnce();
});

it("does not preload after a failing change listener destroys PageView", async () => {
  const report = vi.spyOn(console, "error").mockImplementation(() => undefined);
  const view = createGallery();
  await settle();
  const render = vi.spyOn(view.options, "slideRenderer");
  const failure = new Error("change after destroy");
  view.once("change", () => {
    view.destroy();
    throw failure;
  });
  view.next();
  await settle();
  expect(report).toHaveBeenCalledExactlyOnceWith(expect.any(String), failure);
  expect(render).not.toHaveBeenCalled();
  expect(view.diagnostics).toMatchObject({ mountedSlides: 0, pendingRequests: 0 });
});

it("rejects a failed reduced-motion update without starting a frame", async () => {
  const coordinator = new AnimationCoordinator();
  const failure = new Error("instant update");
  const animation = coordinator.spring({
    from: 0,
    to: 1,
    reducedMotion: true,
    onUpdate: () => {
      throw failure;
    },
  });
  await expect(animation).rejects.toBe(failure);
  expect(coordinator.isRunning).toBe(false);
});

it("reports a failed detached image reveal without rejecting decoded content", async () => {
  const report = vi.spyOn(console, "error").mockImplementation(() => undefined);
  const failure = new Error("fade failed");
  const prototype = HTMLImageElement.prototype;
  const previous = Object.getOwnPropertyDescriptor(prototype, "animate");
  Object.defineProperty(prototype, "animate", {
    configurable: true,
    value: () => ({ finished: Promise.reject(failure) }),
  });
  cleanup.push(() => {
    if (previous) Object.defineProperty(prototype, "animate", previous);
    else Reflect.deleteProperty(prototype, "animate");
  });
  vi.spyOn(prototype, "complete", "get").mockReturnValue(true);
  vi.stubGlobal("matchMedia", () => ({ matches: false }));
  const image = new ImageContent({ src: "a" }, { imageRevealMode: "fade" });
  cleanup.push(() => image.destroy());
  const element = await image.mount({
    signal: new AbortController().signal,
    container: document.createElement("div"),
    viewportSize: { width: 800, height: 600 },
  });
  await settle();
  expect(element).toBe(image.element);
  expect(report).toHaveBeenCalledExactlyOnceWith(expect.any(String), failure);
});

it("rejects a failed close animation after releasing the session", async () => {
  const dialog = createDialog();
  await dialog.open();
  const failure = new Error("close animation failed");
  const cancel = vi.fn();
  Object.defineProperty(dialog.element, "animate", {
    value: () => ({ finished: Promise.reject(failure), cancel }),
  });
  await expect(dialog.close()).rejects.toBe(failure);
  expect(cancel).toHaveBeenCalledOnce();
  expect(dialog.element.open).toBe(false);
  expect(document.body.classList.contains("pl-scroll-locked")).toBe(false);
});

it("finishes a committed index and collection edit after observer failure", async () => {
  const report = vi.spyOn(console, "error").mockImplementation(() => undefined);
  const gallery = createGallery();
  await settle();
  const indexError = new Error("index subscriber");
  const editError = new Error("collection observer");
  gallery.index.subscribe(() => {
    throw indexError;
  });
  gallery.next();
  await settle();
  expect(gallery.currSlide?.index).toBe(1);
  gallery.on("collectionchange", () => {
    throw editError;
  });
  gallery.replaceSlides({ start: 1, deleteCount: 1, ids: ["new"] });
  await settle();
  expect(gallery.currSlide?.id).toBe("new");
  gallery.replaceSlides({ start: 0, ids: ["prefix"] });
  await settle();
  expect(gallery.currIndex).toBe(2);
  expect(gallery.currSlide?.id).toBe("new");
  expect(report).toHaveBeenCalledWith(expect.any(String), indexError);
  expect(report).toHaveBeenCalledWith(expect.any(String), editError);
});

it("releases UI and listeners despite an earlier throwing destroy listener", async () => {
  const view = createGallery();
  await settle();
  const failure = new Error("destroy");
  view.on("destroy", () => {
    throw failure;
  });
  const ui = new ClassicUI({ gallery: view });
  expect(() => view.destroy()).toThrow(failure);
  expect(ui.element.parentElement).toBeNull();
  expect(view.listenerCount("change")).toBe(0);
  expect(view.listenerCount("destroy")).toBe(0);
  view.destroy();
});

it("keeps a child failure while completing both terminal dispatches", () => {
  const failure = new Error("content cleanup");
  const observer = new Error("destroy listener");
  const report = vi.spyOn(console, "error").mockImplementation(() => undefined);
  const zoom = new ZoomView({
    content: {
      type: "test",
      mount: () => document.createElement("div"),
      destroy() {
        throw failure;
      },
    },
  });
  const dialog = new GalleryDialog({ view: zoom });
  const released = vi.fn();
  zoom.on("destroy", () => {
    throw observer;
  });
  zoom.on("destroy", released);
  dialog.on("destroy", released);
  expect(() => dialog.destroy()).toThrow(failure);
  expect(report).toHaveBeenCalledExactlyOnceWith(expect.any(String), observer);
  expect(released).toHaveBeenCalledTimes(2);
  expect(zoom.listenerCount("destroy")).toBe(0);
  expect(dialog.listenerCount("destroy")).toBe(0);
});
