import { expect, it } from "vitest";
import {
  canNestedScroll,
  isDoubleTap,
  panAxis,
  trimHistory,
  velocity,
} from "../../packages/gestures/src/recognition.js";

it("keeps the most recent direction within the sampling window", () => {
  const history = [
    { time: 0, x: 90, y: 0 },
    { time: 15, x: 0, y: 0 },
    { time: 110, x: 50, y: 0 },
    { time: 130, x: 30, y: 20 },
  ];
  trimHistory(history, 130);
  expect(history).toHaveLength(3);
  expect(velocity(history)).toEqual({ x: -1, y: 1 });
  history.push({ time: 200, x: 30, y: 20 });
  expect(velocity(history)).toEqual({ x: 0, y: 0 });
});

it("respects tap timing, movement slop, axis hysteresis and scroll edges", () => {
  const last = { point: { x: 0, y: 0 }, time: 50 };
  expect(isDoubleTap(last, { x: 24, y: 0 }, 350)).toBe(true);
  expect(isDoubleTap(last, { x: 25, y: 0 }, 350)).toBe(false);
  expect(isDoubleTap(last, last.point, 351)).toBe(false);
  expect(panAxis({ x: 9, y: 9 })).toBeUndefined();
  expect(panAxis({ x: 10, y: 9 })).toBe("x");
  expect(panAxis({ x: 10, y: 10 })).toBe("y");
  const node = document.createElement("div");
  Object.defineProperties(node, { scrollHeight: { value: 200 }, clientHeight: { value: 100 } });
  const ancestors = [{ node, x: false, y: true }];
  expect(canNestedScroll(ancestors, { x: 0, y: -1 }, "y")).toBe(true);
  expect(canNestedScroll(ancestors, { x: 40, y: -1 }, "x")).toBe(false);
  node.scrollTop = 100;
  expect(canNestedScroll(ancestors, { x: 0, y: -1 }, "y")).toBe(false);
  expect(canNestedScroll(ancestors, { x: 0, y: 1 }, "y")).toBe(true);
});
