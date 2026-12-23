import { Store } from "./store.js";
import { ResourceScope } from "./resources.js";
import type { Size } from "./types.js";

/**
 * Observes the size of an element. Connect it before measuring and destroy it to stop
 * observation.
 */
export class ViewportStore extends Store<Size> {
  readonly #scope = new ResourceScope();

  /** Measure the element immediately and observe subsequent size changes when supported. */
  constructor(
    /** Borrowed measurement target. The store never removes it. */
    readonly element: Element,
  ) {
    const rect = element.getBoundingClientRect();
    super({ width: rect.width, height: rect.height });

    if (typeof ResizeObserver !== "undefined") {
      const observer = new ResizeObserver((entries) => {
        const entry = entries[0];
        if (entry)
          this.#setSize({ width: entry.contentRect.width, height: entry.contentRect.height });
      });
      observer.observe(element);
      this.#scope.add(() => observer.disconnect());
    }
  }

  /** Read the current element dimensions. */
  measure(): Size {
    const rect = this.element.getBoundingClientRect();
    const size = { width: rect.width, height: rect.height };
    this.#setSize(size);
    return size;
  }

  #setSize(size: Size): void {
    if (size.width === this.value.width && size.height === this.value.height) return;
    this.set(size);
  }

  /** Disconnect size observation and remove subscribers. */
  destroy(): void {
    this.#scope.dispose();
    this.clear();
  }
}
