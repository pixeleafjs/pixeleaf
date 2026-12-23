import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { Autoplay, AutoplayUI, type AutoplayOptions } from "@pixeleafjs/autoplay";
import { ClassicUI } from "@pixeleafjs/preset-classic";
import { PageView } from "@pixeleafjs/page-view";

const galleries: PageView[] = [];

function viewport(): HTMLElement {
  const element = document.createElement("div");
  element.getBoundingClientRect = () => ({
    x: 0,
    y: 0,
    left: 0,
    top: 0,
    right: 800,
    bottom: 600,
    width: 800,
    height: 600,
    toJSON: () => ({}),
  });
  document.body.append(element);
  return element;
}

function create(
  options: AutoplayOptions = {},
  count = 3,
): { gallery: PageView; autoplay: Autoplay } {
  const autoplay = Autoplay.create({ interval: 1_000, updateInterval: 100, ...options });
  const gallery = new PageView({
    viewportElement: viewport(),
    slideCount: count,
    preload: 0,
    transition: "instant",
    getSlideId: (index) => `slide-${index}`,
    slideRenderer: ({ index }) => Object.assign(document.createElement("div"), { data: { index } }),
    plugins: [autoplay],
  });
  galleries.push(gallery);
  return { gallery, autoplay };
}

async function settle(): Promise<void> {
  await Promise.resolve();
  await Promise.resolve();
  await vi.advanceTimersByTimeAsync(0);
}

async function advance(milliseconds: number): Promise<void> {
  await vi.advanceTimersByTimeAsync(milliseconds);
  await settle();
}

beforeEach(() => {
  vi.useFakeTimers();
  vi.stubGlobal("matchMedia", () => ({
    matches: false,
    addEventListener() {},
    removeEventListener() {},
  }));
});

afterEach(() => {
  galleries.splice(0).forEach((gallery) => gallery.destroy());
  document.body.replaceChildren();
  vi.useRealTimers();
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

describe("native Autoplay", () => {
  it("plays, advances and loops with a monotonic deadline", async () => {
    const { gallery, autoplay } = create();
    await settle();
    autoplay.play();
    await advance(999);
    expect(gallery.currIndex).toBe(0);
    await advance(1);
    expect(gallery.currIndex).toBe(1);
    await advance(2_000);
    expect(gallery.currIndex).toBe(0);
  });

  it("pauses with remaining time and resumes without an immediate advance", async () => {
    const { gallery, autoplay } = create();
    await settle();
    autoplay.play();
    await advance(400);
    autoplay.pause();
    expect(autoplay.state.value.remaining).toBeGreaterThanOrEqual(590);
    await advance(2_000);
    expect(gallery.currIndex).toBe(0);
    autoplay.resume();
    await advance(599);
    expect(gallery.currIndex).toBe(0);
    await advance(2);
    expect(gallery.currIndex).toBe(1);
  });

  it("stop resets progress and toggle resumes playback", async () => {
    const { autoplay } = create();
    await settle();
    autoplay.play();
    await advance(400);
    autoplay.stop();
    expect(autoplay.state.value).toMatchObject({ playing: false, progress: 0, remaining: 0 });
    autoplay.toggle();
    expect(autoplay.isPlaying).toBe(true);
  });

  it("reconfigures runtime policy with a fresh validated interval", async () => {
    const { gallery, autoplay } = create({ interval: 1_000 });
    await settle();
    autoplay.play();
    await advance(400);
    autoplay.configure({
      interval: 200,
      loop: false,
      endAction: "rewind",
      pauseOnInteraction: false,
    });
    await advance(199);
    expect(gallery.currIndex).toBe(0);
    await advance(1);
    expect(gallery.currIndex).toBe(1);
    expect(() => autoplay.configure({ interval: 0 })).toThrow(RangeError);
  });

  it("publishes progress from the same duration used by navigation", async () => {
    const { autoplay } = create({ interval: 1_000 });
    await settle();
    autoplay.play();
    await advance(400);
    expect(autoplay.state.value.progress).toBeCloseTo(0.4, 1);
    expect(autoplay.state.value.remaining).toBeCloseTo(600, -1);
  });

  it("emits start and stop exactly once across redundant calls", async () => {
    const { autoplay } = create();
    await settle();
    const start = vi.fn();
    const stop = vi.fn();
    autoplay.on("start", start);
    autoplay.on("stop", stop);
    autoplay.play();
    autoplay.play();
    autoplay.stop();
    autoplay.stop();
    expect(start).toHaveBeenCalledOnce();
    expect(stop).toHaveBeenCalledOnce();
  });

  it("supports overlapping suspension reasons and starts a fresh interval after all clear", async () => {
    const { gallery, autoplay } = create();
    await settle();
    autoplay.play();
    await advance(800);
    autoplay.suspend("pointer");
    autoplay.suspend("visibility");
    await advance(2_000);
    expect(gallery.currIndex).toBe(0);
    autoplay.unsuspend("pointer");
    await advance(2_000);
    expect(gallery.currIndex).toBe(0);
    autoplay.unsuspend("visibility");
    await advance(999);
    expect(gallery.currIndex).toBe(0);
    await advance(1);
    expect(gallery.currIndex).toBe(1);
  });

  it("suspends while the document is hidden and resumes with a fresh interval", async () => {
    let hidden = false;
    vi.spyOn(document, "hidden", "get").mockImplementation(() => hidden);
    const { gallery, autoplay } = create({ interval: 500 });
    await settle();
    autoplay.play();
    await advance(300);
    hidden = true;
    document.dispatchEvent(new Event("visibilitychange"));
    await advance(1_000);
    expect(gallery.currIndex).toBe(0);
    hidden = false;
    document.dispatchEvent(new Event("visibilitychange"));
    await advance(499);
    expect(gallery.currIndex).toBe(0);
    await advance(1);
    expect(gallery.currIndex).toBe(1);
  });

  it("resets the interval after manual navigation", async () => {
    const { gallery, autoplay } = create();
    await settle();
    autoplay.play();
    await advance(800);
    gallery.next();
    await settle();
    await advance(999);
    expect(gallery.currIndex).toBe(1);
    await advance(1);
    expect(gallery.currIndex).toBe(2);
  });

  it("uses one resolved per-slide duration for progress and navigation", async () => {
    const resolver = vi.fn((_data: unknown, index: number) => (index === 0 ? 500 : 1_500));
    const { gallery, autoplay } = create({ getInterval: resolver });
    await settle();
    autoplay.play();
    expect(autoplay.state.value.duration).toBe(500);
    await advance(500);
    expect(gallery.currIndex).toBe(1);
    expect(autoplay.state.value.duration).toBe(1_500);
    expect(resolver).toHaveBeenCalledTimes(2);
  });

  it("does not resolve skipped slide intervals while suspended", async () => {
    const resolver = vi.fn(() => 500);
    const { gallery, autoplay } = create({ getInterval: resolver });
    await settle();
    autoplay.play();
    expect(resolver).toHaveBeenCalledTimes(1);
    autoplay.suspend("external");
    gallery.goTo(1);
    gallery.goTo(2);
    await settle();
    expect(resolver).toHaveBeenCalledTimes(1);
    autoplay.unsuspend("external");
    expect(resolver).toHaveBeenCalledTimes(2);
  });

  it.each([
    undefined,
    0,
    -1,
    Number.NaN,
    Number.POSITIVE_INFINITY,
    null,
    true,
    "2500",
    {},
    () => 2500,
  ])("falls back to the global interval for invalid per-slide value %s", async (value) => {
    const { gallery, autoplay } = create({ getInterval: () => value as never });
    await settle();
    autoplay.play();
    await advance(999);
    expect(gallery.currIndex).toBe(0);
    await advance(1);
    expect(gallery.currIndex).toBe(1);
  });

  it.each([0, -1, Number.NaN, Number.POSITIVE_INFINITY])(
    "rejects invalid interval %s",
    (interval) => {
      expect(() => Autoplay.create({ interval })).toThrow(RangeError);
    },
  );

  it("propagates resolver exceptions from play without leaving a timer", async () => {
    const { autoplay } = create({
      getInterval: () => {
        throw new Error("resolver failed");
      },
    });
    await settle();
    expect(() => autoplay.play()).toThrow("resolver failed");
    expect(vi.getTimerCount()).toBe(0);
  });

  it("stops on the final slide when looping is disabled", async () => {
    const { gallery, autoplay } = create({ loop: false });
    await settle();
    autoplay.play();
    await advance(3_000);
    expect(gallery.currIndex).toBe(2);
    expect(autoplay.isPlaying).toBe(false);
  });

  it("rewinds at the end when requested", async () => {
    const { gallery, autoplay } = create({ loop: false, endAction: "rewind" });
    await settle();
    autoplay.play();
    await advance(3_000);
    expect(gallery.currIndex).toBe(0);
  });

  it("invokes close at the end and stops", async () => {
    const close = vi.fn();
    const { autoplay } = create({ loop: false, endAction: "close", close });
    await settle();
    autoplay.play();
    await advance(3_000);
    expect(close).toHaveBeenCalledOnce();
    expect(autoplay.isPlaying).toBe(false);
  });

  it("does not schedule or resolve intervals for a single-item gallery", async () => {
    const resolver = vi.fn(() => 100);
    const { autoplay } = create({ autoStart: true, getInterval: resolver }, 1);
    await settle();
    await advance(2_000);
    expect(resolver).not.toHaveBeenCalled();
    expect(autoplay.state.value.available).toBe(false);
  });

  it("reacts to collection size changes", async () => {
    const { gallery, autoplay } = create({}, 1);
    await settle();
    autoplay.play();
    gallery.setSlideCount(3);
    await settle();
    expect(autoplay.state.value.available).toBe(true);
    await advance(1_000);
    expect(gallery.currIndex).toBe(1);
    gallery.setSlideCount(0);
    await settle();
    expect(autoplay.state.value.available).toBe(false);
  });

  it("keeps independent galleries isolated", async () => {
    const first = create({ interval: 500 });
    const second = create({ interval: 900 });
    await settle();
    first.autoplay.play();
    second.autoplay.play();
    await advance(500);
    expect(first.gallery.currIndex).toBe(1);
    expect(second.gallery.currIndex).toBe(0);
    first.autoplay.stop();
    await advance(400);
    expect(first.gallery.currIndex).toBe(1);
    expect(second.gallery.currIndex).toBe(1);
  });

  it("reschedules after cancellable navigation rejects an autoplay advance", async () => {
    const { gallery, autoplay } = create();
    await settle();
    const off = gallery.on("beforechange", (action) => action.preventDefault());
    autoplay.play();
    await advance(1_000);
    expect(gallery.currIndex).toBe(0);
    off();
    await advance(1_000);
    expect(gallery.currIndex).toBe(1);
  });

  it("pauses while offscreen and preserves the user's playing intent", async () => {
    const { gallery, autoplay } = create();
    await settle();
    autoplay.play();
    autoplay.setActive(false);
    await advance(2_000);
    expect(gallery.currIndex).toBe(0);
    expect(autoplay.isPlaying).toBe(true);
    autoplay.setActive(true);
    await advance(1_000);
    expect(gallery.currIndex).toBe(1);
  });

  it("respects reduced-motion and resumes if the preference changes", async () => {
    let matches = true;
    let change: (() => void) | undefined;
    vi.stubGlobal("matchMedia", () => ({
      get matches() {
        return matches;
      },
      addEventListener: (_name: string, listener: () => void) => {
        change = listener;
      },
      removeEventListener() {},
    }));
    const { gallery, autoplay } = create({ autoStart: true, interval: 500 });
    await settle();
    await advance(1_000);
    expect(gallery.currIndex).toBe(0);
    expect(autoplay.state.value.reasons).toContain("reduced-motion");
    matches = false;
    change?.();
    await advance(500);
    expect(gallery.currIndex).toBe(1);
  });

  it("can opt out of interaction suspension", async () => {
    const { gallery, autoplay } = create({ pauseOnInteraction: false, interval: 500 });
    await settle();
    autoplay.play();
    gallery.emit("motionchange", { active: true });
    await advance(500);
    expect(gallery.currIndex).toBe(1);
  });

  it("suspends for native video playback and resumes with a fresh interval", async () => {
    const { gallery, autoplay } = create({ interval: 500 });
    await settle();
    autoplay.play();
    gallery.element.dispatchEvent(new Event("play", { bubbles: true }));
    await advance(1_000);
    expect(gallery.currIndex).toBe(0);
    gallery.element.dispatchEvent(new Event("pause", { bubbles: true }));
    await advance(499);
    expect(gallery.currIndex).toBe(0);
    await advance(1);
    expect(gallery.currIndex).toBe(1);
  });

  it("auto-start waits until the initial slide exists", async () => {
    const { gallery, autoplay } = create({ autoStart: true, interval: 500 });
    expect(gallery.currSlide).toBeUndefined();
    await settle();
    await advance(500);
    expect(gallery.currIndex).toBe(1);
    expect(autoplay.isPlaying).toBe(true);
  });

  it("exposes accessible optional UI without coupling the engine to it", async () => {
    const { autoplay } = create();
    await settle();
    const host = document.createElement("div");
    document.body.append(host);
    const ui = new AutoplayUI({
      autoplay,
      container: host,
      progressBar: true,
      circularCountdown: true,
      numericCountdown: true,
    });
    expect(ui.button.getAttribute("aria-label")).toBe("Play slideshow");
    ui.button.click();
    expect(ui.button.getAttribute("aria-label")).toBe("Pause slideshow");
    expect(host.querySelector("progress")).not.toBeNull();
    expect(host.querySelector("output")).not.toBeNull();
    ui.destroy();
    expect(host.children).toHaveLength(0);
  });

  it("destroys timers, subscriptions and DOM-safe state idempotently", async () => {
    const { gallery, autoplay } = create();
    await settle();
    autoplay.play();
    expect(vi.getTimerCount()).toBeGreaterThan(0);
    gallery.destroy();
    gallery.destroy();
    autoplay.destroy();
    expect(vi.getTimerCount()).toBe(0);
    await advance(5_000);
  });
});

it("keeps the default indicators on the Autoplay clock through pause, configuration, paging and destruction", async () => {
  const { gallery, autoplay } = create({
    interval: 4000,
    getInterval: (_, index) => (index === 1 ? 7000 : undefined),
  });
  await settle();
  const ui = new ClassicUI({ gallery, autoplay, progressBar: true, numericCountdown: true });
  const progress = ui.element.querySelector("progress");
  const seconds = ui.element.querySelector(".pl-ui__countdown");
  expect(progress?.hidden).toBe(true);
  autoplay.play();
  await advance(1200);
  expect(progress?.value).toBeCloseTo(0.3);
  expect(seconds?.textContent).toBe("3 s");
  autoplay.pause();
  const paused = progress?.value;
  await advance(4000);
  expect(progress?.value).toBe(paused);
  expect(seconds?.textContent).toBe("3 s");
  autoplay.resume();
  await advance(1000);
  expect(seconds?.textContent).toBe("2 s");
  autoplay.configure({ interval: 5000 });
  expect(seconds?.textContent).toBe("5 s");
  expect(progress?.value).toBe(0);
  gallery.next();
  await settle();
  expect(seconds?.textContent).toBe("7 s");
  await advance(1400);
  expect(progress?.value).toBeCloseTo(0.2);
  autoplay.destroy();
  await advance(8000);
  expect(progress?.hidden).toBe(true);
  expect(ui.element.querySelector<HTMLButtonElement>(".pl-ui__play")?.hidden).toBe(true);
  gallery.destroy();
  expect(ui.element.isConnected).toBe(false);
  expect(vi.getTimerCount()).toBe(0);
});
