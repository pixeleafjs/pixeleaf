import type { Disposer } from "./types.js";

/** Owns one lifetime. Disposal aborts the signal and runs remaining cleanups in reverse order. */
export class ResourceScope {
  readonly #controller = new AbortController();
  readonly #disposers: Disposer[] = [];
  #disposed = false;

  /** Abort signal for the current lifetime. */
  get signal(): AbortSignal {
    return this.#controller.signal;
  }
  /** Whether cleanup has already started. */
  get disposed(): boolean {
    return this.#disposed;
  }

  /** Register cleanup in reverse disposal order. If already disposed, run it immediately. */
  add(disposer: Disposer): Disposer {
    if (this.#disposed) {
      disposer();
      return () => undefined;
    }
    this.#disposers.push(disposer);
    return disposer;
  }

  /** Register a DOM listener until disposal. The scope supplies the abort signal. */
  listen(
    target: EventTarget,
    type: string,
    listener: EventListenerOrEventListenerObject,
    options: AddEventListenerOptions = {},
  ): void {
    target.addEventListener(type, listener, { ...options, signal: this.signal });
  }

  /** Schedule a callback in milliseconds. Disposal cancels pending callbacks. */
  timeout(callback: () => void, delay: number): ReturnType<typeof globalThis.setTimeout> {
    const id = globalThis.setTimeout(() => {
      const index = this.#disposers.indexOf(cancel);
      if (index >= 0) this.#disposers.splice(index, 1);
      if (!this.#disposed) callback();
    }, delay);
    const cancel = (): void => globalThis.clearTimeout(id);
    this.add(cancel);
    return id;
  }

  /**
   * Abort the signal first, then run each remaining cleanup once. Individual failures are
   * logged.
   */
  dispose(): void {
    if (this.#disposed) return;
    this.#disposed = true;
    this.#controller.abort();
    for (const disposer of this.#disposers.splice(0).reverse()) {
      try {
        disposer();
      } catch (error) {
        console.error("Resource cleanup failed", error);
      }
    }
  }
}

/** Rejects outdated work by comparing a captured generation after an asynchronous step. */
export class GenerationGuard {
  #generation = 0;
  /** Issue a new generation ticket, invalidating older tickets. */
  next(): number {
    return ++this.#generation;
  }
  /** True when the supplied generation is still current. */
  isCurrent(generation: number): boolean {
    return generation === this.#generation;
  }
  /** Invalidate earlier generation tickets. */
  invalidate(): void {
    this.#generation += 1;
  }
}

/** Throws when cancellation has already been requested. */
export function throwIfAborted(signal: AbortSignal): void {
  if (signal.aborted) throw signal.reason ?? new DOMException("Aborted", "AbortError");
}
