import { afterEach, expect, it, vi } from "vitest";
import {
  createPreset,
  type PresetGallery,
  type PresetLayout,
  type PresetSession,
} from "@pixeleafjs/preset-core";
const photos = (id: string) => [{ id, src: "data:,", width: 20, height: 30 }];
const live = new Set<PresetSession>();
let preset: PresetGallery;
function start(mode: "inline" | "both" | "lightbox", hooks: Partial<PresetLayout> = {}) {
  const container = document.createElement("section");
  container.innerHTML = "<b>Original</b>";
  document.body.append(container);
  const events: number[] = [];
  preset = createPreset(
    { mode, container, items: photos("first") },
    {
      ...hooks,
      build(session) {
        live.add(session);
        session.host.append(session.frame);
        session.scope.add(() => {
          live.delete(session);
        });
        hooks.build?.(session);
      },
    },
  );
  preset.on("change", ({ index }) => events.push(index));
  return { container, events };
}
function verify(expected: string[], container: HTMLElement) {
  expect([...live].map((s) => s.photo(0).id)).toEqual(expected);
  preset.destroy();
  expect(live.size).toBe(0);
  expect(container.innerHTML).toBe("<b>Original</b>");
}
afterEach(() => {
  preset.destroy();
  for (const s of live) s.gallery.destroy();
  document.body.replaceChildren();
  vi.restoreAllMocks();
});
it.each(["inline", "both"] as const)("keeps the newest collection during %s cleanup", (mode) => {
  const { container, events } = start(mode, {
    build(s) {
      if (s.photo(0).id === "first") s.scope.add(() => preset.setItems(photos("nested")));
    },
  });
  preset.setItems(photos("outer"));
  expect(events).toEqual([0]);
  verify(["nested"], container);
});
it("releases orphan sessions after multiple nested builds", () => {
  const { container, events } = start("both", {
    build(s) {
      const id = s.photo(0).id;
      if (id === "outer") preset.setItems(photos("middle"));
      if (id === "middle") preset.setItems(photos("inner"));
    },
  });
  preset.setItems(photos("outer"));
  expect(events).toEqual([0]);
  verify(["inner"], container);
});
it("keeps a successful nested replacement even if the outer layout throws afterwards", () => {
  const error = Error("outer build");
  const { container, events } = start("inline", {
    build(s) {
      if (s.photo(0).id === "outer") {
        preset.setItems(photos("winner"));
        throw error;
      }
    },
  });
  expect(() => preset.setItems(photos("outer"))).toThrow(error);
  expect(events).toEqual([0]);
  expect(preset.index).toBe(0);
  verify(["winner"], container);
});
it.each(["lightbox", "both"] as const)("ignores superseded %s restore requests", async (mode) => {
  let stale: ((index: number) => void) | undefined;
  const { container, events } = start(mode, {
    restore(items, _scope, select) {
      if (items[0]?.id === "outer") {
        stale = select;
        preset.setItems(photos("winner"));
      }
    },
  });
  preset.setItems(photos("outer"));
  stale?.(0);
  expect(preset.isOpen).toBe(false);
  expect(events).toEqual([0]);
  await preset.open();
  verify(mode === "both" ? ["winner", "winner"] : ["winner"], container);
});
it("lets an empty replacement supersede a build", () => {
  const { container, events } = start("inline", {
    build(s) {
      if (s.photo(0).id === "outer") preset.setItems([]);
    },
  });
  preset.setItems(photos("outer"));
  expect(events).toEqual([-1]);
  expect(preset.index).toBe(-1);
  verify([], container);
});
it("does not revive a controller destroyed during layout", () => {
  const { container, events } = start("both", {
    build(s) {
      if (s.photo(0).id === "outer") preset.destroy();
    },
  });
  preset.setItems(photos("outer"));
  expect(events).toEqual([]);
  verify([], container);
});
it("reports a throwing visit finish without taking back its replacement", async () => {
  const error = Error("finish");
  const { container, events } = start("both", {
    visit: () => ({
      plugin: { name: "visit", setup: () => undefined },
      link: () => new URL("https://example.org"),
      finish() {
        preset.setItems(photos("nested"));
        throw error;
      },
    }),
  });
  await preset.open();
  expect(() => preset.setItems(photos("outer"))).toThrow(error);
  expect(events).toEqual([0]);
  verify(["nested"], container);
});
it("discards a modal whose build replaces the lightbox collection", async () => {
  const { container, events } = start("lightbox", {
    build(s) {
      if (s.photo(0).id === "first") preset.setItems(photos("winner"));
    },
  });
  await preset.open();
  expect(preset.isOpen).toBe(false);
  expect(events).toEqual([0]);
  await preset.open();
  verify(["winner"], container);
});
it("does not let a retained launch callback open a replacement collection", () => {
  const { container } = start("both");
  const launch = [...live][0]?.launch;
  expect(launch).toBeDefined();
  preset.setItems(photos("new"));
  launch?.(container);
  expect(preset.isOpen).toBe(false);
  verify(["new"], container);
});
it("does not overwrite a replacement made while reading caller data", () => {
  const { container, events } = start("inline");
  let replaced = false;
  const item = {
    id: "outer",
    width: 10,
    height: 20,
    get src() {
      if (!replaced) {
        replaced = true;
        preset.setItems(photos("new"));
      }
      return "data:,";
    },
  };
  preset.setItems([item]);
  expect(events).toEqual([0]);
  verify(["new"], container);
});
it("shares inline previews with the modal without sharing its lifetime", async () => {
  const { container } = start("both");
  await preset.open();
  const [inline, modal] = live;
  expect(inline?.dialog).toBeUndefined();
  expect(modal?.dialog).toBeDefined();
  expect(modal?.previews).toBe(inline?.previews);
  expect(modal?.scope).not.toBe(inline?.scope);
  await preset.close();
  expect(modal?.scope.disposed).toBe(true);
  expect(inline?.scope.disposed).toBe(false);
  verify(["first"], container);
});
it("disconnects a partially attached strip observer on initialization failure", () => {
  const disconnect = vi.spyOn(ResizeObserver.prototype, "disconnect");
  start("lightbox");
  vi.spyOn(ResizeObserver.prototype, "observe").mockImplementation(function (
    this: ResizeObserver,
    target,
  ) {
    if (target.classList.contains("pl-photo-strip")) throw Error("strip");
  });
  expect(() => start("inline")).toThrow("strip");
  expect(disconnect).toHaveBeenCalled();
  expect(live.size).toBe(0);
});
it("does not reopen the outgoing collection from a cleanup callback", () => {
  const { container } = start("both", {
    build(s) {
      if (!s.dialog && s.photo(0).id === "first")
        s.scope.add(() => {
          preset.open().catch(console.error);
        });
    },
  });
  preset.setItems(photos("winner"));
  expect(preset.isOpen).toBe(false);
  verify(["winner"], container);
});
it("does not leak a second modal when its build requests open again", async () => {
  let nested = false;
  const { container } = start("lightbox", {
    build() {
      if (!nested) {
        nested = true;
        preset.open().catch(console.error);
      }
    },
  });
  await preset.open();
  expect(preset.isOpen).toBe(true);
  verify(["first"], container);
});
