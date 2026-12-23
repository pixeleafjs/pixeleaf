import type { Disposer, SlideId } from "./types.js";

/**
 * Receives the current and previous values of a store.
 * @typeParam T - Type shared by the new and previous snapshots.
 */
export type Subscriber<T> = (value: T, previous: T) => void;

/**
 * Synchronously publishes value changes. Release each subscription with its disposer.
 * @typeParam T - Stored snapshot type.
 */
export class Store<T> {
  #value: T;
  readonly #subscribers = new Map<Subscriber<T>, Disposer>();

  /** Use the supplied value as the initial synchronous snapshot. */
  constructor(value: T) {
    this.#value = value;
  }
  /** Most recently committed value, available during subscriber callbacks. */
  get value(): T {
    return this.#value;
  }

  /**
   * Publish synchronously unless Object.is considers the values equal. Subscriber errors
   * propagate.
   */
  set(value: T): void {
    if (Object.is(value, this.#value)) return;
    const previous = this.#value;
    this.#value = value;
    for (const subscriber of [...this.#subscribers.keys()]) subscriber(value, previous);
  }

  /** Transform the current value and publish the result. */
  update(updater: (value: T) => T): void {
    this.set(updater(this.#value));
  }

  /**
   * Observe current and previous values until disposal. Immediate delivery rolls back
   * registration on failure.
   * @returns A disposer for this subscriber identity.
   */
  subscribe(
    subscriber: Subscriber<T>,
    options: {
      /** Deliver the current value during registration. Defaults to false. */
      immediate?: boolean;
    } = {},
  ): Disposer {
    const existing = this.#subscribers.get(subscriber);
    const dispose: Disposer =
      existing ??
      (() => {
        if (this.#subscribers.get(subscriber) === dispose) this.#subscribers.delete(subscriber);
      });
    this.#subscribers.set(subscriber, dispose);
    if (options.immediate) {
      try {
        subscriber(this.#value, this.#value);
      } catch (error) {
        if (!existing) dispose();
        throw error;
      }
    }
    return dispose;
  }

  /** Remove all subscriptions and retain the current value. */
  clear(): void {
    this.#subscribers.clear();
  }
}

/** Persisted zoom, pan, playback and selection for a slide. */
export interface SlideState {
  /** Current scale relative to intrinsic dimensions. */
  zoom: number;
  /** Offset from the centered position. */
  pan: {
    /** Horizontal offset from the center in CSS pixels. */
    x: number;
    /** Vertical offset from the center in CSS pixels. */
    y: number;
  };
  /** Playback state. */
  playing: boolean;
  /** Whether the slide is selected. */
  selected: boolean;
  /** Application-specific state stored with this slide identity. */
  [key: string]: unknown;
}

const defaultSlideState = (): SlideState => ({
  zoom: 1,
  pan: { x: 0, y: 0 },
  playing: false,
  selected: false,
});

/** Looks up independent stores by stable slide ID. */
export class SlideStateStore {
  readonly #states = new Map<SlideId, Store<SlideState>>();

  /** Return the state store for this ID, creating it if needed. */
  get(id: SlideId): Store<SlideState> {
    let state = this.#states.get(id);
    if (!state) {
      state = new Store(defaultSlideState());
      this.#states.set(id, state);
    }
    return state;
  }

  /** Remove the stored entry. */
  delete(id: SlideId): void {
    this.#states.get(id)?.clear();
    this.#states.delete(id);
  }

  /** Remove all registered entries. */
  clear(): void {
    for (const state of this.#states.values()) state.clear();
    this.#states.clear();
  }
}
