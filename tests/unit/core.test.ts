import { describe, expect, it, vi } from "vitest";
import {
  AnimationCoordinator,
  GenerationGuard,
  LruCache,
  PluginHost,
  ResourceScope,
  Store,
  TypedEventEmitter,
} from "@pixeleafjs/core";

describe("headless core primitives", () => {
  it("emits typed events and unsubscribes", () => {
    const emitter = new TypedEventEmitter<{ change: number }>();
    const listener = vi.fn();
    const off = emitter.on("change", listener);
    emitter.emit("change", 2);
    off();
    emitter.emit("change", 3);
    expect(listener).toHaveBeenCalledOnce();
    expect(listener).toHaveBeenCalledWith(2);
  });

  it("notifies reactive subscribers only on change", () => {
    const store = new Store(1);
    const subscriber = vi.fn();
    store.subscribe(subscriber);
    store.set(1);
    store.set(2);
    expect(subscriber).toHaveBeenCalledWith(2, 1);
  });

  it("evicts least recently used values and disposes resources", () => {
    const dispose = vi.fn();
    const cache = new LruCache<string, number>({ maxItems: 2, dispose });
    cache.set("a", 1);
    cache.set("b", 2);
    cache.get("a");
    cache.set("c", 3);
    expect(cache.keys).toEqual(["a", "c"]);
    expect(dispose).toHaveBeenCalledWith(2, "b");
  });

  it("transfers ownership on take and disposes only entries still owned by the cache", () => {
    const dispose = vi.fn();
    const cache = new LruCache<string, number>({ maxItems: 3, dispose });
    cache.set("a", 0);
    cache.set("b", 1);
    cache.set("c", 2);

    expect(cache.get("a")).toBe(0);
    expect(cache.keys).toEqual(["b", "c", "a"]);
    expect(cache.take("a")).toBe(0);
    expect(cache.take("a")).toBeUndefined();
    expect(cache.keys).toEqual(["b", "c"]);
    expect(dispose).not.toHaveBeenCalled();

    expect(cache.delete("b")).toBe(true);
    expect(cache.delete("b")).toBe(false);
    expect(dispose.mock.calls).toEqual([[1, "b"]]);

    cache.clear();
    cache.clear();
    expect(cache.size).toBe(0);
    expect(dispose.mock.calls).toEqual([
      [1, "b"],
      [2, "c"],
    ]);
  });

  it("disposes in reverse ownership order and aborts", () => {
    const scope = new ResourceScope();
    const order: number[] = [];
    scope.add(() => order.push(1));
    scope.add(() => order.push(2));
    scope.dispose();
    scope.dispose();
    expect(order).toEqual([2, 1]);
    expect(scope.signal.aborted).toBe(true);
  });

  it("rejects stale generations", () => {
    const guard = new GenerationGuard();
    const first = guard.next();
    const second = guard.next();
    expect(guard.isCurrent(first)).toBe(false);
    expect(guard.isCurrent(second)).toBe(true);
  });

  it("runs plugin setup and teardown with compatibility checks", () => {
    const teardown = vi.fn();
    const host = new PluginHost({ value: 1 });
    host.use({ name: "test", apiVersion: "1.2", capabilities: ["feature"], setup: () => teardown });
    expect(host.hasCapability("feature")).toBe(true);
    host.destroy();
    expect(teardown).toHaveBeenCalledOnce();
    expect(() =>
      new PluginHost({}).use({ name: "bad", apiVersion: "2.0", setup: () => undefined }),
    ).toThrow(/incompatible/);
  });

  it("settles a cancelled spring promise and stops further writes", async () => {
    const coordinator = new AnimationCoordinator();
    const update = vi.fn();
    const animation = coordinator.spring({ from: 0, to: 1000, onUpdate: update });
    coordinator.stopAll();
    await expect(animation).resolves.toBeUndefined();
    const calls = update.mock.calls.length;
    await new Promise((resolve) => requestAnimationFrame(resolve));
    expect(update).toHaveBeenCalledTimes(calls);
    coordinator.destroy();
  });
});
