import type { PageViewOptions } from "./page-view.js";

type Direction = -1 | 0 | 1;
type Layout = Pick<PageViewOptions, "direction" | "rtl" | "loop">;
const MIN_FLICK_DISPLACEMENT = 30;

export function axisSign(options: Layout): -1 | 1 {
  return options.rtl && options.direction !== "vertical" ? -1 : 1;
}

export function direction(delta: number): Direction {
  if (!delta) return 0;
  return delta < 0 ? -1 : 1;
}

export function slideOffset(
  index: number,
  visualIndex: number,
  count: number,
  options: Layout,
): number {
  let offset = index - visualIndex;
  if (options.loop && count > 1) {
    if (offset > count / 2) offset -= count;
    if (offset < -count / 2) offset += count;
  }
  return offset * axisSign(options);
}

export function swipeDirection(
  displacement: number,
  velocity: number,
  size: number,
  options: Layout,
): Direction {
  const magnitude = Math.abs(velocity);
  const aligned = direction(velocity) === direction(displacement);
  const flick = Math.abs(displacement) >= MIN_FLICK_DISPLACEMENT && magnitude > 0.5 && aligned;
  const drag = Math.abs(displacement) > size * 0.5 && (magnitude < 0.1 || aligned);
  return flick || drag ? direction(-displacement * axisSign(options)) : 0;
}

export function normalize(index: number, count: number, loop = false): number {
  if (!count) return 0;
  if (loop) return ((index % count) + count) % count;
  return Math.max(0, Math.min(count - 1, index));
}

export function wantedIndexes(
  current: number,
  count: number,
  options: Pick<PageViewOptions, "loop" | "preload">,
): number[] {
  if (!count) return [];
  const preload = options.preload ?? [1, 2];
  const [before, after] = typeof preload === "number" ? [preload, preload] : preload;
  const indexes = new Set([current]);
  const limit = Math.min(count - 1, Math.max(before, after));
  for (let distance = 1; distance <= limit; distance++) {
    if (distance <= before && (options.loop || current >= distance)) {
      indexes.add(normalize(current - distance, count, options.loop));
    }
    if (distance <= after && (options.loop || current + distance < count)) {
      indexes.add(normalize(current + distance, count, options.loop));
    }
  }
  return [...indexes];
}
