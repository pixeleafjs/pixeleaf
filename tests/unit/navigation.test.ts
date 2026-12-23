import { expect, it } from "vitest";
import {
  normalize,
  slideOffset,
  swipeDirection,
  wantedIndexes,
} from "../../packages/page-view/src/navigation.js";

it("keeps the original flick, stationary release and reversal thresholds", () => {
  expect(swipeDirection(-29, -1, 400, {})).toBe(0);
  expect(swipeDirection(-30, -0.5, 400, {})).toBe(0);
  expect(swipeDirection(-30, -0.51, 400, {})).toBe(1);
  expect(swipeDirection(-200, 0, 400, {})).toBe(0);
  expect(swipeDirection(-201, 0.09, 400, {})).toBe(1);
  expect(swipeDirection(-201, 0.1, 400, {})).toBe(0);
  expect(swipeDirection(-250, 1, 400, {})).toBe(0);
  expect(swipeDirection(-250, 0, 400, { rtl: true })).toBe(-1);
  expect(swipeDirection(-250, 0, 400, { rtl: true, direction: "vertical" })).toBe(1);
});

it("preserves loop offsets, half-turn ties and bounded asymmetric preloading", () => {
  expect(slideOffset(4, 0, 5, { loop: true })).toBe(-1);
  expect(slideOffset(0, 4, 5, { loop: true, rtl: true })).toBe(-1);
  expect(slideOffset(2, 0, 4, { loop: true })).toBe(2);
  expect(normalize(-6, 5, true)).toBe(4);
  expect(wantedIndexes(0, 0, {})).toEqual([]);
  expect(wantedIndexes(0, 4, { preload: [1, 2] })).toEqual([0, 1, 2]);
  expect(wantedIndexes(0, 4, { loop: true, preload: Number.MAX_SAFE_INTEGER })).toEqual([
    0, 3, 1, 2,
  ]);
});
