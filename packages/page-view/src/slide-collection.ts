import type { SlideId } from "@pixeleafjs/core";

type Range = { source: number; length: number } | { ids: SlideId[]; length: number };

/** A contiguous edit using positions in the current collection. */
export interface Replacement {
  /** First position to edit, clamped to the collection bounds. */
  start: number;
  /** Number to remove from start. Takes precedence over count. */
  deleteCount?: number;
  /** Removal count when deleteCount is absent. Defaults to zero. */
  count?: number;
  /** Stable IDs to insert in order. Takes precedence over items. */
  ids?: SlideId[];
  /** IDs or identified objects to insert when ids is absent. */
  items?: Array<
    | SlideId
    | {
        /** Identity to retain as the slide changes position. */
        id: SlideId;
      }
  >;
}

export interface CollectionEdit {
  start: number;
  removed: Set<SlideId>;
  relocate(index: number, id: SlideId): number | undefined;
}

// Limit copying when a large explicit list receives repeated edits near either end.
const BLOCK_SIZE = 256;

function checkCount(count: number): void {
  if (!Number.isSafeInteger(count) || count < 0)
    throw new RangeError("slideCount must be a non-negative integer");
}

/** Only current ranges are retained. The original source is never enumerated. */
export class SlideCollection {
  readonly #ranges: Range[] = [];
  #count: number;
  #sourceEnd: number;
  #lastReported: number;

  readonly #initial: number | (() => number);
  readonly #resolve: ((index: number) => SlideId) | undefined;

  constructor(initial: number | (() => number), resolve?: (index: number) => SlideId) {
    this.#initial = initial;
    this.#resolve = resolve;
    const count = typeof initial === "function" ? initial() : initial;
    checkCount(count);
    this.#lastReported = count;
    this.#sourceEnd = count;
    this.#count = count;
    if (count) this.#ranges.push({ source: 0, length: count });
  }

  get count(): number {
    return this.#count;
  }
  get rangeCount(): number {
    return this.#ranges.length;
  }

  idAt(index: number): SlideId {
    let offset = index;
    for (const range of this.#ranges) {
      if (offset < range.length) {
        if ("ids" in range) {
          const id = range.ids[offset];
          if (id === undefined) break;
          return id;
        }
        const source = range.source + offset;
        return this.#resolve?.(source) ?? source;
      }
      offset -= range.length;
    }
    throw new RangeError("Slide index out of range");
  }

  refresh(): CollectionEdit | undefined {
    if (typeof this.#initial !== "function") return;
    const count = this.#initial();
    if (count === this.#lastReported) return;
    const edit = this.resize(count);
    this.#lastReported = count;
    return edit;
  }

  resize(count: number): CollectionEdit {
    checkCount(count);
    if (count <= this.#count) {
      return this.#splice(count, this.#count - count, [], true);
    }
    const length = count - this.#count;
    checkCount(this.#sourceEnd + length);
    const start = this.#count;
    this.#ranges.push({ source: this.#sourceEnd, length });
    this.#sourceEnd += length;
    this.#count = count;
    this.#compact();
    return { start, removed: new Set(), relocate: (index) => index };
  }

  replace(change: Replacement): CollectionEdit {
    const remove = change.deleteCount ?? change.count ?? 0;
    if (!Number.isSafeInteger(change.start) || !Number.isSafeInteger(remove)) {
      throw new RangeError("Slide offsets must be integers");
    }
    const start = Math.max(0, Math.min(this.#count, change.start));
    const length = Math.max(0, Math.min(this.#count - start, remove));
    const ids =
      change.ids ?? change.items?.map((item) => (typeof item === "object" ? item.id : item)) ?? [];
    checkCount(this.#count - length + ids.length);
    return this.#splice(start, length, ids, false);
  }

  #splice(start: number, length: number, ids: SlideId[], truncate: boolean): CollectionEdit {
    const first = this.#split(start);
    const end = this.#split(start + length);
    const removed = new Set<SlideId>();
    const dropped = this.#ranges.splice(first, end - first);
    for (const range of dropped) {
      if ("ids" in range) {
        for (const id of range.ids) removed.add(id);
      } else if (truncate) {
        this.#sourceEnd = Math.min(this.#sourceEnd, range.source);
      }
    }
    if (truncate && start === 0) this.#sourceEnd = 0;
    const positions = new Map<SlideId, number>();
    for (const [offset, id] of ids.entries()) {
      positions.set(id, start + offset);
      removed.delete(id);
    }
    for (let offset = 0; offset < ids.length; offset += BLOCK_SIZE) {
      const block = ids.slice(offset, offset + BLOCK_SIZE);
      this.#ranges.splice(first + offset / BLOCK_SIZE, 0, { ids: block, length: block.length });
    }
    const delta = ids.length - length;
    this.#count += delta;
    this.#compact();
    return {
      start,
      removed,
      relocate(index, id) {
        const moved = positions.get(id);
        if (moved !== undefined) return moved;
        if (index < start) return index;
        return index >= start + length ? index + delta : undefined;
      },
    };
  }

  /** Return a boundary between ranges, splitting at most one range. */
  #split(offset: number): number {
    for (const [index, range] of this.#ranges.entries()) {
      if (!offset) return index;
      if (offset < range.length) {
        const length = range.length - offset;
        const tail =
          "ids" in range
            ? { ids: range.ids.splice(offset), length }
            : { source: range.source + offset, length };
        range.length = offset;
        this.#ranges.splice(index + 1, 0, tail);
        return index + 1;
      }
      offset -= range.length;
    }
    return this.#ranges.length;
  }

  #compact(): void {
    let size = 0;
    for (const range of this.#ranges) {
      const previous = this.#ranges[size - 1];
      if (
        previous &&
        "source" in previous &&
        "source" in range &&
        previous.source + previous.length === range.source
      ) {
        previous.length += range.length;
      } else if (
        previous &&
        "ids" in previous &&
        "ids" in range &&
        previous.length + range.length <= BLOCK_SIZE
      ) {
        previous.ids.push(...range.ids);
        previous.length += range.length;
      } else {
        this.#ranges[size++] = range;
      }
    }
    this.#ranges.length = size;
  }
}
