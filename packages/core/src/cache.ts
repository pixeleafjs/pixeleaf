/**
 * Limit retained values and release evicted resources.
 * @typeParam K - Key passed to disposal.
 * @typeParam V - Type of each retained entry.
 */
export interface LruCacheOptions<K, V> {
  /** Non-negative integer capacity. */
  maxItems: number;
  /** Release an evicted value. */
  dispose?: (value: V, key: K) => void;
}

/**
 * Stores entries in order of use. Negative or fractional capacity raises RangeError.
 * Disposers run on eviction.
 * @typeParam K - Stable cache key.
 * @typeParam V - Value owned while the entry is cached.
 */
export class LruCache<K, V> {
  #items = new Map<K, V>();
  #maxItems: number;
  readonly #dispose?: ((value: V, key: K) => void) | undefined;

  /** Start an empty cache. A negative or fractional capacity raises RangeError. */
  constructor(options: LruCacheOptions<K, V>) {
    if (!Number.isInteger(options.maxItems) || options.maxItems < 0) {
      throw new RangeError("maxItems must be a non-negative integer");
    }
    this.#maxItems = options.maxItems;
    this.#dispose = options.dispose;
  }

  /** Number of stored entries. */
  get size(): number {
    return this.#items.size;
  }
  /** Maximum retained entries. */
  get maxItems(): number {
    return this.#maxItems;
  }
  /** Keys in eviction order, least recently used first. */
  get keys(): K[] {
    return [...this.#items.keys()];
  }

  /** Check membership without changing the order. */
  has(key: K): boolean {
    return this.#items.has(key);
  }

  /** Read an entry and mark it as most recently used. A missing key returns undefined. */
  get(key: K): V | undefined {
    const value = this.#items.get(key);
    if (this.#items.has(key)) {
      this.#items.delete(key);
      this.#items.set(key, value as V);
    }
    return value;
  }

  /**
   * Removes an entry without disposing it and transfers ownership to the caller.
   * @returns The stored value, or `undefined` if the key is absent.
   */
  take(key: K): V | undefined {
    const value = this.#items.get(key);
    this.#items.delete(key);
    return value;
  }

  /** Read without affecting eviction order. A missing key returns undefined. */
  peek(key: K): V | undefined {
    return this.#items.get(key);
  }

  /** A throwing disposer leaves the replacement with the caller. A newer write wins. */
  set(key: K, value: V): void {
    if (this.#items.has(key)) {
      const previous = this.take(key);
      if (previous !== value && this.#dispose) {
        this.#dispose(previous as V, key);
        // A reentrant write has priority over the pending replacement.
        if (this.#items.has(key)) {
          if (this.peek(key) !== value) this.#dispose(value, key);
          return;
        }
      }
    }
    this.#items.set(key, value);
    this.#trim();
  }

  /** Dispose the entry and return whether it was present. */
  delete(key: K): boolean {
    const value = this.#items.get(key);
    if (!this.#items.delete(key)) return false;
    this.#dispose?.(value as V, key);
    return true;
  }

  /** Set a non-negative integer capacity and trim excess entries. */
  resize(maxItems: number): void {
    if (!Number.isInteger(maxItems) || maxItems < 0)
      throw new RangeError("maxItems must be non-negative");
    this.#maxItems = maxItems;
    this.#trim();
  }

  /** Detach the entire batch before disposal. New entries belong to the live cache. */
  clear(): void {
    if (!this.#dispose) {
      this.#items.clear();
      return;
    }
    const entries = this.#items;
    this.#items = new Map();
    let failure: { error: unknown } | undefined;
    for (const [key, value] of entries) {
      try {
        this.#dispose(value, key);
      } catch (error) {
        failure ??= { error };
      }
    }
    if (failure) throw failure.error;
  }

  #trim(): void {
    let failure: { error: unknown } | undefined;
    while (this.#items.size > this.#maxItems) {
      const oldest = this.#items.keys().next();
      if (oldest.done) break;
      try {
        this.delete(oldest.value);
      } catch (error) {
        failure ??= { error };
      }
    }
    if (failure) throw failure.error;
  }
}
