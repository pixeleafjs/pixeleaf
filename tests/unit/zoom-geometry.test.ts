import { expect, it } from "vitest";
import {
  contentToViewport,
  recalculateGeometry,
  viewportToContent,
} from "../../packages/zoom-view/src/geometry.js";
import type { ZoomState } from "@pixeleafjs/zoom-view";

it("round-trips an off-center focal point at each quarter turn without a DOM", () => {
  const size = { width: 1400, height: 900 };
  const viewport = { width: 630, height: 480 };
  const previous: ZoomState = {
    zoom: 1.5,
    rotation: 0,
    pan: { x: 65, y: -82 },
    interacting: false,
    levels: { fit: 0.45, fill: 480 / 900, original: 1 },
    bounds: { min: { x: -735, y: -435 }, max: { x: 735, y: 435 } },
  };
  const center = { x: viewport.width / 2, y: viewport.height / 2 };
  const focus = viewportToContent(center, previous, size, viewport);
  for (const rotation of [0, 90, 180, 270] as const) {
    const next = recalculateGeometry({
      previous,
      rotation,
      viewport,
      previousViewport: viewport,
      contentSize: size,
      previousContentSize: size,
      preserveUserView: true,
      preserveAbsoluteZoom: true,
      options: {},
    });
    const result = contentToViewport(focus, next, size, viewport);
    expect(result.x).toBeCloseTo(center.x);
    expect(result.y).toBeCloseTo(center.y);
    const inverse = viewportToContent(result, next, size, viewport);
    expect(inverse.x).toBeCloseTo(focus.x);
    expect(inverse.y).toBeCloseTo(focus.y);
  }
});
