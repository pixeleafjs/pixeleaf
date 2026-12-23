import { afterEach, describe, expect, it, vi } from "vitest";
import type { Content, Size } from "@pixeleafjs/core";
import { ZoomView, type Rotation } from "@pixeleafjs/zoom-view";

afterEach(() => {
  vi.useRealTimers();
  document.body.replaceChildren();
});

function pointer(type: "pointerdown" | "pointerup"): PointerEvent {
  return new PointerEvent(type, {
    bubbles: true,
    button: 0,
    clientX: 540,
    clientY: 400,
    pointerId: 1,
    pointerType: "mouse",
  });
}

async function createZoomHarness(
  contentSize: Size = { width: 1800, height: 1200 },
  initialViewport: Size = { width: 1080, height: 800 },
): Promise<{ zoom: ZoomView; resize(size: Size): void }> {
  const content: Content = {
    type: "image",
    intrinsicSize: contentSize,
    mount: () => document.createElement("img"),
    destroy: vi.fn(),
  };
  const viewport = document.createElement("div");
  let viewportSize = initialViewport;
  viewport.getBoundingClientRect = () => ({
    x: 0,
    y: 0,
    left: 0,
    top: 0,
    right: viewportSize.width,
    bottom: viewportSize.height,
    width: viewportSize.width,
    height: viewportSize.height,
    toJSON: () => ({}),
  });
  document.body.append(viewport);
  const zoom = new ZoomView({ content, viewportElement: viewport });
  zoom.mount();
  await Promise.resolve();
  return {
    zoom,
    resize(size: Size): void {
      viewportSize = size;
      zoom.mount();
    },
  };
}

async function createZoom(): Promise<ZoomView> {
  return (await createZoomHarness()).zoom;
}

function click(view: ZoomView): void {
  view.element.dispatchEvent(pointer("pointerdown"));
  view.element.dispatchEvent(pointer("pointerup"));
}

describe("ZoomView click zoom", () => {
  it("settles at an endpoint after an odd rapid mouse-click burst", async () => {
    vi.useFakeTimers();
    const zoom = await createZoom();
    expect(zoom.zoom).toBeCloseTo(0.6);

    for (let index = 0; index < 5; index += 1) {
      click(zoom);
      if (index < 4) await vi.advanceTimersByTimeAsync(1000 / 30);
    }
    await vi.advanceTimersByTimeAsync(1500);

    expect(zoom.zoom).toBeCloseTo(zoom.state.value.levels.fit, 3);
    zoom.destroy();
  });

  it("uses the intrinsic 1:1 level as the default secondary zoom", async () => {
    vi.useFakeTimers();
    const zoom = await createZoom();

    click(zoom);
    await vi.advanceTimersByTimeAsync(70);
    click(zoom);
    await vi.advanceTimersByTimeAsync(1500);

    expect(zoom.zoom).toBe(1);
    zoom.destroy();
  });
});

describe("ZoomView geometry", () => {
  it("fits all supported quarter-turn rotations", async () => {
    const zoom = await createZoom();
    const expected = new Map<Rotation, number>([
      [0, 0.6],
      [90, 4 / 9],
      [180, 0.6],
      [270, 4 / 9],
    ]);

    for (const [rotation, fit] of expected) {
      zoom.setRotation(rotation);
      expect(zoom.state.value.rotation).toBe(rotation);
      expect(zoom.state.value.levels.fit).toBeCloseTo(fit);
      expect(zoom.contentElement.style.transform).toContain(`rotate(${rotation}deg)`);
    }
    zoom.zoomTo(1);
    zoom.setRotation(90);
    expect(zoom.zoom).toBe(1);
    zoom.destroy();
  });

  it("converts content and viewport coordinates inversely at every rotation", async () => {
    const zoom = await createZoom();
    const contentPoint = { x: 1240, y: 460 };

    for (const rotation of [0, 90, 180, 270] as const) {
      zoom.setRotation(rotation);
      zoom.zoomTo(1);
      zoom.panTo({ x: 80, y: -60 });
      const viewportPoint = zoom.contentToViewport(contentPoint);
      const roundTrip = zoom.viewportToContent(viewportPoint);
      expect(roundTrip.x).toBeCloseTo(contentPoint.x, 8);
      expect(roundTrip.y).toBeCloseTo(contentPoint.y, 8);
    }
    zoom.destroy();
  });

  it("preserves the focal content ratio across viewport and content dimension changes", async () => {
    const harness = await createZoomHarness();
    const { zoom } = harness;
    zoom.setRotation(90);
    zoom.zoomTo(1);
    zoom.panTo({ x: 100, y: -180 });
    const before = zoom.viewportToContent({ x: 540, y: 400 });
    const beforeRatio = { x: before.x / 1800, y: before.y / 1200 };

    harness.resize({ width: 900, height: 700 });
    const afterResize = zoom.viewportToContent({ x: 450, y: 350 });
    expect(afterResize.x / 1800).toBeCloseTo(beforeRatio.x, 8);
    expect(afterResize.y / 1200).toBeCloseTo(beforeRatio.y, 8);

    zoom.setContentSize({ width: 2400, height: 1600 });
    const afterDimensions = zoom.viewportToContent({ x: 450, y: 350 });
    expect(afterDimensions.x / 2400).toBeCloseTo(beforeRatio.x, 8);
    expect(afterDimensions.y / 1600).toBeCloseTo(beforeRatio.y, 8);
    zoom.destroy();
  });
});
