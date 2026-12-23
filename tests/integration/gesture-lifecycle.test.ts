import { afterEach, expect, it, vi } from "vitest";
import { HtmlContent } from "@pixeleafjs/core";
import { GestureController } from "@pixeleafjs/gestures";
import { ZoomView } from "@pixeleafjs/zoom-view";
import { Pixeleaf } from "@pixeleafjs/preset-classic";

function pointer(element: HTMLElement, type: string, x: number, y = 40, id = 1): void {
  element.dispatchEvent(
    new PointerEvent(type, {
      bubbles: true,
      cancelable: true,
      clientX: x,
      clientY: y,
      pointerId: id,
      pointerType: "touch",
    }),
  );
}

function tap(element: HTMLElement, x: number): void {
  pointer(element, "pointerdown", x);
  pointer(element, "pointerup", x);
}

async function setupZoom(): Promise<ZoomView> {
  const view = new ZoomView({
    content: {
      type: "test",
      intrinsicSize: { width: 1600, height: 1200 },
      mount: () => document.createElement("div"),
      destroy: vi.fn(),
    },
  });
  view.element.getBoundingClientRect = () => new DOMRect(0, 0, 800, 600);
  view.mount(document.body);
  await Promise.resolve();
  return view;
}

afterEach(() => {
  vi.useRealTimers();
  vi.unstubAllGlobals();
  document.body.replaceChildren();
});

it("cancels every pending tap on destroy and restores touch action", () => {
  vi.useFakeTimers();
  const element = document.createElement("div");
  element.style.touchAction = "pan-x";
  const gestures = new GestureController(element);
  tap(element, 10);
  tap(element, 150);
  gestures.destroy();
  expect.soft(vi.getTimerCount()).toBe(0);
  expect(element.style.touchAction).toBe("pan-x");
});

it("preserves two distinct taps and clears a later double tap independently", () => {
  vi.useFakeTimers();
  const element = document.createElement("div");
  const gestures = new GestureController(element);
  const hits: number[] = [];
  gestures.on("tap", ({ point }) => hits.push(point.x));
  gestures.on("doubletap", () => hits.push(-1));
  tap(element, 0);
  tap(element, 80);
  vi.advanceTimersByTime(310);
  tap(element, 80);
  tap(element, 80);
  vi.advanceTimersByTime(310);
  expect(hits).toEqual([0, 80, -1]);
  gestures.destroy();
});

it("leaves a nested scrollable in charge without starting a pan or tap", () => {
  vi.useFakeTimers();
  const element = document.createElement("div");
  element.style.overflowY = "auto";
  Object.defineProperties(element, { clientHeight: { value: 100 }, scrollHeight: { value: 300 } });
  document.body.append(element);
  const gestures = new GestureController(element);
  const handle = vi.fn();
  gestures.on("panstart", handle);
  gestures.on("tap", handle);
  pointer(element, "pointerdown", 10, 100);
  pointer(element, "pointerup", 10, 20);
  vi.advanceTimersByTime(310);
  expect(handle).not.toHaveBeenCalled();
  gestures.destroy();
});

it.each(["pointerup", "pointercancel", "lostpointercapture"])(
  "ends an unmoved interaction on %s",
  async (type) => {
    const zoom = await setupZoom();
    pointer(zoom.element, "pointerdown", 30);
    expect(zoom.state.value.interacting).toBe(true);
    pointer(zoom.element, type, 30);
    expect(zoom.state.value.interacting).toBe(false);
    zoom.destroy();
  },
);

it("keeps pinch handoff active until final release without synthesizing a tap", async () => {
  vi.useFakeTimers();
  vi.stubGlobal("matchMedia", () => ({ matches: true }));
  const zoom = await setupZoom();
  const onTap = vi.fn();
  zoom.on("tap", onTap);
  pointer(zoom.element, "pointerdown", 20);
  pointer(zoom.element, "pointerdown", 120, 40, 2);
  pointer(zoom.element, "pointerup", 130, 40, 2);
  expect.soft(zoom.state.value.interacting).toBe(true);
  pointer(zoom.element, "pointerup", 20);
  vi.advanceTimersByTime(400);
  expect(onTap).not.toHaveBeenCalled();
  expect(zoom.state.value.interacting).toBe(false);
  zoom.destroy();
});

it("returns a declined vertical close intent to bounds", async () => {
  vi.stubGlobal("matchMedia", () => ({ matches: true }));
  const zoom = await setupZoom();
  const intent = vi.fn();
  zoom.on("closeintent", intent);
  pointer(zoom.element, "pointerdown", 50, 50);
  pointer(zoom.element, "pointerup", 50, 310);
  expect(intent).toHaveBeenCalledOnce();
  expect(zoom.pan.y).toBe(0);
  zoom.destroy();
});

it("clears pending input on unmount and accepts a fresh contact on remount", async () => {
  vi.useFakeTimers();
  const zoom = await setupZoom();
  const onTap = vi.fn();
  zoom.on("tap", onTap);
  tap(zoom.element, 20);
  pointer(zoom.element, "pointerdown", 40);
  zoom.unmount();
  expect(zoom.state.value.interacting).toBe(false);
  zoom.mount(document.body);
  vi.advanceTimersByTime(310);
  expect(onTap).not.toHaveBeenCalled();
  tap(zoom.element, 90);
  vi.advanceTimersByTime(310);
  expect(onTap).toHaveBeenCalledOnce();
  zoom.destroy();
});

it("cancels a pan spring when an immediate pan takes over", async () => {
  vi.useFakeTimers();
  const zoom = await setupZoom();
  zoom.zoomTo(1);
  zoom.panTo({ x: 100, y: 0 }, { animate: true });
  zoom.panTo({ x: 25, y: 30 });
  vi.advanceTimersByTime(1000);
  expect(zoom.pan).toEqual({ x: 25, y: 30 });
  zoom.destroy();
});

it("Classic accepts a close intent only from its active view", async () => {
  vi.stubGlobal("matchMedia", () => ({ matches: true }));
  const gallery = new Pixeleaf({ items: [{ html: "a" }, { html: "b" }] });
  const slides: ZoomView[] = [];
  gallery.pageView.on("renderend", ({ slide }) => {
    if (slide.content instanceof ZoomView) slides[slide.index] = slide.content;
  });
  await gallery.open();
  await new Promise((resolve) => setTimeout(resolve, 0));
  const intent = { reason: "pinch" as const, progress: 0.6 };
  slides[1]?.emit("closeintent", intent);
  expect(gallery.dialog.isOpen).toBe(true);
  slides[0]?.emit("closeintent", intent);
  expect(gallery.dialog.isOpen).toBe(false);
  gallery.destroy();
});

it("does not capture a pointer after shouldHandle destroys its controller", () => {
  const element = document.createElement("div");
  const capture = vi.fn();
  element.setPointerCapture = capture;
  const gestures = new GestureController(element, {
    shouldHandle() {
      gestures.destroy();
      return true;
    },
  });
  pointer(element, "pointerdown", 10);
  expect(capture).not.toHaveBeenCalled();
});

it("recovers geometry and interaction when closeintent throws", async () => {
  vi.stubGlobal("matchMedia", () => ({ matches: true }));
  const report = vi.spyOn(console, "error").mockImplementation(() => undefined);
  const failure = new Error("close intent");
  const zoom = await setupZoom();
  try {
    zoom.on("closeintent", () => {
      throw failure;
    });
    pointer(zoom.element, "pointerdown", 50, 50);
    pointer(zoom.element, "pointerup", 50, 310);
    expect(zoom.pan.y).toBe(0);
    expect(zoom.state.value.interacting).toBe(false);
    expect(report).toHaveBeenCalledExactlyOnceWith(expect.any(String), failure);
  } finally {
    zoom.destroy();
    report.mockRestore();
  }
});

it("leaves already handled wheel input alone", () => {
  const element = document.createElement("div");
  const gestures = new GestureController(element, { wheelMode: "zoom" });
  const handle = vi.fn();
  gestures.on("wheel", handle);
  const event = new WheelEvent("wheel", { cancelable: true, deltaY: -150 });
  event.preventDefault();
  element.dispatchEvent(event);
  expect(handle).not.toHaveBeenCalled();
  element.dispatchEvent(new WheelEvent("wheel", { cancelable: true, deltaY: -150 }));
  expect(handle).toHaveBeenCalledOnce();
  gestures.destroy();
});

it("keeps explicit gesture opt-outs and standalone HTML native", async () => {
  const standalone = new ZoomView({ content: new HtmlContent("Standalone") });
  const disabledContent = new ZoomView({
    content: new HtmlContent("Disabled content", { gesturePolicy: "none" }),
  });
  const disabledView = new ZoomView({
    content: new HtmlContent("Disabled view"),
    gesturePolicy: "none",
  });
  disabledContent.setNavigationAxis("x");
  disabledView.setNavigationAxis("x");
  for (const view of [standalone, disabledContent, disabledView]) {
    const host = document.createElement("section");
    document.body.append(host);
    const navigate = vi.fn();
    view.on("navigationstart", navigate);
    view.mount(host);
    await Promise.resolve();
    pointer(view.element, "pointerdown", 300);
    pointer(view.element, "pointerup", 30);
    expect(navigate).not.toHaveBeenCalled();
    view.destroy();
  }
});

it("allows Classic to page from the background of an HTML form", async () => {
  const form = document.createElement("form");
  form.append(document.createElement("input"));
  const gallery = new Pixeleaf({ items: [{ html: form }, { html: "Next" }] });
  try {
    await gallery.open();
    const navigate = vi.fn();
    gallery.pageView.on("beforechange", navigate);
    pointer(form, "pointerdown", 300);
    pointer(form, "pointerup", 30);
    expect(navigate).toHaveBeenCalledOnce();
  } finally {
    gallery.destroy();
  }
});
it("coalesces a burst to one frame and consumes the final release coordinate", () => {
  vi.useFakeTimers();
  const element = document.createElement("div");
  const gestures = new GestureController(element);
  const moves: number[] = [];
  gestures.on("pan", ({ point }) => moves.push(point.x));
  const end = vi.fn();
  gestures.on("panend", end);
  pointer(element, "pointerdown", 0);
  for (let x = 1; x <= 100; x++) pointer(element, "pointermove", x);
  expect(moves).toEqual([]);
  vi.advanceTimersToNextFrame();
  expect(moves).toEqual([100]);
  pointer(element, "pointermove", 140);
  pointer(element, "pointerup", 160);
  expect(moves).toEqual([100, 160]);
  expect(end).toHaveBeenCalledWith(
    expect.objectContaining({ total: { x: 160, y: 0 }, cancelled: false }),
  );
  gestures.destroy();
});
it("ignores generic events with pointer or wheel names", () => {
  const element = document.createElement("div");
  const gestures = new GestureController(element);
  const hit = vi.fn();
  gestures.on("pointerdown", hit);
  gestures.on("wheel", hit);
  element.dispatchEvent(new Event("pointerdown"));
  element.dispatchEvent(new Event("wheel"));
  expect(hit).not.toHaveBeenCalled();
  gestures.destroy();
});
