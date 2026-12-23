import { describe, expect, it } from "vitest";
import {
  calculatePanBounds,
  calculateZoomLevels,
  project,
  rubberBand,
  zoomPointPan,
} from "@pixeleafjs/gestures";

describe("zoom and pan mathematics", () => {
  it("calculates fit and fill levels", () => {
    expect(calculateZoomLevels({ width: 1600, height: 900 }, { width: 800, height: 800 })).toEqual({
      fit: 0.5,
      fill: 8 / 9,
      original: 1,
    });
  });

  it("centers small content and bounds enlarged content", () => {
    expect(calculatePanBounds({ width: 400, height: 300 }, { width: 800, height: 600 }, 1)).toEqual(
      { min: { x: -0, y: -0 }, max: { x: 0, y: 0 } },
    );
    expect(
      calculatePanBounds({ width: 1000, height: 800 }, { width: 800, height: 600 }, 1),
    ).toEqual({ min: { x: -100, y: -100 }, max: { x: 100, y: 100 } });
  });

  it("keeps the cursor anchored while zooming", () => {
    expect(
      zoomPointPan({ x: 0, y: 0 }, 1, 2, { x: 300, y: 200 }, { width: 400, height: 400 }),
    ).toEqual({ x: -100, y: 0 });
  });

  it("applies elastic friction outside boundaries", () => {
    expect(rubberBand(150, -100, 100)).toBe(117.5);
    expect(rubberBand(-150, -100, 100)).toBe(-117.5);
  });

  it("projects momentum from release velocity", () => {
    expect(project(0.5)).toBeCloseTo(99.5, 6);
  });
});
