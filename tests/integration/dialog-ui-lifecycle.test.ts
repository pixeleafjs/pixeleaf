import { afterEach, expect, it, vi } from "vitest";
import { GalleryDialog } from "@pixeleafjs/dialog";
import { PageView } from "@pixeleafjs/page-view";
import { ClassicUI } from "@pixeleafjs/preset-classic";
import { required } from "../required.js";

function deferred<T = void>() {
  let resolve!: (value: T) => void;
  const promise = new Promise<T>((accept) => {
    resolve = accept;
  });
  return { promise, resolve };
}

const cleanup: Array<() => void> = [];

afterEach(() => {
  for (const dispose of cleanup.splice(0).reverse()) dispose();
  vi.restoreAllMocks();
  document.body.replaceChildren();
  document.body.classList.remove("pl-scroll-locked");
});

function createDialog(dialogElement?: HTMLDialogElement) {
  const view = { element: document.createElement("div"), mount: vi.fn(), destroy: vi.fn() };
  const dialog = new GalleryDialog({
    view,
    transitionDuration: 0,
    ...(dialogElement ? { dialogElement } : {}),
  });
  cleanup.push(() => dialog.destroy());
  return { dialog, view };
}

function arrow(target: Element, options: KeyboardEventInit = {}): KeyboardEvent {
  const key = new KeyboardEvent("keydown", {
    bubbles: true,
    cancelable: true,
    key: "ArrowRight",
    ...options,
  });
  target.dispatchEvent(key);
  return key;
}

it("replaces the closing session and releases both keyboard listeners", async () => {
  const { dialog, view } = createDialog();
  const listener = vi.fn();
  view.element.addEventListener("keydown", listener);
  await dialog.open();
  const closing = dialog.close();
  await dialog.open();
  await closing;
  arrow(dialog.element);
  expect(listener).toHaveBeenCalledOnce();
  await dialog.close();
  arrow(dialog.element);
  expect(listener).toHaveBeenCalledOnce();
});

it("does not close a replacement session after leaving fullscreen", async () => {
  const { dialog } = createDialog();
  await dialog.open();
  const exit = deferred();
  const started = deferred();
  const close = vi.fn();
  dialog.on("close", close);
  Object.defineProperties(document, {
    fullscreenElement: { configurable: true, value: dialog.viewportElement },
    exitFullscreen: {
      configurable: true,
      value: () => {
        started.resolve();
        return exit.promise;
      },
    },
  });
  cleanup.push(() => {
    Reflect.deleteProperty(document, "fullscreenElement");
    Reflect.deleteProperty(document, "exitFullscreen");
  });
  const closing = dialog.close();
  await started.promise;
  await dialog.open();
  exit.resolve();
  await closing;
  expect(close).not.toHaveBeenCalled();
  expect(dialog.element.open).toBe(true);
});

it("rolls back a failed mount and lets the next open retry", async () => {
  const { dialog, view } = createDialog();
  view.mount.mockImplementationOnce(() => {
    throw new Error("broken");
  });
  await expect(dialog.open()).rejects.toThrow("broken");
  expect(dialog.isOpen).toBe(false);
  expect(document.body.classList.contains("pl-scroll-locked")).toBe(false);
  await dialog.open();
  expect(view.mount).toHaveBeenCalledTimes(2);
});

it("honors destruction in beforeopen", async () => {
  const { dialog, view } = createDialog();
  dialog.on("beforeopen", () => dialog.destroy());
  await dialog.open();
  expect(view.mount).not.toHaveBeenCalled();
  expect(dialog.isOpen).toBe(false);
});

it("preserves borrowed dialog DOM, animations and a preexisting scroll lock", async () => {
  const element = document.createElement("dialog");
  element.setAttribute("aria-label", "Original");
  const child = document.createElement("span");
  element.append(child);
  document.body.append(element);
  document.body.classList.add("pl-scroll-locked");
  const cancel = vi.fn();
  Object.defineProperty(element, "getAnimations", { value: () => [{ cancel }] });
  const { dialog } = createDialog(element);
  await dialog.open();
  dialog.destroy();
  expect(cancel).not.toHaveBeenCalled();
  expect(element.isConnected).toBe(true);
  expect([...element.children]).toEqual([child]);
  expect(element.getAttribute("aria-label")).toBe("Original");
  expect(document.body.classList.contains("pl-scroll-locked")).toBe(true);
});

async function createGallery() {
  const viewportElement = document.createElement("div");
  document.body.append(viewportElement);
  const gallery = new PageView({
    viewportElement,
    slideCount: 3,
    preload: 0,
    transition: "instant",
    slideRenderer: () => document.createElement("input"),
  });
  cleanup.push(() => gallery.destroy());
  await new Promise<void>((resolve) => gallery.on("change", () => resolve()));
  return gallery;
}

it("clears slots and prevents late captions on empty", async () => {
  const gallery = await createGallery();
  const caption = deferred<string>();
  const ui = new ClassicUI({
    gallery,
    header: () => document.createTextNode("header"),
    footer: () => document.createTextNode("footer"),
    caption: () => caption.promise,
  });
  cleanup.push(() => ui.destroy());
  gallery.setSlideCount(0);
  caption.resolve("old");
  await caption.promise;
  for (const slot of ["header", "footer", "counter", "caption"]) {
    expect(ui.element.querySelector(".pl-ui__" + slot)?.textContent).toBe("");
  }
  expect(gallery.currSlide).toBeUndefined();
});

it("renders one caption per settled change and preserves the caller root", async () => {
  const gallery = await createGallery();
  const root = document.createElement("div");
  root.textContent = "original";
  document.body.append(root);
  const caption = vi.fn(() => "caption");
  const ui = new ClassicUI({ gallery, root, caption });
  cleanup.push(() => ui.destroy());
  gallery.next();
  await new Promise<void>((resolve) => gallery.on("change", () => resolve()));
  expect(caption).toHaveBeenCalledTimes(2);
  ui.destroy();
  expect(root.isConnected).toBe(true);
  expect(root.textContent).toBe("original");
  expect(root.classList.contains("pl-ui")).toBe(false);
});

it("keeps the active loading indicator during a neighbor error", async () => {
  const gallery = await createGallery();
  const ui = new ClassicUI({ gallery });
  cleanup.push(() => ui.destroy());
  gallery.emit("renderstart", { index: 0, id: 0, priority: "current" });
  gallery.emit("error", { index: 1, id: 1, error: "bad", retry: vi.fn() });
  expect(ui.element.querySelector<HTMLElement>(".pl-ui__loading")?.hidden).toBe(false);
});

it("leaves form controls, modified and consumed navigation keys alone", async () => {
  const gallery = await createGallery();
  expect(arrow(required(gallery.element.querySelector("input"))).defaultPrevented).toBe(false);
  expect(arrow(gallery.element, { ctrlKey: true }).defaultPrevented).toBe(false);
  const child = document.createElement("div");
  gallery.element.append(child);
  child.addEventListener("keydown", (event) => event.preventDefault());
  arrow(child);
  expect(gallery.currIndex).toBe(0);
  expect(arrow(gallery.element).defaultPrevented).toBe(true);
  expect(gallery.currIndex).toBe(1);
});

it("keeps a newer loading state when an earlier change handler navigates again", async () => {
  const target = deferred<HTMLElement>();
  const gallery = new PageView({
    slideCount: 3,
    viewportElement: document.createElement("div"),
    preload: 0,
    transition: "instant",
    slideRenderer: ({ index }) => (index === 2 ? target.promise : document.createElement("div")),
  });
  cleanup.push(() => gallery.destroy());
  await new Promise<void>((resolve) => gallery.once("change", () => resolve()));
  gallery.once("change", () => gallery.goTo(2));
  const ui = new ClassicUI({ gallery });
  cleanup.push(() => ui.destroy());
  gallery.next();
  await new Promise<void>((resolve) => gallery.once("change", () => resolve()));
  const loading = ui.element.querySelector<HTMLElement>(".pl-ui__loading");
  expect.soft(loading?.hidden).toBe(false);
  target.resolve(document.createElement("div"));
  await new Promise<void>((resolve) => gallery.once("change", () => resolve()));
  expect(loading?.hidden).toBe(true);
});

it("clears the previous caption while a failed current slide awaits retry", async () => {
  const gallery = new PageView({
    slideCount: 2,
    viewportElement: document.createElement("div"),
    preload: 0,
    transition: "instant",
    slideRenderer: ({ index }) => {
      if (index) throw new Error("failed destination");
      return document.createElement("div");
    },
  });
  cleanup.push(() => gallery.destroy());
  const ui = new ClassicUI({ gallery, caption: () => "old" });
  cleanup.push(() => ui.destroy());
  await new Promise<void>((resolve) => gallery.once("change", () => resolve()));
  const caption = ui.element.querySelector(".pl-ui__caption");
  expect(caption?.textContent).toBe("old");
  const failed = new Promise<void>((resolve) => gallery.once("error", () => resolve()));
  gallery.next();
  await failed;
  expect(gallery.currSlide).toBeUndefined();
  expect(caption?.textContent).toBe("");
});
it("separates focus wrapping from modified navigation", async () => {
  const { dialog, view } = createDialog();
  await dialog.open();
  const forwarded = vi.fn();
  view.element.addEventListener("keydown", forwarded);
  expect(arrow(dialog.element, { shiftKey: true }).defaultPrevented).toBe(false);
  expect(arrow(dialog.element, { key: "Tab" }).defaultPrevented).toBe(true);
  expect(forwarded).not.toHaveBeenCalled();
});
