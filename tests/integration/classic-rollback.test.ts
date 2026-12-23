import { afterEach, expect, it, vi } from "vitest";
import { ClassicUI } from "@pixeleafjs/preset-classic";
import { PageView } from "@pixeleafjs/page-view";
afterEach(() => {
  vi.restoreAllMocks();
  document.body.replaceChildren();
});
it.each(["subscribe", "observe", "binding"])(
  "rolls back borrowed Classic UI on %s failure",
  (phase) => {
    const gallery = new PageView({
      viewportElement: document.createElement("div"),
      slideCount: 0,
      slideRenderer: () => document.createElement("div"),
    });
    const root = document.createElement("aside");
    root.innerHTML = "<em>Original</em>";
    root.setAttribute("data-owner", "caller");
    if (phase === "binding") root.className = "existing pl-ui";
    document.body.append(root);
    const original = root.outerHTML;
    const node = root.firstChild;
    const failure = Error(phase);
    const adds = vi.spyOn(document, "addEventListener");
    const off = vi.fn();
    const disconnect = vi.spyOn(ResizeObserver.prototype, "disconnect");
    if (phase === "observe")
      vi.spyOn(ResizeObserver.prototype, "observe").mockImplementationOnce(() => {
        throw failure;
      });
    if (phase === "binding")
      vi.spyOn(gallery, "on").mockImplementationOnce(() => {
        throw failure;
      });
    expect(
      () =>
        new ClassicUI({
          gallery,
          root,
          autoplay: {
            isPlaying: false,
            toggle: vi.fn(),
            subscribe() {
              if (phase === "subscribe") throw failure;
              return off;
            },
          },
        }),
    ).toThrow(failure);
    expect(root.outerHTML).toBe(original);
    expect(root.firstChild).toBe(node);
    for (const [, , opts] of adds.mock.calls)
      if (typeof opts === "object" && opts.signal) expect(opts.signal.aborted).toBe(true);
    if (phase === "observe") expect(disconnect).toHaveBeenCalled();
    if (phase !== "subscribe") expect(off).toHaveBeenCalledOnce();
    const ui = new ClassicUI({ gallery, root });
    ui.destroy();
    expect(root.outerHTML).toBe(original);
    gallery.destroy();
  },
);
it("keeps the same playback button and subscription across compact layout changes", () => {
  const gallery = new PageView({
    viewportElement: document.createElement("div"),
    slideCount: 0,
    slideRenderer: () => document.createElement("div"),
  });
  const off = vi.fn();
  const toggle = vi.fn();
  const ui = new ClassicUI({
    gallery,
    autoplay: { isPlaying: false, toggle, subscribe: () => off },
  });
  let width = 439;
  Object.defineProperty(ui.toolbar, "clientWidth", { get: () => width });
  const play = ui.toolbar.querySelector<HTMLButtonElement>(".pl-ui__play");
  if (!play) throw Error("Missing play");
  gallery.emit("collectionchange", { count: 0 });
  expect(ui.toolbar.contains(play)).toBe(false);
  width = 440;
  gallery.emit("collectionchange", { count: 0 });
  expect(ui.toolbar.contains(play)).toBe(true);
  play.click();
  expect(toggle).toHaveBeenCalledOnce();
  gallery.destroy();
  expect(off).toHaveBeenCalledOnce();
});
it("preserves classes added by the caller while the toolbar is mounted", () => {
  const gallery = new PageView({
    viewportElement: document.createElement("div"),
    slideCount: 0,
    slideRenderer: () => document.createElement("div"),
  });
  const root = document.createElement("aside");
  root.className = "before";
  const ui = new ClassicUI({ gallery, root });
  root.classList.add("after");
  ui.destroy();
  gallery.destroy();
  expect(root.className).toBe("before after");
});
