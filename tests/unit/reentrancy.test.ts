import { describe, expect, it, vi } from "vitest";
import { FilterRegistry, LruCache, Store, TypedEventEmitter } from "@pixeleafjs/core";

describe("cache ownership", () => {
  it.each(["clear", "replace"])("detaches before %s calls the disposer", (operation) => {
    const calls: number[] = [];
    const cache = new LruCache<string, number>({
      maxItems: 1,
      dispose(value, key) {
        calls.push(value);
        cache.delete(key);
      },
    });
    cache.set("a", 1);
    if (operation === "clear") cache.clear();
    else cache.set("a", 2);
    expect(calls).toEqual([1]);
    expect(cache.peek("a")).toBe(operation === "clear" ? undefined : 2);
  });

  it("clears the original entries and keeps writes made during disposal", () => {
    const calls: number[] = [];
    const cache = new LruCache<string, number>({
      maxItems: 2,
      dispose(value) {
        calls.push(value);
        if (value === 1) {
          cache.set("b", 3);
          cache.set("c", 4);
        }
      },
    });
    cache.set("a", 1);
    cache.set("b", 2);
    cache.clear();
    expect(calls).toEqual([1, 2]);
    expect(cache.keys).toEqual(["b", "c"]);
    expect(cache.take("b")).toBe(3);
    cache.resize(0);
    cache.set("d", 5);
    expect(calls).toEqual([1, 2, 4, 5]);
  });

  it("keeps a newer same-key write and releases the superseded replacement", () => {
    const calls: number[] = [];
    const cache = new LruCache<string, number>({
      maxItems: 1,
      dispose(value) {
        calls.push(value);
        if (calls.length === 1) cache.set("a", 3);
      },
    });
    cache.set("a", 1);
    cache.set("a", 2);
    expect(cache.get("a")).toBe(3);
    expect(calls).toEqual([1, 2]);
  });

  it.each(["clear", "resize"])("finishes %s before reporting the first failure", (operation) => {
    const calls: number[] = [];
    const cache = new LruCache<string, number>({
      maxItems: 3,
      dispose(value) {
        calls.push(value);
        if (value === 1) throw Error("first");
      },
    });
    cache.set("a", 1);
    cache.set("b", 2);
    cache.set("c", 3);
    expect(() => (operation === "clear" ? cache.clear() : cache.resize(0))).toThrow("first");
    expect(cache.size).toBe(0);
    cache.clear();
    expect(calls).toEqual([1, 2, 3]);
  });

  it("leaves a failed replacement with the caller and never retries disposal", () => {
    const dispose = vi.fn(() => {
      throw Error("dispose");
    });
    const cache = new LruCache<string, number>({ maxItems: 1, dispose });
    cache.set("a", 1);
    expect(() => cache.set("a", 2)).toThrow("dispose");
    expect(cache.has("a")).toBe(false);
    cache.clear();
    expect(dispose).toHaveBeenCalledOnce();
  });
});

describe("one-shot listeners", () => {
  it("consumes once in the nested snapshot and preserves regular listener order", () => {
    const emitter = new TypedEventEmitter<{ change: number }>();
    const calls: number[] = [];
    emitter.on("change", (value) => {
      calls.push(value);
      if (value === 1) emitter.emit("change", 2);
    });
    emitter.once("change", (value) => calls.push(value * 10));
    emitter.on("change", (value) => calls.push(-value));
    emitter.emit("change", 1);
    expect(calls).toEqual([1, 2, 20, -2, -1]);
    expect(emitter.listenerCount("change")).toBe(2);
  });

  it("allows cancellation and consumes before calling a throwing listener", () => {
    const emitter = new TypedEventEmitter<{ change: number }>();
    const cancelled = vi.fn();
    const off = emitter.once("change", cancelled);
    off();
    off();
    const listener = vi.fn(() => {
      emitter.emit("change", 2);
      throw Error("listener");
    });
    emitter.once("change", listener);
    expect(() => emitter.emit("change", 1)).toThrow("listener");
    emitter.emit("change", 3);
    expect(listener).toHaveBeenCalledOnce();
    expect(cancelled).not.toHaveBeenCalled();
    expect(emitter.listenerCount("change")).toBe(0);
  });
});

it("removing a filter twice cannot unsubscribe another registration of the same function", () => {
  const registry = new FilterRegistry<{ step: (value: number, amount: number) => number }>();
  const step = (value: number, amount: number): number => value + amount;
  const off = registry.add("step", step);
  registry.add("step", step);
  off();
  off();
  expect(registry.apply("step", 1, 2)).toBe(3);
});

it("a filter that removes itself does not skip the next registered callback", () => {
  const registry = new FilterRegistry<{ step: (value: number, amount: number) => number }>();
  const off = registry.add("step", (value, amount) => {
    off();
    return value + amount;
  });
  registry.add("step", (value, amount) => value * amount);
  expect(registry.apply("step", 1, 2)).toBe(6);
  expect(registry.apply("step", 1, 2)).toBe(2);
});

it("a stale listener disposer cannot cancel a later registration", () => {
  const events = new TypedEventEmitter<{ change: number }>();
  const listener = vi.fn();
  const off = events.on("change", listener);
  off();
  events.on("change", listener);
  events.on("change", listener);
  off();
  events.emit("change", 1);
  expect(listener).toHaveBeenCalledExactlyOnceWith(1);
});

it("a stale store disposer cannot cancel a later subscription", () => {
  const store = new Store(0);
  const listener = vi.fn();
  const off = store.subscribe(listener);
  off();
  store.subscribe(listener);
  store.subscribe(listener);
  off();
  store.set(1);
  expect(listener).toHaveBeenCalledExactlyOnceWith(1, 0);
});

it("failed immediate setup leaves a reentrant replacement subscription intact", () => {
  const store = new Store(0);
  const listener = vi.fn((value: number) => {
    if (value === 0) {
      store.clear();
      store.subscribe(listener);
      throw Error("setup");
    }
  });
  expect(() => store.subscribe(listener, { immediate: true })).toThrow("setup");
  store.set(1);
  expect(listener).toHaveBeenLastCalledWith(1, 0);
});
