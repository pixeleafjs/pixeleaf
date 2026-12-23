import {
  ResourceScope,
  throwIfAborted,
  type Content,
  type MountContext,
  type Size,
} from "@pixeleafjs/core";

/** Describe the experimental fixed tile level. */
export interface TileSource {
  /** Intrinsic width in pixels. Supply with height. */
  width: number;
  /** Intrinsic height in pixels. Supply with width. */
  height: number;
  /** Positive integer in source pixels at the selected level. Defaults to 256. */
  tileSize?: number;
  /** Level requested by the current renderer. */
  maxLevel: number;
  /** Return a URL for each tile coordinate. */
  getTileUrl(context: {
    /** Resolution level chosen for the viewport on mount. */
    level: number;
    /** Zero-based tile column at the selected level. */
    x: number;
    /** Zero-based tile row at the selected level. */
    y: number;
    /** Abort signal for the current mount. Stop pending work when it fires. */
    signal: AbortSignal;
  }): string | Promise<string>;
}

const MAX_REQUESTS = 4;

function loadImage(image: HTMLImageElement, url: string, signal: AbortSignal): Promise<void> {
  return new Promise((resolve, reject) => {
    const finish = (complete: () => void): void => {
      image.onload = null;
      image.onerror = null;
      signal.removeEventListener("abort", abort);
      complete();
    };
    const abort = (): void => finish(() => reject(signal.reason));
    signal.addEventListener("abort", abort, { once: true });
    image.onload = () => finish(resolve);
    image.onerror = () => finish(() => reject(new Error("Unable to load a deep zoom tile")));
    image.src = url;
  });
}

function tileGrid({ width, height, maxLevel, tileSize = 256 }: TileSource, viewportSize: Size) {
  const ratio = Math.max(
    1,
    width / Math.max(1, viewportSize.width),
    height / Math.max(1, viewportSize.height),
  );
  const level = Math.max(0, maxLevel - Math.ceil(Math.log2(ratio)));
  const step = tileSize * 2 ** (maxLevel - level);
  const columns = Math.ceil(width / step);
  const count = columns * Math.ceil(height / step);
  return { level, step, columns, count };
}
/** Experimental single-level content. Selects a fit level once per mount. */
export class DeepZoomContent implements Content {
  /** Content identifier. */
  readonly type = "deep-zoom";
  /** How gestures are routed for this content. */
  readonly gesturePolicy = "all" as const;
  /** Unscaled dimensions when known. */
  readonly intrinsicSize: Size;
  #session: ResourceScope | undefined;
  #destroyed = false;

  /** Reject invalid dimensions, tile size or levels with RangeError before any request. */
  constructor(
    /** Tile source configuration. */
    readonly source: TileSource,
  ) {
    const { width, height, tileSize = 256, maxLevel } = source;
    if (
      ![width, height, tileSize].every((n) => Number.isSafeInteger(n) && n > 0) ||
      !Number.isSafeInteger(maxLevel) ||
      maxLevel < 0 ||
      maxLevel > 52
    ) {
      throw new RangeError("Invalid tile source dimensions or level");
    }
    this.intrinsicSize = { width, height };
  }

  /**
   * Load a single resolution with up to four workers. Resolve with the tiled root or reject on
   * failure or abort.
   */
  async mount(context: MountContext): Promise<HTMLElement> {
    if (this.#destroyed) throw new Error("Cannot mount destroyed tile content");
    throwIfAborted(context.signal);
    const previous = this.#session;
    const session = new ResourceScope();
    this.#session = session;
    session.listen(context.signal, "abort", () => session.dispose(), { once: true });
    previous?.dispose();
    const { signal } = session;
    if (signal.aborted && this.#session === session) this.#session = undefined;
    throwIfAborted(signal);
    const root = document.createElement("div");
    root.className = "pl-deep-zoom";
    const { width, height } = this.intrinsicSize;
    root.style.cssText = `position:relative;width:${width}px;height:${height}px`;
    session.add(() => {
      for (const tile of root.children) tile.removeAttribute("src");
      root.replaceChildren();
      root.remove();
      if (this.#session === session) this.#session = undefined;
    });

    const { level, step, columns, count } = tileGrid(this.source, context.viewportSize);
    let next = 0;

    const worker = async (): Promise<void> => {
      while (next < count) {
        throwIfAborted(signal);
        const index = next++;
        const x = index % columns;
        const y = Math.floor(index / columns);
        const url = await this.source.getTileUrl({ level, x, y, signal });
        throwIfAborted(signal);
        const image = document.createElement("img");
        image.alt = "";
        image.decoding = "async";
        const left = x * step;
        const top = y * step;
        image.style.position = "absolute";
        image.style.left = `${left}px`;
        image.style.top = `${top}px`;
        image.style.width = `${Math.min(step, width - left)}px`;
        image.style.height = `${Math.min(step, height - top)}px`;
        root.append(image);
        await loadImage(image, url, signal);
      }
    };

    try {
      if (!Number.isSafeInteger(count)) throw new RangeError("Invalid tile count");
      // A custom URL resolver can ignore abort or never resolve.
      const cancelled = new Promise<never>((_, reject) => {
        signal.addEventListener("abort", () => reject(signal.reason), { once: true });
      });
      const workers = Array.from({ length: Math.min(count, MAX_REQUESTS) }, worker);
      await Promise.race([Promise.all(workers), cancelled]);
      throwIfAborted(signal);
      return root;
    } catch (error) {
      session.dispose();
      throw error;
    }
  }

  /** Detach from the host for possible reuse. */
  unmount(): void {
    this.#session?.dispose();
  }

  /** Abort outstanding tile work, remove images and reject further mounts. */
  destroy(): void {
    this.#destroyed = true;
    this.unmount();
  }
}
