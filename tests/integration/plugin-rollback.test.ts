import { afterEach, expect, it, vi } from "vitest";
import { PageView } from "@pixeleafjs/page-view";
import { ZoomView } from "@pixeleafjs/zoom-view";
afterEach(() => {
  vi.restoreAllMocks();
});
it.each(["page", "zoom"])("keeps the original %s setup failure and finishes cleanup", (owner) => {
  const primary = Error("primary");
  const secondary = Error("secondary");
  const last = vi.fn();
  const released = vi.fn();
  const report = vi.spyOn(console, "error").mockImplementation(() => undefined);
  const fail = () => {
    throw secondary;
  };
  const plugin = { name: "first", setup: () => released };
  function construct() {
    if (owner === "page")
      return new PageView({
        viewportElement: document.createElement("div"),
        slideCount: 0,
        slideRenderer: () => document.createElement("div"),
        plugins: [
          plugin,
          {
            name: "broken",
            setup({ host }) {
              host.on("destroy", fail);
              host.on("destroy", last);
              throw primary;
            },
          },
        ],
      });
    return new ZoomView({
      content: { type: "mock", mount: () => document.createElement("div"), destroy() {} },
      plugins: [
        plugin,
        {
          name: "broken",
          setup({ host }) {
            host.on("destroy", fail);
            host.on("destroy", last);
            throw primary;
          },
        },
      ],
    });
  }
  let caught: unknown;
  try {
    construct();
  } catch (error) {
    caught = error;
  }
  expect(caught).toBe(primary);
  expect(report).toHaveBeenCalledWith(expect.any(String), secondary);
  expect(last).toHaveBeenCalledOnce();
  expect(released).toHaveBeenCalledOnce();
});
