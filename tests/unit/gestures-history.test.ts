import { afterEach, describe, expect, it, vi } from "vitest";
import { GestureController, type GestureEvents } from "@pixeleafjs/gestures";
import { HistoryPlugin } from "@pixeleafjs/history";
import { PageView } from "@pixeleafjs/page-view";
import { required } from "../required.js";

afterEach(() => {
  vi.useRealTimers();
  document.body.replaceChildren();
  history.replaceState({}, "", "/");
});

function pointer(type: string, x: number, y: number, id = 1): PointerEvent {
  return new PointerEvent(type, {
    bubbles: true,
    cancelable: true,
    clientX: x,
    clientY: y,
    pointerId: id,
    pointerType: "touch",
  });
}

function gestureSurface() {
  const element = document.createElement("div");
  document.body.append(element);
  element.getBoundingClientRect = () => new DOMRect(0, 0, 400, 300);
  return element;
}
describe("gesture recognition", () => {
  it("recognizes a pan after hysteresis and reports cancellation", async () => {
    const element = gestureSurface();
    const gestures = new GestureController(element);
    const starts = vi.fn();
    const ends = vi.fn();
    gestures.on("panstart", starts);
    gestures.on("panend", ends);
    element.dispatchEvent(pointer("pointerdown", 10, 10));
    element.dispatchEvent(pointer("pointermove", 35, 12));
    await new Promise((resolve) => requestAnimationFrame(resolve));
    element.dispatchEvent(pointer("pointercancel", 40, 12));
    expect(starts).toHaveBeenCalledWith(expect.objectContaining({ axis: "x" }));
    expect(ends).toHaveBeenCalledWith(
      expect.objectContaining({ axis: "x", total: { x: 25, y: 2 }, cancelled: true }),
    );
    gestures.destroy();
  });

  it("recognizes a double tap", () => {
    vi.useFakeTimers();
    const element = document.createElement("div");
    document.body.append(element);
    const gestures = new GestureController(element);
    const doubleTap = vi.fn();
    gestures.on("doubletap", doubleTap);
    element.dispatchEvent(pointer("pointerdown", 20, 20));
    element.dispatchEvent(pointer("pointerup", 20, 20));
    vi.advanceTimersByTime(100);
    element.dispatchEvent(pointer("pointerdown", 21, 21));
    element.dispatchEvent(pointer("pointerup", 21, 21));
    expect(doubleTap).toHaveBeenCalledOnce();
    gestures.destroy();
  });

  it("coalesces independent pointer updates into one accurate pinch snapshot", async () => {
    const element = gestureSurface();
    const gestures = new GestureController(element);
    const pinch = vi.fn();
    gestures.on("pinch", pinch);
    element.dispatchEvent(pointer("pointerdown", 0, 100, 1));
    element.dispatchEvent(pointer("pointerdown", 100, 100, 2));
    element.dispatchEvent(pointer("pointermove", -10, 100, 1));
    element.dispatchEvent(pointer("pointermove", 120, 100, 2));
    await new Promise((resolve) => requestAnimationFrame(resolve));
    expect(pinch).toHaveBeenLastCalledWith(
      expect.objectContaining({
        center: { x: 55, y: 100 },
        distance: 130,
        scale: 1.3,
      }),
    );
    gestures.destroy();
  });

  it("processes the final pointerup coordinate before ending a pan", async () => {
    const element = gestureSurface();
    const gestures = new GestureController(element);
    const end = vi.fn<(event: GestureEvents["panend"]) => void>();
    gestures.on("panend", end);
    element.dispatchEvent(pointer("pointerdown", 10, 10));
    element.dispatchEvent(pointer("pointermove", 40, 10));
    await new Promise((resolve) => requestAnimationFrame(resolve));
    element.dispatchEvent(pointer("pointerup", 80, 10));
    expect(end).toHaveBeenCalledWith(expect.objectContaining({ total: { x: 70, y: 0 } }));
    gestures.destroy();
  });

  it("reports the release direction after a fast reversal", async () => {
    const element = document.createElement("div");
    document.body.append(element);
    element.getBoundingClientRect = () => ({
      x: 0,
      y: 0,
      left: 0,
      top: 0,
      right: 800,
      bottom: 300,
      width: 800,
      height: 300,
      toJSON: () => ({}),
    });
    const gestures = new GestureController(element);
    const end = vi.fn<(event: GestureEvents["panend"]) => void>();
    gestures.on("panend", end);
    element.dispatchEvent(pointer("pointerdown", 600, 100));
    element.dispatchEvent(pointer("pointermove", 200, 100));
    await new Promise((resolve) => requestAnimationFrame(resolve));
    await new Promise((resolve) => setTimeout(resolve, 12));
    element.dispatchEvent(pointer("pointermove", 415, 100));
    await new Promise((resolve) => requestAnimationFrame(resolve));
    element.dispatchEvent(pointer("pointerup", 415, 100));
    expect(end.mock.lastCall?.[0].velocity.x).toBeGreaterThan(0);
    gestures.destroy();
  });

  it("drops stale velocity after the pointer is held stationary", async () => {
    const element = document.createElement("div");
    document.body.append(element);
    element.getBoundingClientRect = () => ({
      x: 0,
      y: 0,
      left: 0,
      top: 0,
      right: 800,
      bottom: 300,
      width: 800,
      height: 300,
      toJSON: () => ({}),
    });
    const gestures = new GestureController(element);
    const end = vi.fn<(event: GestureEvents["panend"]) => void>();
    gestures.on("panend", end);
    element.dispatchEvent(pointer("pointerdown", 600, 100));
    element.dispatchEvent(pointer("pointermove", 400, 100));
    await new Promise((resolve) => requestAnimationFrame(resolve));
    await new Promise((resolve) => setTimeout(resolve, 65));
    element.dispatchEvent(pointer("pointerup", 400, 100));
    expect(end.mock.lastCall?.[0].velocity.x).toBe(0);
    gestures.destroy();
  });
});

describe("history navigation", () => {
  it("does not write during initialization and restores a missing parameter to the initial slide", async () => {
    const ids = ["forest", "mountain", "lake"];
    history.replaceState({}, "", "/?keep=yes#history");
    const viewport = document.createElement("div");
    document.body.append(viewport);
    const gallery = new PageView({
      viewportElement: viewport,
      slideCount: ids.length,
      getSlideId: (index) => required(ids[index]),
      slideRenderer: () => document.createElement("div"),
      plugins: [
        HistoryPlugin.create({
          strategy: "query",
          parameter: "pl-slide",
          replaceOnChange: false,
          getIndexById: (id) => {
            const index = ids.indexOf(id);
            return index < 0 ? undefined : index;
          },
        }),
      ],
    });
    await new Promise((resolve) => setTimeout(resolve, 0));
    expect(location.href).toContain("?keep=yes#history");
    expect(location.href).not.toContain("pl-slide");
    gallery.goTo(1);
    await new Promise((resolve) => setTimeout(resolve, 0));
    expect(location.search).toContain("pl-slide=mountain");
    history.replaceState(history.state, "", "/?keep=yes#history");
    const state: unknown = history.state;
    window.dispatchEvent(new PopStateEvent("popstate", { state }));
    await new Promise((resolve) => setTimeout(resolve, 0));
    expect(gallery.currIndex).toBe(0);
    expect(location.search).toBe("?keep=yes");
    expect(location.hash).toBe("#history");
    gallery.destroy();
  });

  it("ignores a stale asynchronous history resolution", async () => {
    const ids = ["a", "b", "c"];
    const resolvers = new Map<string, (index: number | undefined) => void>();
    const viewport = document.createElement("div");
    document.body.append(viewport);
    const gallery = new PageView({
      viewportElement: viewport,
      slideCount: ids.length,
      getSlideId: (index) => required(ids[index]),
      slideRenderer: () => document.createElement("div"),
      plugins: [
        HistoryPlugin.create({
          strategy: "query",
          parameter: "slide",
          getIndexById: (id) => new Promise((resolve) => resolvers.set(id, resolve)),
        }),
      ],
    });
    history.replaceState({}, "", "/?slide=b");
    window.dispatchEvent(new PopStateEvent("popstate"));
    history.replaceState({}, "", "/?slide=c");
    window.dispatchEvent(new PopStateEvent("popstate"));
    resolvers.get("c")?.(2);
    await new Promise((resolve) => setTimeout(resolve, 0));
    resolvers.get("b")?.(1);
    await new Promise((resolve) => setTimeout(resolve, 0));
    expect(gallery.currIndex).toBe(2);
    gallery.destroy();
  });

  it("opens a stable ID from the URL and replaces it on navigation", async () => {
    const ids = ["a", "b", "c"];
    history.replaceState({}, "", "/#slide=b");
    const viewport = document.createElement("div");
    document.body.append(viewport);
    const gallery = new PageView({
      viewportElement: viewport,
      slideCount: ids.length,
      getSlideId: (index) => required(ids[index]),
      slideRenderer: () => document.createElement("div"),
      plugins: [HistoryPlugin.create({ getIndexById: (id) => ids.indexOf(id) })],
    });
    await new Promise((resolve) => setTimeout(resolve, 0));
    expect(gallery.currIndex).toBe(1);
    const changed = new Promise<void>((resolve) => {
      const off = gallery.on("change", ({ id }) => {
        if (id === "c") {
          off();
          resolve();
        }
      });
    });
    gallery.goTo(2);
    await changed;
    expect(location.hash).toContain("slide=c");
    gallery.destroy();
  });

  it("ignores unknown IDs, detaches listeners, and preserves unrelated URL components", async () => {
    const ids = ["a", "b", "c"];
    history.replaceState({ application: true }, "", "/?keep=yes&slide=unknown#docs");
    const resolver = vi.fn((id: string) => {
      const index = ids.indexOf(id);
      return index < 0 ? undefined : index;
    });
    const viewport = document.createElement("div");
    document.body.append(viewport);
    const gallery = new PageView({
      viewportElement: viewport,
      slideCount: ids.length,
      getSlideId: (index) => required(ids[index]),
      slideRenderer: () => document.createElement("div"),
      plugins: [
        HistoryPlugin.create({
          strategy: "query",
          parameter: "slide",
          replaceOnChange: false,
          getIndexById: resolver,
        }),
      ],
    });
    await new Promise((resolve) => setTimeout(resolve, 0));
    expect(gallery.currIndex).toBe(0);
    expect(location.search).toContain("keep=yes");
    expect(location.search).toContain("slide=unknown");
    expect(location.hash).toBe("#docs");
    gallery.destroy();
    const calls = resolver.mock.calls.length;
    history.replaceState(history.state, "", "/?keep=yes&slide=b#docs");
    window.dispatchEvent(new PopStateEvent("popstate"));
    await new Promise((resolve) => setTimeout(resolve, 0));
    expect(resolver).toHaveBeenCalledTimes(calls);
  });
});
