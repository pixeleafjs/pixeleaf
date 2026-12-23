import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { Autoplay, AutoplayUI, type AutoplayOptions } from "@pixeleafjs/autoplay";
import { PageView, type PageViewOptions } from "@pixeleafjs/page-view";
import { ZoomView } from "@pixeleafjs/zoom-view";

const galleries: PageView[] = [];

beforeEach(() => {
  vi.useFakeTimers();
  vi.stubGlobal("matchMedia", () => ({
    matches: false,
    addEventListener() {},
    removeEventListener() {},
  }));
});

afterEach(() => {
  for (const gallery of galleries.splice(0)) gallery.destroy();
  vi.useRealTimers();
  vi.unstubAllGlobals();
  document.body.replaceChildren();
});

async function create(options: AutoplayOptions = {}, page: Partial<PageViewOptions> = {}) {
  const autoplay = Autoplay.create({ interval: 500, ...options });
  const gallery = new PageView({
    slideCount: 3,
    preload: 0,
    viewportElement: document.createElement("div"),
    transition: "instant",
    slideRenderer: () => document.createElement("div"),
    plugins: [autoplay],
    ...page,
  });
  document.body.append(gallery.element);
  galleries.push(gallery);
  await vi.advanceTimersByTimeAsync(0);
  autoplay.play();
  return { autoplay, gallery };
}

it("keeps the visible and accessible pause action during suspension", async () => {
  const { autoplay } = await create();
  const ui = new AutoplayUI({ autoplay, container: document.body, pauseLabel: "Pause now" });
  autoplay.suspend("visibility");
  expect.soft(ui.button.textContent).toContain("Pause");
  expect.soft(ui.button.getAttribute("aria-label")).toBe("Pause now");
  expect(ui.button.getAttribute("aria-pressed")).toBe("true");
  ui.button.click();
  expect(autoplay.state.value.paused).toBe(true);
  expect(ui.button.textContent).toContain("Play");
  ui.destroy();
  ui.button.click();
  expect(autoplay.state.value.paused).toBe(true);
});

it("clears the zoom reason when switching to plain HTML", async () => {
  const zoom = new ZoomView({
    content: { type: "test", mount: () => document.createElement("img"), destroy: vi.fn() },
  });
  const { autoplay, gallery } = await create(
    {},
    {
      slideRenderer: ({ index }) => (index === 0 ? zoom : document.createElement("div")),
    },
  );
  zoom.zoomTo(2);
  expect(autoplay.state.value.reasons).toContain("zoom");
  gallery.next();
  await vi.advanceTimersByTimeAsync(0);
  expect(autoplay.state.value.reasons).toEqual([]);
  await vi.advanceTimersByTimeAsync(500);
  expect(gallery.currIndex).toBe(2);
});

it("resumes after a deadline expires mid-transition with interaction pause disabled", async () => {
  let finish!: () => void;
  const getInterval = vi.fn(() => 500);
  const { autoplay, gallery } = await create(
    { pauseOnInteraction: false, getInterval },
    {
      transition: ({ to }) => {
        if (to.index !== 1) return;
        return new Promise<void>((resolve) => {
          finish = resolve;
        });
      },
    },
  );
  gallery.next();
  await vi.advanceTimersByTimeAsync(600);
  expect(gallery.isMoving).toBe(true);
  expect(gallery.currIndex).toBe(1);
  finish();
  await vi.advanceTimersByTimeAsync(0);
  expect(autoplay.state.value.reasons).toEqual([]);
  expect(getInterval).toHaveBeenCalledTimes(2);
  await vi.advanceTimersByTimeAsync(500);
  expect(gallery.currIndex).toBe(2);
});

it("isolates native video events to their owning slide", async () => {
  const videos = [document.createElement("video"), document.createElement("video")];
  const { autoplay, gallery } = await create(
    {},
    {
      preload: 1,
      slideRenderer: ({ index }) => videos[index] ?? document.createElement("div"),
    },
  );
  videos[1]?.dispatchEvent(new Event("play"));
  expect.soft(autoplay.state.value.suspended).toBe(false);
  videos[0]?.dispatchEvent(new Event("play"));
  expect(autoplay.state.value.suspended).toBe(true);
  videos[1]?.dispatchEvent(new Event("ended"));
  expect.soft(autoplay.state.value.suspended).toBe(true);
  gallery.next();
  await vi.advanceTimersByTimeAsync(0);
  expect(autoplay.state.value.reasons).toEqual([]);
});

it("stops and reports resolver failure on automatic resumption", async () => {
  const getInterval = vi.fn(() => 500);
  const { autoplay } = await create({ getInterval });
  const error = vi.fn();
  autoplay.on("error", error);
  autoplay.suspend();
  getInterval.mockImplementation(() => {
    throw new Error("failed");
  });
  autoplay.unsuspend();
  expect(error).toHaveBeenCalledOnce();
  expect(autoplay.isPlaying).toBe(false);
  expect(vi.getTimerCount()).toBe(0);
});

it("prevents a deadline subscriber's pause from advancing the slide", async () => {
  const { autoplay, gallery } = await create();
  autoplay.subscribe(({ progress, playing }) => {
    if (playing && progress === 1) autoplay.pause();
  });
  await vi.advanceTimersByTimeAsync(550);
  expect(gallery.currIndex).toBe(0);
  expect(autoplay.state.value.paused).toBe(true);
});

it("ignores captured events and commands after direct plugin destruction", async () => {
  const { autoplay, gallery } = await create();
  autoplay.destroy();
  gallery.element.dispatchEvent(new Event("play"));
  autoplay.suspend("late");
  expect(autoplay.state.value.reasons).toEqual([]);
  expect(vi.getTimerCount()).toBe(0);
});

it("does not schedule or publish after destruction inside the resolver", async () => {
  const getInterval = vi.fn(() => 500);
  const { autoplay } = await create({ getInterval });
  getInterval.mockImplementation(() => {
    autoplay.destroy();
    return 800;
  });
  autoplay.configure({ interval: 800 });
  expect(autoplay.state.value.duration).toBe(0);
  expect(vi.getTimerCount()).toBe(0);
});

it("releases a timer when a repeated direct play fails", async () => {
  const getInterval = vi.fn(() => 500);
  const { autoplay } = await create({ getInterval });
  getInterval.mockImplementation(() => {
    throw new Error("failed");
  });
  expect(() => autoplay.play()).toThrow("failed");
  expect(autoplay.isPlaying).toBe(false);
  expect(vi.getTimerCount()).toBe(0);
});

it("does not skip a slow manual destination when its old deadline expires", async () => {
  let finish!: (element: HTMLElement) => void;
  const { gallery } = await create(
    {},
    {
      slideRenderer: ({ index }) =>
        index === 1
          ? new Promise<HTMLElement>((resolve) => {
              finish = resolve;
            })
          : document.createElement("div"),
    },
  );
  gallery.next();
  await vi.advanceTimersByTimeAsync(800);
  expect(gallery.currIndex).toBe(1);
  finish(document.createElement("div"));
  await vi.advanceTimersByTimeAsync(499);
  expect(gallery.currSlide?.index).toBe(1);
  await vi.advanceTimersByTimeAsync(1);
  expect(gallery.currIndex).toBe(2);
});

it("keeps correct when an earlier state subscriber pauses at the deadline", async () => {
  const { autoplay } = await create();
  autoplay.subscribe(({ progress, playing }) => {
    if (playing && progress === 1) autoplay.pause();
  });
  const ui = new AutoplayUI({ autoplay, container: document.body });
  const seen: boolean[] = [];
  autoplay.on("statechange", ({ playing }) => seen.push(playing));
  await vi.advanceTimersByTimeAsync(510);
  expect(autoplay.isPlaying).toBe(false);
  expect.soft(ui.button.textContent).toContain("Play");
  expect(seen.at(-1)).toBe(false);
  ui.destroy();
});

it("rolls back a failed initial button render including its subscription", async () => {
  const { autoplay } = await create();
  const renderButton = vi.fn().mockImplementationOnce(() => {
    throw new Error("bad button");
  });
  expect(() => new AutoplayUI({ autoplay, container: document.body, renderButton })).toThrow(
    "bad button",
  );
  expect.soft(document.querySelector(".pl-autoplay")).toBeNull();
  autoplay.pause();
  expect(renderButton).toHaveBeenCalledOnce();
});

it("stops a detached UI receiving a pending state snapshot", async () => {
  const { autoplay } = await create();
  const off = autoplay.subscribe(() => ui.destroy());
  const renderButton = vi.fn();
  const ui = new AutoplayUI({ autoplay, container: document.body, renderButton });
  autoplay.pause();
  off();
  expect(renderButton).toHaveBeenCalledOnce();
});

it.each(["statechange", "subscriber"])(
  "preserves scheduling after a throwing %s",
  async (source) => {
    const { autoplay, gallery } = await create();
    const failure = new Error("progress");
    const report = vi.spyOn(console, "error").mockImplementation(() => undefined);
    try {
      const fail = (): void => {
        throw failure;
      };
      const off =
        source === "statechange" ? autoplay.on("statechange", fail) : autoplay.subscribe(fail);
      await vi.advanceTimersByTimeAsync(100);
      off();
      expect(report).toHaveBeenCalledExactlyOnceWith(expect.any(String), failure);
      await vi.advanceTimersByTimeAsync(400);
      expect(gallery.currSlide?.index).toBe(1);
      expect(autoplay.isPlaying).toBe(true);
      await vi.advanceTimersByTimeAsync(500);
      expect(gallery.currSlide?.index).toBe(2);
    } finally {
      report.mockRestore();
    }
  },
);
it("rewinds before considering the close action when looping", async () => {
  const close = vi.fn();
  const { gallery, autoplay } = await create(
    { loop: true, endAction: "close", close },
    { initialIndex: 2 },
  );
  await vi.advanceTimersByTimeAsync(501);
  expect(gallery.currIndex).toBe(0);
  expect(autoplay.isPlaying).toBe(true);
  expect(close).not.toHaveBeenCalled();
});
