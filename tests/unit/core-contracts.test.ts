import { afterEach, describe, expect, it, vi } from "vitest";
import {
  AbortableResolver,
  FilterRegistry,
  ImageContent,
  LruCache,
  PluginHost,
  ResourceScope,
  Store,
  type Filter,
  type Plugin,
} from "@pixeleafjs/core";
import { PageView } from "@pixeleafjs/page-view";
import { ZoomView } from "@pixeleafjs/zoom-view";

afterEach(() => {
  vi.restoreAllMocks();
  vi.useRealTimers();
  vi.unstubAllGlobals();
});

describe("plugin installation", () => {
  it("publishes only successful plugins and allows a retry", () => {
    const host = new PluginHost({});
    const plugin = {
      name: "test",
      capabilities: ["test"],
      setup() {
        throw new Error("setup");
      },
    };
    expect(() => host.use(plugin)).toThrow("setup");
    expect.soft(host.names).toEqual([]);
    expect.soft(host.hasCapability("test")).toBe(false);
    host.use({ ...plugin, setup: () => undefined });
    expect(host.names).toEqual(["test"]);
    host.destroy();
    expect(() => host.use(plugin)).toThrow(/destroy/i);
  });

  it("aborts only the failed installation's listeners", () => {
    const button = document.createElement("button");
    const host = new PluginHost(button);
    const stable = vi.fn();
    const failed = vi.fn();
    host.use({
      name: "stable",
      setup: ({ signal }) => button.addEventListener("click", stable, { signal }),
    });
    expect(() =>
      host.use({
        name: "bad",
        setup({ signal }) {
          button.addEventListener("click", failed, { signal });
          throw new Error("setup");
        },
      }),
    ).toThrow("setup");
    button.click();
    expect(stable).toHaveBeenCalledOnce();
    expect(failed).not.toHaveBeenCalled();
    host.destroy();
    button.click();
    expect(stable).toHaveBeenCalledOnce();
  });

  it("reserves a name without publishing it and handles destroy inside setup", () => {
    const host = new PluginHost({});
    const teardown = vi.fn();
    const plugin: Plugin = {
      name: "self",
      setup({ signal }) {
        expect(host.names).toEqual([]);
        expect(() => host.use(plugin)).toThrow(/already/);
        host.destroy();
        expect(signal.aborted).toBe(true);
        return teardown;
      },
    };
    host.use(plugin);
    host.destroy();
    expect(host.names).toEqual([]);
    expect(teardown).toHaveBeenCalledOnce();
  });

  it("rolls back earlier plugins when a view constructor fails", () => {
    const teardown = vi.fn();
    const plugins = [
      { name: "first", setup: () => teardown },
      {
        name: "last",
        setup() {
          throw new Error("setup");
        },
      },
    ];
    expect(
      () =>
        new PageView({
          viewportElement: document.createElement("div"),
          slideCount: 0,
          slideRenderer: () => document.createElement("div"),
          plugins,
        }),
    ).toThrow("setup");
    const destroy = vi.fn();
    expect(
      () =>
        new ZoomView({
          content: { type: "test", mount: () => document.createElement("div"), destroy },
          plugins,
        }),
    ).toThrow("setup");
    expect(teardown).toHaveBeenCalledTimes(2);
    expect(destroy).toHaveBeenCalledOnce();
  });
});

it("retains the value and context of each named filter", () => {
  const filters = new FilterRegistry<{
    caption: Filter<string, { id: number }>;
    count: Filter<number, boolean>;
  }>();
  const off = filters.add("caption", (value, context) => value + String(context.id));
  const result: string = filters.apply("caption", "image", { id: 5 });
  expect(result).toBe("image5");
  off();
  expect(filters.apply("caption", "image", { id: 2 })).toBe("image");
  filters.add("count", (value, enabled) => (enabled ? value + 1 : value));
  expect(filters.apply("count", 3, true)).toBe(4);
  function invalidCalls(): void {
    // @ts-expect-error a caption requires an object context
    filters.apply("caption", "image", true);
    // @ts-expect-error the count filter must preserve numbers
    filters.add("count", () => "wrong");
  }
  expect(invalidCalls).toBeTypeOf("function");
});

it("forgets completed timeouts, including when a callback disposes the scope", () => {
  vi.useFakeTimers();
  const scope = new ResourceScope();
  const clear = vi.spyOn(globalThis, "clearTimeout");
  scope.timeout(() => scope.dispose(), 10);
  scope.timeout(vi.fn(), 20);
  vi.advanceTimersByTime(10);
  expect(clear).toHaveBeenCalledOnce();
  expect(vi.getTimerCount()).toBe(0);
});

it("reports a faulty disposer while still releasing older resources", () => {
  const report = vi.spyOn(console, "error").mockImplementation(() => undefined);
  const scope = new ResourceScope();
  const release = vi.fn();
  scope.add(release);
  scope.add(() => {
    throw new Error("failed cleanup");
  });
  scope.dispose();
  expect(release).toHaveBeenCalledOnce();
  expect(report).toHaveBeenCalledOnce();
});

it("handles an undefined LRU value and an undefined oldest key", () => {
  const dispose = vi.fn();
  const cache = new LruCache<string | undefined, number | undefined>({ maxItems: 1, dispose });
  cache.set("a", undefined);
  expect(cache.delete("a")).toBe(true);
  expect(dispose).toHaveBeenCalledWith(undefined, "a");
  cache.set(undefined, 2);
  cache.set("b", 3);
  expect(cache.keys).toEqual(["b"]);
});

it("does not abort a completed resolution on the next request", async () => {
  const abort = vi.fn();
  const resolver = new AbortableResolver(({ signal }) => signal.addEventListener("abort", abort));
  const context = {
    id: 1,
    index: 1,
    priority: "current" as const,
    viewportSize: { width: 10, height: 10 },
  };
  await resolver.resolve(context);
  await resolver.resolve(context);
  resolver.abort();
  expect(abort).not.toHaveBeenCalled();
});

function load(image: ImageContent) {
  return image.mount({
    signal: new AbortController().signal,
    container: document.createElement("div"),
    viewportSize: { width: 800, height: 600 },
  });
}

it("settles an image load on standalone destroy even without an external abort", async () => {
  vi.spyOn(HTMLImageElement.prototype, "complete", "get").mockReturnValue(false);
  const image = new ImageContent({ src: "slow.jpg" });
  const result = load(image);
  const element = image.element;
  image.destroy();
  element?.dispatchEvent(new Event("error"));
  await expect(result).rejects.toMatchObject({ name: "AbortError" });
});

it.each(["absent", "reduced", "active"])("owns image reveal with %s animation", async (mode) => {
  vi.spyOn(HTMLImageElement.prototype, "complete", "get").mockReturnValue(true);
  vi.stubGlobal("matchMedia", () => ({ matches: mode === "reduced" }));
  const image = new ImageContent({ src: "a" }, { imageRevealMode: "fade" });
  const cancel = vi.fn();
  const animate = vi.fn(() => ({ cancel, finished: new Promise(() => undefined) }));
  Object.defineProperty(HTMLImageElement.prototype, "animate", {
    configurable: true,
    value: mode === "absent" ? undefined : animate,
  });
  try {
    await load(image);
    image.destroy();
    expect(animate).toHaveBeenCalledTimes(mode === "active" ? 1 : 0);
    expect(cancel).toHaveBeenCalledTimes(mode === "active" ? 1 : 0);
  } finally {
    Reflect.deleteProperty(HTMLImageElement.prototype, "animate");
  }
});

it("rolls back a newly registered subscriber if the immediate call throws", () => {
  const store = new Store(0);
  const listener = vi.fn(() => {
    throw new Error("setup");
  });
  expect(() => store.subscribe(listener, { immediate: true })).toThrow("setup");
  expect(() => store.set(1)).not.toThrow();
  expect(listener).toHaveBeenCalledOnce();
});

it("removes a loading preview immediately when the parent aborts", async () => {
  vi.spyOn(HTMLImageElement.prototype, "complete", "get").mockReturnValue(false);
  const content = new ImageContent({ src: "large.jpg", placeholderSrc: "preview.jpg" });
  const container = document.createElement("figure");
  const controller = new AbortController();
  const result = content.mount({
    container,
    signal: controller.signal,
    viewportSize: { width: 40, height: 30 },
  });
  const placeholder = container.querySelector("img");
  expect(placeholder).not.toBeNull();
  controller.abort();
  await expect(result).rejects.toMatchObject({ name: "AbortError" });
  expect.soft(container.childElementCount).toBe(0);
  expect.soft(container.dataset.pixeleafImageLoading).toBeUndefined();
  expect(placeholder?.hasAttribute("src")).toBe(false);
  content.destroy();
});

it("restores the parent loading marker when a preview goes away", async () => {
  vi.spyOn(HTMLImageElement.prototype, "complete", "get").mockReturnValue(false);
  const container = document.createElement("figure");
  container.dataset.pixeleafImageLoading = "parent";
  const content = new ImageContent({ src: "large.jpg", placeholderSrc: "preview.jpg" });
  const result = content.mount({
    container,
    signal: new AbortController().signal,
    viewportSize: { width: 40, height: 30 },
  });
  content.destroy();
  await expect(result).rejects.toMatchObject({ name: "AbortError" });
  expect(container.dataset.pixeleafImageLoading).toBe("parent");
});
