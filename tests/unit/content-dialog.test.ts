import { afterEach, describe, expect, it, vi } from "vitest";
import { HtmlContent, ImageContent, VideoContent } from "@pixeleafjs/core";
import { GalleryDialog } from "@pixeleafjs/dialog";
import { PageView } from "@pixeleafjs/page-view";
import { ClassicUI } from "@pixeleafjs/preset-classic";
import { ZoomView } from "@pixeleafjs/zoom-view";
import { required } from "../required.js";

afterEach(() => {
  document.body.replaceChildren();
  vi.restoreAllMocks();
});

describe("content safety and dialog accessibility", () => {
  it("renders captions and HTML as plain text unless explicitly trusted", () => {
    const safe = new HtmlContent("<img src=x onerror=alert(1)>").mount();
    expect(safe.querySelector("img")).toBeNull();
    expect(safe.textContent).toContain("<img");
    const trusted = new HtmlContent("<strong>ok</strong>", { trustedHtml: true }).mount();
    expect(trusted.querySelector("strong")?.textContent).toBe("ok");
  });

  it("keeps native video controls usable", () => {
    const content = new VideoContent({ src: "movie.mp4" });
    const element = content.mount() as HTMLVideoElement;
    expect(element.controls).toBe(true);
    expect(content.gesturePolicy).toBe("none");
    content.destroy();
  });

  it("shows a preview while loading, preserves responsive sources and waits for decoding", async () => {
    vi.spyOn(HTMLImageElement.prototype, "complete", "get").mockReturnValue(false);
    const container = document.createElement("div");
    const controller = new AbortController();
    const content = new ImageContent({
      src: "large.jpg",
      srcset: "small.jpg 480w, large.jpg 1600w",
      sizes: "(max-width: 600px) 100vw, 1200px",
      placeholderSrc: "preview.jpg",
      alt: "Mountain ridge",
    });
    const mounted = content.mount({
      container,
      signal: controller.signal,
      viewportSize: { width: 800, height: 600 },
    });
    const preview = container.querySelector<HTMLImageElement>(".pl-content--image-preview");
    const image = required(content.element);
    const decode = vi.fn().mockResolvedValue(undefined);
    image.decode = decode;

    expect(preview?.getAttribute("src")).toBe("preview.jpg");
    // The preview is decorative. Only the full image exposes the alternative text.
    expect(preview?.getAttribute("alt")).toBe("");
    expect(image.alt).toBe("Mountain ridge");
    expect(image.srcset).toBe("small.jpg 480w, large.jpg 1600w");
    expect(image.sizes).toBe("(max-width: 600px) 100vw, 1200px");
    Object.defineProperties(image, {
      naturalWidth: { configurable: true, value: 1600 },
      naturalHeight: { configurable: true, value: 900 },
    });
    image.dispatchEvent(new Event("load"));

    await expect(mounted).resolves.toBe(image);
    expect(decode).toHaveBeenCalledOnce();
    expect(content.intrinsicSize).toEqual({ width: 1600, height: 900 });
    expect(preview?.isConnected).toBe(false);
    content.destroy();
  });

  it("propagates an image load failure and retries it with fresh content", async () => {
    vi.spyOn(HTMLImageElement.prototype, "complete", "get").mockReturnValue(false);
    const viewport = document.createElement("div");
    document.body.append(viewport);
    let attempts = 0;
    const contents: ImageContent[] = [];
    const gallery = new PageView({
      viewportElement: viewport,
      slideCount: 1,
      preload: 0,
      transition: "instant",
      slideRenderer: () => {
        attempts += 1;
        const content = new ImageContent({
          src: `attempt-${attempts}.jpg`,
          placeholderSrc: "preview.jpg",
        });
        contents.push(content);
        return new ZoomView({ content });
      },
    });
    await Promise.resolve();
    const first = required(contents[0]?.element);
    first.dispatchEvent(new Event("error"));
    await new Promise((resolve) => setTimeout(resolve, 0));

    const retry = viewport.querySelector<HTMLButtonElement>(".pl-page-view__status button");
    expect(retry).not.toBeNull();
    retry?.click();
    await Promise.resolve();
    const second = required(contents[1]?.element);
    second.decode = vi.fn().mockResolvedValue(undefined);
    Object.defineProperties(second, {
      naturalWidth: { configurable: true, value: 1200 },
      naturalHeight: { configurable: true, value: 800 },
    });
    second.dispatchEvent(new Event("load"));
    await new Promise((resolve) => setTimeout(resolve, 0));

    expect(attempts).toBe(2);
    expect(gallery.currSlide?.index).toBe(0);
    expect(viewport.querySelector(".pl-page-view__status")).toBeNull();
    gallery.destroy();
  });

  it("hides loading after an aborted render returns to a mounted slide", async () => {
    const viewport = document.createElement("div");
    document.body.append(viewport);
    const gallery = new PageView({
      viewportElement: viewport,
      slideCount: 2,
      preload: 0,
      transition: "instant",
      slideRenderer: ({ index, signal }) => {
        if (index === 0) return document.createElement("div");
        return new Promise<HTMLElement>((_resolve, reject) => {
          signal.addEventListener("abort", () => reject(signal.reason), { once: true });
        });
      },
    });
    const ui = new ClassicUI({ gallery });
    await Promise.resolve();
    await new Promise((resolve) => setTimeout(resolve, 0));
    const loading = required(ui.element.querySelector<HTMLElement>(".pl-ui__loading"));

    gallery.goTo(1);
    await Promise.resolve();
    expect(loading.hidden).toBe(false);
    gallery.goTo(0);
    await new Promise((resolve) => setTimeout(resolve, 0));

    expect(gallery.currIndex).toBe(0);
    expect(gallery.diagnostics.pendingRequests).toBe(0);
    expect(loading.hidden).toBe(true);
    ui.destroy();
    gallery.destroy();
  });

  it("opens, closes and restores focus", async () => {
    const trigger = document.createElement("button");
    document.body.append(trigger);
    trigger.focus();
    const element = document.createElement("div");
    const view = {
      element,
      mount: (container: HTMLElement) => container.append(element),
      destroy: vi.fn(),
    };
    const dialog = new GalleryDialog({ view, transitionDuration: 0 });
    await dialog.open({ triggerElement: trigger });
    expect(dialog.isOpen).toBe(true);
    await dialog.close();
    expect(dialog.isOpen).toBe(false);
    expect(document.activeElement).toBe(trigger);
    dialog.destroy();
    expect(view.destroy).toHaveBeenCalledOnce();
  });

  it("restores focus to the next live control when the trigger is removed", async () => {
    const previous = document.createElement("button");
    const trigger = document.createElement("button");
    const next = document.createElement("button");
    document.body.append(previous, trigger, next);
    trigger.focus();
    const element = document.createElement("div");
    const dialog = new GalleryDialog({
      view: { element, mount: (container) => container.append(element), destroy: vi.fn() },
      transitionDuration: 0,
    });

    await dialog.open({ triggerElement: trigger });
    trigger.remove();
    await dialog.close();

    expect(document.activeElement).toBe(next);
    dialog.destroy();
  });

  it("forwards navigation keys from the initially focused dialog to its view", async () => {
    const element = document.createElement("div");
    const keydown = vi.fn((event: Event) => event.preventDefault());
    element.addEventListener("keydown", keydown);
    const dialog = new GalleryDialog({
      view: { element, mount: (container) => container.append(element), destroy: vi.fn() },
      transitionDuration: 0,
    });
    await dialog.open();

    const key = new KeyboardEvent("keydown", {
      key: "ArrowRight",
      bubbles: true,
      cancelable: true,
    });
    dialog.element.dispatchEvent(key);

    expect(keydown).toHaveBeenCalledOnce();
    expect(key.defaultPrevented).toBe(true);
    dialog.destroy();
  });

  it("uses zero-duration dialog animations when reduced motion is requested", async () => {
    vi.spyOn(window, "matchMedia").mockReturnValue({ matches: true } as MediaQueryList);
    const animate = vi.spyOn(Element.prototype, "animate");
    const element = document.createElement("div");
    const dialog = new GalleryDialog({
      view: { element, mount: (container) => container.append(element), destroy: vi.fn() },
    });

    await dialog.open();
    await dialog.close();

    expect(animate).toHaveBeenCalledTimes(2);
    for (const [, options] of animate.mock.calls) {
      expect(options).toMatchObject({ duration: 0 });
    }
    dialog.destroy();
  });

  it("keeps scroll locked until the last independent dialog closes", async () => {
    const makeDialog = (): GalleryDialog => {
      const element = document.createElement("div");
      return new GalleryDialog({
        view: { element, mount: (container) => container.append(element), destroy: vi.fn() },
        transitionDuration: 0,
      });
    };
    const first = makeDialog();
    const second = makeDialog();
    await first.open();
    await second.open();
    expect(document.body.classList.contains("pl-scroll-locked")).toBe(true);
    await first.close();
    expect(document.body.classList.contains("pl-scroll-locked")).toBe(true);
    await second.close();
    expect(document.body.classList.contains("pl-scroll-locked")).toBe(false);
    first.destroy();
    second.destroy();
  });

  it("destroys an open dialog synchronously without a late lifecycle callback", async () => {
    const element = document.createElement("div");
    const destroy = vi.fn();
    const dialog = new GalleryDialog({
      view: { element, mount: (container) => container.append(element), destroy },
      transitionDuration: 0,
    });
    const close = vi.fn();
    dialog.on("close", close);
    await dialog.open();
    dialog.destroy();
    expect(dialog.element.isConnected).toBe(false);
    expect(document.body.classList.contains("pl-scroll-locked")).toBe(false);
    expect(destroy).toHaveBeenCalledOnce();
    expect(close).not.toHaveBeenCalled();
  });
});
it("aborts pending image load and restores the placeholder owner", async () => {
  const controller = new AbortController();
  const container = document.createElement("div");
  container.dataset.pixeleafImageLoading = "borrowed";
  const image = new ImageContent({ src: "photo.jpg", placeholderSrc: "preview.jpg" });
  const pending = image.mount({
    container,
    signal: controller.signal,
    viewportSize: { width: 10, height: 20 },
  });
  controller.abort();
  await expect(pending).rejects.toMatchObject({ name: "AbortError" });
  expect(container.dataset.pixeleafImageLoading).toBe("borrowed");
  expect(container.childElementCount).toBe(0);
  image.destroy();
});
