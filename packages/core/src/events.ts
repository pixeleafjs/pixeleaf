import type { Disposer } from "./types.js";

/**
 * Callback invoked synchronously with a single event payload.
 * @typeParam T - Payload delivered by the emitter.
 */
type Listener<T> = (event: T) => void;

/**
 * Delivers events synchronously to a snapshot of listeners. Listener exceptions propagate to
 * the emitter.
 * @typeParam Events - Mapping from event names to payload types.
 */
export class TypedEventEmitter<Events extends object> {
  readonly #listeners = new Map<keyof Events, Map<Listener<never>, Disposer>>();

  /**
   * Subscribe once per listener identity and return a disposer for this registration.
   * @typeParam K - Event name that selects the payload type.
   * @returns A disposer that cannot remove a subsequent registration.
   */
  on<K extends keyof Events>(name: K, listener: Listener<Events[K]>): Disposer {
    const listeners = this.#listeners.get(name) ?? new Map<Listener<never>, Disposer>();
    const existing = listeners.get(listener);
    if (existing) return existing;
    const dispose = (): void => {
      if (this.#listeners.get(name)?.get(listener) === dispose) this.off(name, listener);
    };
    listeners.set(listener, dispose);
    this.#listeners.set(name, listeners);
    return dispose;
  }

  /**
   * Remove the registration before invoking the callback, including on reentrant dispatch.
   * @typeParam K - Event name that selects the payload type.
   */
  once<K extends keyof Events>(name: K, listener: Listener<Events[K]>): Disposer {
    let fired = false;
    const off = this.on(name, (event) => {
      // An outer emit may still hold this wrapper in its snapshot.
      if (fired) return;
      fired = true;
      off();
      listener(event);
    });
    return off;
  }

  /**
   * Remove the matching listener.
   * @typeParam K - Event name that selects the payload type.
   */
  off<K extends keyof Events>(name: K, listener: Listener<Events[K]>): void {
    const listeners = this.#listeners.get(name);
    listeners?.delete(listener);
    if (listeners?.size === 0) this.#listeners.delete(name);
  }

  /**
   * Synchronously notify a snapshot of listeners. Listener exceptions propagate.
   * @typeParam K - Event name that selects the payload type.
   */
  emit<K extends keyof Events>(name: K, event: Events[K]): void {
    for (const listener of [...(this.#listeners.get(name)?.keys() ?? [])]) {
      (listener as Listener<Events[K]>)(event);
    }
  }

  /** Deliver terminal cleanup to every owner and rethrow the first failure after clearing listeners. */
  protected emitFinal<K extends keyof Events>(
    name: K,
    event: Events[K],
    failure?: { error: unknown },
  ): void {
    for (const listener of [...(this.#listeners.get(name)?.keys() ?? [])]) {
      try {
        (listener as Listener<Events[K]>)(event);
      } catch (error) {
        if (!failure) failure = { error };
        else console.error("Additional teardown listener failed", error);
      }
    }
    this.removeAllListeners();
    if (failure) throw failure.error;
  }

  /** Remove all event registrations. */
  removeAllListeners(): void {
    this.#listeners.clear();
  }

  /** Return the number of registered listeners for this event, including pending once handlers. */
  listenerCount(name: keyof Events): number {
    return this.#listeners.get(name)?.size ?? 0;
  }
}

/**
 * Transforms a value while retaining its type.
 * @typeParam Value - Type preserved by the transform.
 * @typeParam Context - Additional information supplied by the caller.
 */
export type Filter<Value, Context> = (value: Value, context: Context) => Value;

/**
 * Pair of value and context inferred from a registered filter.
 * @typeParam F - Filter signature to inspect.
 */
type FilterArgs<F> = F extends Filter<infer V, infer C> ? [V, C] : never;
/**
 * Value preserved by every transform registered for a key.
 * @typeParam F - Filter signature to inspect.
 */
type FilterValue<F> = FilterArgs<F>[0];
/**
 * Context passed unchanged to each transform.
 * @typeParam F - Filter signature to inspect.
 */
type FilterContext<F> = FilterArgs<F>[1];

/**
 * Applies a snapshot of filters in registration order. Each key defines both the value and
 * context types.
 * @typeParam Filters - Mapping from filter names to transform signatures.
 */
export class FilterRegistry<Filters extends object> {
  readonly #filters = new Map<keyof Filters, { filter: unknown }[]>();

  /**
   * Register the supplied callback.
   * @typeParam K - Registered key that selects both value and context types.
   */
  add<K extends keyof Filters>(
    name: K,
    filter: Filters[K] extends Filter<infer V, infer C> ? Filter<V, C> : never,
  ): Disposer {
    const filters = this.#filters.get(name) ?? [];
    const registration = { filter };
    filters.push(registration);
    this.#filters.set(name, filters);
    return () => {
      const index = filters.indexOf(registration);
      if (index >= 0) filters.splice(index, 1);
    };
  }

  /**
   * Return the transformed value after all filters run.
   * @typeParam K - Registered key that selects both value and context types.
   */
  apply<K extends keyof Filters>(
    name: K,
    value: FilterValue<Filters[K]>,
    context: FilterContext<Filters[K]>,
  ): FilterValue<Filters[K]> {
    // Only add() writes to this bucket, using the same key and filter signature.
    const filters = this.#filters.get(name) as
      Array<{ filter: Filter<FilterValue<Filters[K]>, FilterContext<Filters[K]>> }> | undefined;
    let result = value;
    for (const { filter } of [...(filters ?? [])]) result = filter(result, context);
    return result;
  }

  /** Remove all registered entries. */
  clear(): void {
    this.#filters.clear();
  }
}
