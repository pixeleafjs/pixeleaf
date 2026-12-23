import { afterEach, expect, it, vi } from "vitest";
import { HistoryPlugin, type HistoryPluginOptions } from "@pixeleafjs/history";
import { PageView, type PageViewOptions } from "@pixeleafjs/page-view";

const galleries: PageView[] = [];

function create(
  options: HistoryPluginOptions = {},
  overrides: Partial<PageViewOptions> = {},
): PageView {
  const view = new PageView({
    slideCount: 3,
    preload: 0,
    transition: "instant",
    viewportElement: document.createElement("div"),
    slideRenderer: () => document.createElement("div"),
    plugins: [HistoryPlugin.create({ strategy: "query", getIndexById: Number, ...options })],
    ...overrides,
  });
  galleries.push(view);
  return view;
}

function pop(url: string): void {
  history.replaceState({ other: "kept" }, "", url);
  window.dispatchEvent(new PopStateEvent("popstate"));
}

function settle(): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, 0));
}

afterEach(() => {
  for (const gallery of galleries.splice(0)) gallery.destroy();
  history.replaceState({}, "", "/");
  vi.restoreAllMocks();
});

it("manual navigation supersedes a resolver ignoring abort", async () => {
  let finish!: (index: number) => void;
  let active: AbortSignal | undefined;
  const gallery = create({
    getIndexById: (_, signal) => {
      active = signal;
      return new Promise<number>((resolve) => {
        finish = resolve;
      });
    },
  });
  await settle();
  pop("/?slide=1");
  gallery.goTo(2);
  await settle();
  expect.soft(active?.aborted).toBe(true);
  finish(1);
  await settle();
  expect(gallery.currSlide?.id).toBe(2);
  expect(location.search).toBe("?slide=2");
  expect(history.state).toHaveProperty("other", "kept");
});

it("contains a rejected resolver and recovers on the next traversal", async () => {
  const report = vi.spyOn(console, "error").mockImplementation(() => undefined);
  const gallery = create({
    getIndexById: (id) => (id === "bad" ? Promise.reject(new Error("lookup")) : 1),
  });
  pop("/?slide=bad");
  await settle();
  expect.soft(report).toHaveBeenCalledOnce();
  expect(gallery.currIndex).toBe(0);
  pop("/?slide=1");
  await settle();
  expect(gallery.currSlide?.id).toBe(1);
});

it("keeps a pending restore when a later beforechange listener vetoes manual navigation", async () => {
  let finish!: (index: number) => void;
  const gallery = create({
    getIndexById: () =>
      new Promise<number>((resolve) => {
        finish = resolve;
      }),
  });
  await settle();
  pop("/?slide=1");
  gallery.once("beforechange", (action) => action.preventDefault());
  expect(gallery.goTo(2)).toBe(false);
  finish(1);
  await settle();
  expect(gallery.currIndex).toBe(1);
  expect(location.search).toBe("?slide=1");
});

it("does not commit a vetoed request when a collection edit later hits the same index", async () => {
  const gallery = create();
  await settle();
  gallery.once("beforechange", (action) => action.preventDefault());
  expect(gallery.next()).toBe(false);
  gallery.replaceSlides({ start: 0, ids: ["new"] });
  await settle();
  expect(gallery.currIndex).toBe(1);
  expect(location.search).toBe("");
});

it("deduplicates popstate and hashchange for the same traversal", async () => {
  const resolve = vi.fn(Number);
  const gallery = create({ strategy: "hash", getIndexById: resolve });
  await settle();
  pop("/#slide=1");
  window.dispatchEvent(new HashChangeEvent("hashchange", { newURL: location.href }));
  await settle();
  expect(gallery.currIndex).toBe(1);
  expect(resolve).toHaveBeenCalledOnce();
});

it("restores an entry after the original gallery has been destroyed", async () => {
  const previous = create();
  await settle();
  previous.next();
  await settle();
  previous.destroy();
  const next = create();
  await settle();
  expect(next.currSlide?.id).toBe(1);
});

it("cancels a pending resolution on destroy without reporting a late rejection", async () => {
  const report = vi.spyOn(console, "error").mockImplementation(() => undefined);
  let reject!: (error: Error) => void;
  const gallery = create({
    getIndexById: () =>
      new Promise<number>((_, fail) => {
        reject = fail;
      }),
  });
  pop("/?slide=1");
  gallery.destroy();
  reject(new Error("late"));
  await settle();
  expect(report).not.toHaveBeenCalled();
  expect(gallery.currIndex).toBe(0);
});

it("rejects fractional and non-finite indices before emitting navigation events", async () => {
  const gallery = create();
  await settle();
  const before = vi.fn();
  gallery.on("beforechange", before);
  for (const index of [1.5, NaN, Infinity, -Infinity]) expect(gallery.goTo(index)).toBe(false);
  expect(before).not.toHaveBeenCalled();
  expect(gallery.currIndex).toBe(0);
});

it("validates preload and initial index even on an empty collection", () => {
  // A nonempty collection could hang the old unbounded loop for Infinity.
  for (const preload of [-1, 0.5, NaN, Infinity]) {
    expect(() => create({}, { slideCount: 0, preload })).toThrow(RangeError);
  }
  expect(() => create({}, { slideCount: 0, preload: [1, -2] })).toThrow(RangeError);
  expect(() => create({}, { initialIndex: 0.5 })).toThrow(RangeError);
});

it("commits manual navigation reentered from a history beforechange listener", async () => {
  const gallery = create();
  await settle();
  gallery.once("beforechange", () => gallery.goTo(2));
  pop("/?slide=1");
  await settle();
  expect(gallery.currIndex).toBe(2);
  expect(location.search).toBe("?slide=2");
});

it("does not claim a live gallery's history entry", async () => {
  const first = create();
  await settle();
  first.next();
  await settle();
  const second = create();
  await settle();
  expect(first.currIndex).toBe(1);
  expect(second.currIndex).toBe(0);
});

it("bounds redundant preload iterations by collection size", async () => {
  const gallery = create({}, { preload: Number.MAX_SAFE_INTEGER, loop: true });
  await settle();
  expect(gallery.diagnostics.mountedSlides).toBe(3);
});

it.each([0, 3])(
  "writes the accepted stable ID after an edit at %i during rendering",
  async (start) => {
    const completions: Array<() => void> = [];
    const gallery = create(
      {},
      {
        getSlideId: (index) => "item-" + String(index),
        slideRenderer: ({ id }) =>
          id === "item-2"
            ? new Promise<HTMLElement>((resolve) =>
                completions.push(() => resolve(document.createElement("div"))),
              )
            : document.createElement("div"),
      },
    );
    await settle();
    gallery.goTo(1);
    await settle();
    expect(location.search).toBe("?slide=item-1");
    gallery.goTo(2);
    gallery.replaceSlides({ start, ids: ["extra"] });
    for (const finish of completions.reverse()) finish();
    await settle();
    expect(gallery.currSlide?.id).toBe("item-2");
    expect(location.search).toBe("?slide=item-2");
  },
);

it("does not transfer a pending URL write to a replacement at the same index", async () => {
  const gallery = create(
    {},
    {
      slideRenderer: ({ id }) =>
        id === 2 ? new Promise<HTMLElement>(() => undefined) : document.createElement("div"),
    },
  );
  await settle();
  gallery.goTo(2);
  gallery.replaceSlides({ start: 2, deleteCount: 1, ids: ["other"] });
  await settle();
  expect(gallery.currSlide?.id).toBe("other");
  expect(location.search).toBe("");
});
it("cancels the active lookup and removes host subscriptions together", async () => {
  const lookup = vi.fn<(id: string, signal: AbortSignal) => Promise<number>>(
    () => new Promise<number>(() => undefined),
  );
  const gallery = create({ getIndexById: lookup });
  await settle();
  pop("?slide=1");
  const last = lookup.mock.calls.at(-1)?.[1];
  expect(last?.aborted).toBe(false);
  gallery.plugins.destroy();
  expect(last?.aborted).toBe(true);
  expect(gallery.listenerCount("navigationstart")).toBe(0);
  const calls = lookup.mock.calls.length;
  pop("?slide=2");
  expect(lookup).toHaveBeenCalledTimes(calls);
});
it("ignores a malformed foreign ownership record", async () => {
  const ownerMatcher: unknown = expect.any(String);
  history.replaceState({ pixeleafHistory: { slide: 42 }, other: "kept" }, "", "?slide=2");
  const gallery = create();
  await settle();
  expect(gallery.currIndex).toBe(2);
  gallery.prev();
  await settle();
  expect(history.state).toMatchObject({
    other: "kept",
    pixeleafHistory: { slide: ownerMatcher },
  });
});
