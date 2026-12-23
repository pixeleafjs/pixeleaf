import type { SlideId, Size } from "./types.js";
import { throwIfAborted } from "./resources.js";

/** Identifies the requested item and viewport. Stop processing when the signal aborts. */
export interface ResolveContext {
  /** Zero-based slide position. */
  index: number;
  /** Stable slide identifier. */
  id: SlideId;
  /** Abort signal for the current lifetime. */
  signal: AbortSignal;
  /** Current viewport dimensions. */
  viewportSize: Size;
  /** Current slide or preload request. */
  priority: "current" | "preload";
}

/**
 * Resolves one item with cancellation and priority information.
 * @typeParam T - Resolved item type.
 */
export type ItemResolver<T> = (context: ResolveContext) => T | Promise<T>;

/**
 * Starts a new resolution and aborts the previous request. Check the signal before using
 * asynchronous results.
 * @typeParam T - Value produced by a successful request.
 */
export class AbortableResolver<T> {
  #controller: AbortController | undefined;

  /** Retain the resolver. Loading begins on the first resolve call. */
  constructor(
    /** Function called to fetch the requested item. */
    readonly resolver: ItemResolver<T>,
  ) {}

  /**
   * Abort the previous request and reject stale results even if the resolver ignored
   * cancellation.
   * @returns The result of the current request, or a rejection when superseded.
   */
  async resolve(context: Omit<ResolveContext, "signal">): Promise<T> {
    const previous = this.#controller;
    const controller = new AbortController();
    this.#controller = controller;
    previous?.abort(new DOMException("Superseded", "AbortError"));
    try {
      throwIfAborted(controller.signal);
      const value = await this.resolver({ ...context, signal: controller.signal });
      throwIfAborted(controller.signal);
      return value;
    } finally {
      if (this.#controller === controller) this.#controller = undefined;
    }
  }

  /** Cancel the current request. */
  abort(reason: unknown = new DOMException("Aborted", "AbortError")): void {
    const controller = this.#controller;
    this.#controller = undefined;
    controller?.abort(reason);
  }
}
