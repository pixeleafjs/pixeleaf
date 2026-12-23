import { afterEach, expect, it, vi } from "vitest";
import Pixeleaf, { PixeleafLightbox } from "@pixeleafjs/preset-classic";
import { ZoomView } from "@pixeleafjs/zoom-view";

const instances: Array<Pixeleaf | PixeleafLightbox> = [];
const items = [{ html: "one" }, { html: "two" }, { html: "three" }];
const settle = (): Promise<void> => new Promise((resolve) => setTimeout(resolve, 0));

function track<T extends Pixeleaf | PixeleafLightbox>(instance: T): T {
  instances.push(instance);
  return instance;
}

afterEach(() => {
  for (const instance of instances.splice(0)) instance.destroy();
  vi.restoreAllMocks();
  document.body.replaceChildren();
  document.body.classList.remove("pl-scroll-locked");
});

function links() {
  const root = document.createElement("section");
  root.innerHTML =
    '<div><a href="https://example.test/one.jpg"><img alt="One"></a></div><div><a href="https://example.test/two.jpg">Two</a></div>';
  document.body.append(root);
  return [...root.querySelectorAll("a")];
}

it("uses native PageView cancellation before a change", async () => {
  const view = track(new Pixeleaf({ items }));
  await view.open();
  const seen = vi.fn();
  view.pageView.on("beforechange", (event) => event.preventDefault());
  view.pageView.on("beforechange", seen);
  expect(view.pageView.goTo(1)).toBe(false);
  expect(seen).toHaveBeenCalledWith(expect.objectContaining({ defaultPrevented: true }));
  expect(view.pageView.currIndex).toBe(0);
});

it("stops a late init after destroy and reports destruction exactly once", async () => {
  const view = track(new Pixeleaf({ items }));
  const destroy = vi.fn();
  view.dialog.on("destroy", destroy);
  const opening = view.open();
  view.destroy();
  await opening;
  expect(view.dialog.isOpen).toBe(false);
  expect(view.dialog.element.querySelector(".pl-ui")).toBeNull();
  expect(destroy).toHaveBeenCalledOnce();
});

it("keeps one UI and orders close before destroy", async () => {
  const view = track(new Pixeleaf({ items }));
  const events: string[] = [];
  view.dialog.on("beforeclose", () => events.push("close"));
  view.dialog.on("destroy", () => events.push("destroy"));
  await Promise.all([view.open(), view.open()]);
  expect(view.dialog.element.querySelectorAll(".pl-ui")).toHaveLength(1);
  await view.dialog.close();
  view.destroy();
  expect(events).toEqual(["close", "destroy"]);
  expect(view.dialog.isOpen).toBe(false);
});

it("tracks live zoom, pan animation and main track displacement", async () => {
  const view = track(new Pixeleaf({ items }));
  view.root.getBoundingClientRect = () => new DOMRect(0, 0, 800, 600);
  await view.open();
  await settle();
  const content = view.pageView.currSlide?.content;
  if (!(content instanceof ZoomView)) throw new Error("Missing zoom view");
  content.zoomTo(2);
  expect.soft(content.zoom).toBe(2);
  content.panTo({ x: 10, y: 20 }, { animate: true });
  expect.soft(content.isAnimating).toBe(true);
  content.panTo({ x: 0, y: 0 });
  expect(content.isAnimating).toBe(false);
  content.emit("navigationstart", { axis: "x" });
  content.emit("navigationmove", { axis: "x", offset: -40, velocity: -1 });
  expect(view.pageView.isShifted).toBe(true);
});

it("replaces an opening instance and clears the active reference on direct destroy", async () => {
  const box = track(new PixeleafLightbox(links()));
  const first = box.open(0);
  const previous = box.session;
  const destroyed = vi.fn();
  previous?.dialog.on("destroy", destroyed);
  await Promise.all([first, box.open(1)]);
  expect(destroyed).toHaveBeenCalledOnce();
  expect(document.querySelectorAll("dialog")).toHaveLength(1);
  expect(box.session?.pageView.currIndex).toBe(1);
  box.session?.destroy();
  expect(box.session).toBeUndefined();
});

it("enhances nested links once and detaches on dispose", async () => {
  const { enhanceGalleries } = await import("@pixeleafjs/preset-classic");
  const anchors = links();
  const gallery = document.querySelector("section");
  if (!gallery) throw Error("Missing root");
  gallery.dataset.pixeleafGallery = "lightbox";
  const open = vi.spyOn(PixeleafLightbox.prototype, "open").mockResolvedValue(undefined);
  const dispose = enhanceGalleries();
  enhanceGalleries()();
  anchors[1]?.click();
  expect(open).toHaveBeenCalledExactlyOnceWith(1, anchors[1]);
  dispose();
  anchors[1]?.addEventListener("click", (event) => event.preventDefault());
  anchors[1]?.click();
  expect(open).toHaveBeenCalledOnce();
});

it("prevents recursive init from publishing an early or duplicate opening event", async () => {
  const view = track(new Pixeleaf({ items }));
  const opened = vi.fn();
  view.dialog.on("open", opened);
  let nested: Promise<void> | undefined;
  view.dialog.once("beforeopen", () => {
    nested = view.open();
  });
  await view.open();
  await nested;
  expect(opened).toHaveBeenCalledOnce();
  expect(view.dialog.element.querySelectorAll(".pl-ui")).toHaveLength(1);
});

it("rolls back failed dialog setup and supports a later fresh session", async () => {
  const box = track(new PixeleafLightbox(links()));
  vi.spyOn(HTMLDialogElement.prototype, "showModal").mockImplementationOnce(() => {
    throw Error("setup");
  });
  await expect(box.open(0)).rejects.toThrow("setup");
  expect(box.session).toBeUndefined();
  expect(document.querySelector("dialog")).toBeNull();
  expect(document.body.classList.contains("pl-scroll-locked")).toBe(false);
  await box.open(0);
  expect(box.session?.dialog.isOpen).toBe(true);
});

it("contains a throwing Classic error observer on detached open", async () => {
  const anchors = links();
  const failure = new Error("opening");
  const observer = new Error("error observer");
  const report = vi.spyOn(console, "error").mockImplementation(() => undefined);
  const box = track(
    new PixeleafLightbox(anchors, {
      onError() {
        throw observer;
      },
    }),
  );
  vi.spyOn(box, "open").mockRejectedValue(failure);
  anchors[0]?.click();
  await settle();
  expect(report).toHaveBeenCalledWith(expect.any(String), failure, observer);
  expect(box.session).toBeUndefined();
});

it("clears Classic listeners even when the owned view fails during destroy", async () => {
  const classic = track(new Pixeleaf({ items }));
  await classic.open();
  classic.pageView.on("change", vi.fn());
  const failure = new Error("view cleanup");
  classic.pageView.on("destroy", () => {
    throw failure;
  });
  expect(() => classic.destroy()).toThrow(failure);
  expect(classic.pageView.listenerCount("change")).toBe(0);
  expect(classic.dialog.listenerCount("close")).toBe(0);
  expect(classic.dialog.element.isConnected).toBe(false);
});

it("uses href and Pixeleaf metadata even in conflict with old attributes", async () => {
  const anchors = links();
  const link = anchors[0];
  if (!link) throw Error("Missing anchor");
  Object.assign(link.dataset, {
    pswpWidth: "42",
    pswpHeight: "21",
    pswpCaption: "wrong",
    pswpSrc: "wrong",
    pswpSrcset: "wrong",
    pixeleafWidth: "1600",
    pixeleafHeight: "800",
    pixeleafCaption: "Sunrise",
    pixeleafSrcset: "small.jpg 480w, one.jpg 1600w",
    pixeleafSizes: "100vw",
  });
  const box = track(new PixeleafLightbox(anchors));
  await box.open(0);
  expect(box.session?.options.items[0]).toMatchObject({
    src: link.href,
    width: 1600,
    height: 800,
    caption: "Sunrise",
    alt: "One",
    srcset: "small.jpg 480w, one.jpg 1600w",
    sizes: "100vw",
  });
  for (const key of link.getAttributeNames())
    if (key.startsWith("data-pixeleaf-")) link.removeAttribute(key);
  await box.open(0);
  const item = box.session?.options.items[0];
  expect(item).toMatchObject({ src: link.href, caption: "One", alt: "One" });
  expect(item?.width).toBeUndefined();
  expect(item?.height).toBeUndefined();
  expect(item?.srcset).toBeUndefined();
});

it("leaves old gallery markers and modified links to the browser", async () => {
  const { enhanceGalleries } = await import("@pixeleafjs/preset-classic");
  const [link] = links();
  const gallery = document.querySelector("section");
  if (!gallery || !link) throw Error("Missing fixture");
  gallery.dataset.pswpGallery = "lightbox";
  gallery.dataset.psnGallery = "lightbox";
  link.dataset.pswpWidth = "200";
  const open = vi.spyOn(PixeleafLightbox.prototype, "open");
  const first = enhanceGalleries();
  const click = (ctrlKey: boolean) => {
    let prevented = false;
    gallery.addEventListener(
      "click",
      (event) => {
        prevented = event.defaultPrevented;
        event.preventDefault();
      },
      { once: true },
    );
    link.dispatchEvent(new MouseEvent("click", { bubbles: true, cancelable: true, ctrlKey }));
    expect(prevented).toBe(false);
  };
  click(false);
  first();
  gallery.dataset.pixeleafGallery = "lightbox";
  const dispose = enhanceGalleries();
  click(true);
  expect(open).not.toHaveBeenCalled();
  expect(link.getAttribute("href")).toBe("https://example.test/one.jpg");
  dispose();
});

it("enhances each HTML gallery once and restores the original links", async () => {
  const { enhanceGalleries } = await import("@pixeleafjs/preset-classic");
  vi.stubGlobal("IntersectionObserver", undefined);
  const root = document.createElement("section");
  document.body.append(root);
  root.innerHTML =
    '<div data-pixeleaf-gallery="inline"><a href="https://example.test/one.jpg">One</a></div>';
  const before = root.innerHTML;
  try {
    const dispose = enhanceGalleries(root);
    const duplicate = enhanceGalleries(root);
    duplicate();
    expect(root.querySelectorAll(".pl-html__viewport")).toHaveLength(1);
    dispose();
    dispose();
    expect(root.innerHTML).toBe(before);
  } finally {
    root.remove();
    vi.unstubAllGlobals();
  }
});

it("retries corrected inline markup without disposing the invalid attempt", async () => {
  const { enhanceGalleries } = await import("@pixeleafjs/preset-classic");
  vi.stubGlobal("IntersectionObserver", undefined);
  const host = document.createElement("section");
  host.innerHTML =
    '<div data-pixeleaf-gallery="inline" data-pixeleaf-index="5"><a href="https://example.test/one.jpg">One</a></div>';
  document.body.append(host);
  const first = enhanceGalleries(host);
  host.firstElementChild?.setAttribute("data-pixeleaf-index", "0");
  const retry = enhanceGalleries(host);
  try {
    expect(host.querySelectorAll(".pl-html__viewport")).toHaveLength(1);
    first();
    expect(host.querySelectorAll(".pl-html__viewport")).toHaveLength(1);
  } finally {
    retry();
    first();
    host.remove();
    vi.unstubAllGlobals();
  }
});

it("rolls back only a failed lazy root and ignores stale observer deliveries", async () => {
  const { enhanceGalleries } = await import("@pixeleafjs/preset-classic");
  const callbacks: Array<() => void> = [];
  vi.stubGlobal(
    "IntersectionObserver",
    class {
      constructor(callback: (entries: { isIntersecting: boolean }[]) => void) {
        callbacks.push(() => callback([{ isIntersecting: true }]));
      }
      observe(): void {}
      disconnect(): void {}
    },
  );
  const host = document.createElement("section");
  host.innerHTML =
    '<div data-pixeleaf-gallery="inline"><a href="https://example.test/one.jpg">One</a></div>'.repeat(
      2,
    );
  document.body.append(host);
  const first = enhanceGalleries(host);
  let retry: (() => void) | undefined;
  try {
    const root = host.lastElementChild;
    if (!root) throw Error("Missing root");
    callbacks[0]?.();
    vi.spyOn(root.querySelector("a") ?? root, "addEventListener").mockImplementationOnce(() => {
      throw Error("mount");
    });
    expect(callbacks[1]).toThrow("mount");
    expect(root.querySelector(".pl-html__viewport")).toBeNull();
    retry = enhanceGalleries(host);
    expect(callbacks).toHaveLength(3);
    callbacks[2]?.();
    callbacks[2]?.();
    callbacks[1]?.();
    expect(host.querySelectorAll(".pl-html__viewport")).toHaveLength(2);
    first();
    expect(root.querySelectorAll(".pl-html__viewport")).toHaveLength(1);
    retry();
    callbacks[2]?.();
    expect(host.querySelector(".pl-html__viewport")).toBeNull();
  } finally {
    first();
    retry?.();
    host.remove();
    vi.unstubAllGlobals();
  }
});

it("uses the validated index when the observer delivers later", async () => {
  const { enhanceGalleries } = await import("@pixeleafjs/preset-classic");
  let deliver = (): void => {
    throw Error("Missing observer");
  };
  vi.stubGlobal(
    "IntersectionObserver",
    class {
      constructor(callback: (entries: { isIntersecting: boolean }[]) => void) {
        deliver = () => callback([{ isIntersecting: true }]);
      }
      observe(): void {}
      disconnect(): void {}
    },
  );
  const host = document.createElement("section");
  host.innerHTML =
    '<div data-pixeleaf-gallery="inline"><a href="https://example.test/one.jpg">One</a></div>';
  document.body.append(host);
  const dispose = enhanceGalleries(host);
  try {
    host.firstElementChild?.setAttribute("data-pixeleaf-index", "invalid");
    deliver();
    expect(host.querySelectorAll(".pl-html__viewport")).toHaveLength(1);
  } finally {
    dispose();
    host.remove();
    vi.unstubAllGlobals();
  }
});

it("shows a single toolbar Information control only for meaningful additional data", async () => {
  const caption = "A very long caption ".repeat(120);
  const view = track(
    new Pixeleaf({
      controls: { icons: { information: "M12 5v14" } },
      items: [
        { html: "a", caption, details: { metadata: { Note: "  " }, description: " " } },
        { html: "b", caption, details: { description: "A detail about the scene." } },
        { html: "c", caption, details: { metadata: { Place: "Lake" } } },
      ],
    }),
  );
  await view.open();
  const root = view.dialog.element;
  const info = root.querySelector<HTMLButtonElement>(".pl-ui__top .pl-ui__info");
  expect(info?.querySelector("path")?.getAttribute("d")).toBe("M12 5v14");
  expect(info?.hidden).toBe(true);
  expect(root.querySelectorAll(".pl-ui__info")).toHaveLength(1);
  expect(root.querySelector(".pl-ui__caption")?.textContent).toBe(caption);
  for (const index of [1, 2, 0]) {
    view.pageView.goTo(index, { transition: "instant" });
    await settle();
    expect(info?.hidden).toBe(index === 0);
  }
  view.destroy();
  const hidden = track(
    new Pixeleaf({
      items: [{ html: "a", details: { description: "Full description" } }],
      controls: { information: false },
    }),
  );
  await hidden.open();
  expect(hidden.dialog.element.querySelector<HTMLButtonElement>(".pl-ui__info")?.hidden).toBe(true);
});

it("delivers remaining Classic dialog listeners when a consumer throws during teardown", async () => {
  const instance = track(new Pixeleaf({ items }));
  await instance.open();
  const done = vi.fn();
  instance.dialog.on("destroy", () => {
    instance.destroy();
    throw new Error("consumer");
  });
  instance.dialog.on("destroy", done);
  expect(() => instance.destroy()).toThrow("consumer");
  instance.destroy();
  expect(done).toHaveBeenCalledOnce();
  expect(document.querySelector("dialog")).toBeNull();
});
it("prefers video over html and html over an explicit image hint", async () => {
  const video = track(
    new Pixeleaf({
      items: [{ type: "image", src: "still.jpg", html: "alternative", video: "movie.mp4" }],
    }),
  );
  await video.open();
  await vi.waitFor(() => expect(video.root.querySelector("video")?.src).toContain("movie.mp4"));
  video.destroy();
  const html = track(
    new Pixeleaf({ items: [{ type: "image", src: "still.jpg", html: "alternative" }] }),
  );
  await html.open();
  await vi.waitFor(() => expect(html.root.textContent).toContain("alternative"));
  expect(html.root.querySelector("img")).toBeNull();
});
