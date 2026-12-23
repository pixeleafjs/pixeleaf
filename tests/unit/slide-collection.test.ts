import { expect, it, vi } from "vitest";
import { SlideCollection } from "../../packages/page-view/src/slide-collection.js";

it("retains one lazy range after ten thousand inverse edits", () => {
  const resolve = vi.fn((index: number) => index);
  const collection = new SlideCollection(100_000, resolve);
  for (let i = 0; i < 10_000; i++) {
    collection.replace({ start: i, ids: [`x-${i}`] });
    collection.replace({ start: i, deleteCount: 1 });
  }
  expect(collection.rangeCount).toBe(1);
  expect(resolve).not.toHaveBeenCalled();
  expect(collection.idAt(99_999)).toBe(99_999);
});

it("matches a deterministic array model through mixed replacements and large explicit lists", () => {
  const collection = new SlideCollection(100);
  const model: (number | string)[] = Array.from({ length: 100 }, (_, i) => i);
  let seed = 25;
  function random(limit: number): number {
    seed = (1664525 * seed + 1013904223) >>> 0;
    return seed % limit;
  }
  for (let i = 0; i < 1500; i++) {
    const start = random(model.length + 1);
    const deleteCount = random(8);
    const ids = Array.from({ length: i === 100 ? 900 : random(6) }, (_, j) => `new-${i}-${j}`);
    collection.replace({ start, deleteCount, ids });
    model.splice(start, deleteCount, ...ids);
    ids.length = 0;
    expect(collection.count).toBe(model.length);
    if (i % 25 === 0 || i === 1499) {
      expect(model.map((_, index) => collection.idAt(index))).toEqual(model);
    }
  }
});
