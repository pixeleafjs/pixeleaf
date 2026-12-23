import type { Point } from "@pixeleafjs/core";
import { distance } from "./math.js";

const AXIS_HYSTERESIS = 10;
export const DOUBLE_TAP_DELAY = 300;
export const TAP_SLOP = 25;
const VELOCITY_WINDOW = 100;
const VELOCITY_IDLE_TIMEOUT = 50;

export interface PointerSample extends Point {
  time: number;
}

export function panAxis(total: Point): "x" | "y" | undefined {
  if (Math.max(Math.abs(total.x), Math.abs(total.y)) < AXIS_HYSTERESIS) return;
  return Math.abs(total.x) > Math.abs(total.y) ? "x" : "y";
}

export function isDoubleTap(
  last: { point: Point; time: number },
  point: Point,
  now: number,
): boolean {
  return now - last.time <= DOUBLE_TAP_DELAY && distance(point, last.point) < TAP_SLOP;
}

function canScroll(offset: number, extent: number, delta: number): boolean {
  return (delta > 0 && offset > 0) || (delta < 0 && offset < extent);
}

export function canNestedScroll(
  ancestors: ReadonlyArray<{ node: HTMLElement; x: boolean; y: boolean }>,
  delta: Point,
  axis: "x" | "y",
): boolean {
  return ancestors.some(({ node, x, y }) =>
    axis === "x"
      ? x && canScroll(node.scrollLeft, node.scrollWidth - node.clientWidth, delta.x)
      : y && canScroll(node.scrollTop, node.scrollHeight - node.clientHeight, delta.y),
  );
}

export function trimHistory(history: PointerSample[], now: number): void {
  const cutoff = now - VELOCITY_WINDOW;
  while (history.length > 2 && (history[1]?.time ?? now) < cutoff) history.shift();
}

export function velocity(history: readonly PointerSample[]): Point {
  const latest = history.at(-1);
  if (!latest) return { x: 0, y: 0 };
  const previous = history.at(-2);
  if (
    previous &&
    latest.time - previous.time > VELOCITY_IDLE_TIMEOUT &&
    distance(latest, previous) < 0.5
  )
    return { x: 0, y: 0 };

  const axisVelocity = (axis: "x" | "y"): number => {
    let endIndex = history.length - 1;
    while (endIndex > 0) {
      const end = history[endIndex];
      const before = history[endIndex - 1];
      if (end && before && Math.abs(end[axis] - before[axis]) >= 0.1) break;
      endIndex -= 1;
    }
    if (endIndex <= 0) return 0;
    const end = history[endIndex];
    let start = history[endIndex - 1];
    if (!end || !start) return 0;
    const direction = Math.sign(end[axis] - start[axis]);
    let startIndex = endIndex - 1;
    while (startIndex > 0) {
      const before = history[startIndex - 1];
      if (!before || latest.time - before.time > VELOCITY_WINDOW) break;
      const segmentDirection = Math.sign(start[axis] - before[axis]);
      if (segmentDirection !== 0 && segmentDirection !== direction) break;
      start = before;
      startIndex -= 1;
    }
    const elapsed = end.time - start.time;
    return elapsed < 8 ? 0 : (end[axis] - start[axis]) / elapsed;
  };
  return { x: axisVelocity("x"), y: axisVelocity("y") };
}
