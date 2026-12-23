import { afterEach, expect, it, vi } from "vitest";
import { Autoplay } from "@pixeleafjs/autoplay";
import { PageView } from "@pixeleafjs/page-view";
afterEach(() => {
  vi.useRealTimers();
  vi.restoreAllMocks();
});
it.each(["host", "direct"])("finishes %s teardown when a zoom disposer throws", async (mode) => {
  vi.useFakeTimers();
  const player = Autoplay.create({ respectReducedMotion: false });
  const failure = Error("unsubscribe");
  const off = vi.fn(() => {
    throw failure;
  });
  const report = vi.spyOn(console, "error").mockImplementation(() => undefined);
  const gallery = new PageView({
    viewportElement: document.createElement("div"),
    slideCount: 2,
    plugins: [player],
    slideRenderer() {
      const element = document.createElement("div");
      return {
        element,
        mount(parent: HTMLElement) {
          parent.append(element);
        },
        destroy() {},
        state: { value: { zoom: 1, levels: { fit: 1 } }, subscribe: () => off },
      };
    },
  });
  await vi.advanceTimersByTimeAsync(0);
  player.play();
  expect(player.isPlaying).toBe(true);
  if (mode === "direct") expect(() => player.destroy()).toThrow(failure);
  else {
    gallery.destroy();
    expect(report).toHaveBeenCalledWith(expect.any(String), failure);
  }
  expect(player.isPlaying).toBe(false);
  expect(player.state.value.playing).toBe(false);
  expect(gallery.listenerCount("change")).toBe(0);
  expect(vi.getTimerCount()).toBe(0);
  player.destroy();
  gallery.destroy();
  expect(off).toHaveBeenCalledOnce();
});
