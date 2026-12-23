import { afterEach, expect, it, vi } from "vitest";
import { createMinimalGallery } from "@pixeleafjs/preset-minimal";
import { createEditorialGallery } from "@pixeleafjs/preset-editorial";
import { createProductGallery } from "@pixeleafjs/preset-product";
import { createNewsGallery } from "@pixeleafjs/preset-news";
import { createPreset, type PresetGallery } from "@pixeleafjs/preset-core";

const factories = [
  createMinimalGallery,
  createEditorialGallery,
  createProductGallery,
  createNewsGallery,
];
const photo = (id: string) => ({ id, src: id + ".jpg", width: 1200, height: 800 });
const items = ["a", "b", "c"].map(photo);
function element(root: Element, selector: string) {
  const found = root.querySelector(selector);
  if (!found) throw new Error("Missing " + selector);
  return found;
}
const instances: PresetGallery[] = [];
function host() {
  const root = document.createElement("section");
  root.innerHTML =
    '<a href="one.jpg" data-pixeleaf-width="1200" data-pixeleaf-height="800"><img alt="Lake"></a>';
  document.body.append(root);
  return root;
}
afterEach(() => {
  for (const gallery of instances.splice(0)) gallery.destroy();
  document.body.replaceChildren();
  vi.restoreAllMocks();
});
it.each(factories)("preserves stable selection, markup and cleanup for %s", async (create) => {
  const container = host();
  const original = container.firstChild;
  const disconnected = vi.spyOn(ResizeObserver.prototype, "disconnect");
  const gallery = create({ container, items: [], mode: "inline" });
  instances.push(gallery);
  expect(gallery.index).toBe(-1);
  expect(gallery.next()).toBe(false);
  gallery.setItems(items.slice(0, 1));
  expect(gallery.index).toBe(0);
  await gallery.open();
  expect(gallery.isOpen).toBe(false);
  const changed = vi.fn();
  const stop = gallery.on("change", changed);
  gallery.setItems([...items].reverse());
  expect(gallery.index).toBe(2);
  expect(changed).toHaveBeenCalledWith({ index: 2 });
  expect(() => gallery.setItems(items.concat(items))).toThrow(TypeError);
  expect(gallery.index).toBe(2);
  stop();
  gallery.setItems([]);
  expect(changed).toHaveBeenCalledTimes(1);
  const ended = vi.fn();
  gallery.on("destroy", ended);
  gallery.destroy();
  gallery.destroy();
  expect(ended).toHaveBeenCalledTimes(1);
  expect(container.firstChild).toBe(original);
  expect(disconnected).toHaveBeenCalled();
  const next = create({ container, mode: "inline" });
  instances.push(next);
  expect(next.index).toBe(0);
  next.destroy();
  expect(container.firstChild).toBe(original);
});
it.each(factories)("supports standalone and synchronized sessions for %s", async (create) => {
  for (const mode of ["lightbox", "both"] as const) {
    const container = host();
    const gallery = create({ container, items, mode });
    instances.push(gallery);
    const opened = vi.fn();
    const closed = vi.fn();
    gallery.on("open", opened);
    gallery.on("close", closed);
    expect(container.querySelector(".pl-page-view") !== null).toBe(mode === "both");
    await gallery.open(1);
    expect(gallery.isOpen).toBe(true);
    expect(gallery.index).toBe(1);
    expect(opened).toHaveBeenCalledWith({ index: 1 });
    gallery.next();
    await gallery.close();
    expect(gallery.index).toBe(2);
    expect(closed).toHaveBeenCalledWith({ index: 2 });
    await gallery.open();
    gallery.setItems([...items].reverse());
    expect(gallery.index).toBe(0);
    expect(gallery.isOpen).toBe(false);
    expect(document.querySelector("dialog")).toBeNull();
    gallery.destroy();
  }
});
it("isolates two instances per design and custom SVG paths", () => {
  for (const create of factories) {
    for (const rtl of [false, true]) {
      const root = host();
      instances.push(create({ container: root, items, rtl, icons: { next: "M1 1h2" } }));
      expect(root.querySelector(".pl-photo-next path")?.getAttribute("d")).toBe("M1 1h2");
      expect(root.querySelector(".pl-preset")?.getAttribute("dir")).toBe(rtl ? "rtl" : "ltr");
    }
  }
  instances[0]?.next();
  expect(instances.map((g) => g.index)).toEqual([1, 0, 0, 0, 0, 0, 0, 0]);
});
it("rolls back a failed custom build and releases session resources", () => {
  const root = host();
  const original = root.firstChild;
  const dispose = vi.fn();
  expect(() =>
    createPreset(
      { container: root, items },
      {
        build({ scope }) {
          scope.add(dispose);
          throw new Error("failed layout");
        },
      },
    ),
  ).toThrow("failed layout");
  expect(dispose).toHaveBeenCalledOnce();
  expect(root.firstChild).toBe(original);
});

it("keeps lightbox links attached to the original photo across reordering and disposal", async () => {
  const root = host();
  const link = root.querySelector("a");
  if (!link) throw new Error("Missing test link");
  link.dataset.id = "a";
  const gallery = createMinimalGallery({ container: root, items, mode: "lightbox" });
  instances.push(gallery);
  gallery.setItems([...items].reverse());
  const opened = new Promise<void>((resolve) => gallery.on("open", () => resolve()));
  const click = () => link.dispatchEvent(new MouseEvent("click", { cancelable: true }));
  expect(click()).toBe(false);
  await opened;
  expect(gallery.index).toBe(2);
  gallery.destroy();
  expect(click()).toBe(true);
});
it("rejects unsafe photo links before changing the host", () => {
  const root = host();
  const original = root.firstChild;
  expect(() =>
    createMinimalGallery({
      container: root,
      items: [{ src: "javascript:alert(1)", width: 1, height: 1, id: "test" }],
    }),
  ).toThrow(TypeError);
  expect(root.firstChild).toBe(original);
});

it("binds links by explicit identity or unambiguous URL after empty and replaced collections", async () => {
  const root = host();
  root.innerHTML =
    '<a href="old.jpg" data-id="b" data-pixeleaf-width="10">B</a><a href="a.jpg" data-pixeleaf-width="10">A</a><a href="absent.jpg" data-pixeleaf-width="10">Other</a>';
  const links = [...root.querySelectorAll("a")];
  const click = (i: number) =>
    links[i]?.dispatchEvent(new MouseEvent("click", { cancelable: true }));
  const gallery = createMinimalGallery({ container: root, mode: "lightbox", items: [] });
  instances.push(gallery);
  expect(click(0)).toBe(true);
  for (const collection of [items, [...items].reverse(), items.slice(1), items]) {
    gallery.setItems(collection);
    expect(click(2)).toBe(true);
    for (const [i, id] of ["b", "a"].entries()) {
      const target = collection.findIndex((p) => p.id === id);
      expect(click(i)).toBe(target < 0);
      if (target >= 0) {
        expect(gallery.index).toBe(target);
        await gallery.close();
      }
    }
  }
  gallery.setItems([{ id: "replacement", src: "new.jpg", width: 50, height: 50 }]);
  expect(click(0)).toBe(true);
  expect(click(1)).toBe(true);
  gallery.destroy();
  expect([...root.querySelectorAll("a")]).toEqual(links);
  expect(click(0)).toBe(true);
});

it.each(factories)(
  "delivers every terminal listener once and rethrows the first failure for %s",
  async (create) => {
    const root = host();
    const original = root.firstChild;
    const gallery = create({ container: root, items });
    instances.push(gallery);
    await gallery.open();
    gallery.play();
    const report = vi.spyOn(console, "error").mockImplementation(() => undefined);
    const calls: number[] = [];
    gallery.on("destroy", () => {
      calls.push(1);
      gallery.destroy();
      throw new Error("first");
    });
    gallery.on("destroy", () => {
      calls.push(2);
      throw new Error("second");
    });
    gallery.on("destroy", () => calls.push(3));
    expect(() => gallery.destroy()).toThrow("first");
    gallery.destroy();
    expect(calls).toEqual([1, 2, 3]);
    expect(report).toHaveBeenCalledWith(
      "Additional teardown listener failed",
      expect.objectContaining({ message: "second" }),
    );
    expect(root.firstChild).toBe(original);
    expect(document.querySelector("dialog")).toBeNull();
  },
);
it("restores HTML even when the view and a scoped cleanup fail", () => {
  const root = host();
  const original = root.firstChild;
  const report = vi.spyOn(console, "error").mockImplementation(() => undefined);
  const end = vi.fn();
  const gallery = createPreset(
    { container: root, items },
    {
      build({ host, frame, gallery, scope }) {
        host.append(frame);
        scope.add(() => {
          throw new Error("cleanup");
        });
        gallery.on("destroy", () => {
          throw new Error("view");
        });
      },
    },
  );
  gallery.on("destroy", end);
  expect(() => gallery.destroy()).toThrow("view");
  expect(end).toHaveBeenCalledOnce();
  expect(root.firstChild).toBe(original);
  expect(report).toHaveBeenCalledWith("Resource cleanup failed", expect.any(Error));
});

it("keeps arrow keys inside nested and shadow controls but pages from owned controls", () => {
  const root = host();
  const gallery = createMinimalGallery({ container: root, items });
  instances.push(gallery);
  const hostNode = element(root, ".pl-preset");
  const arrow = (el: Element) =>
    el.dispatchEvent(
      new KeyboardEvent("keydown", {
        key: "ArrowRight",
        bubbles: true,
        composed: true,
        cancelable: true,
      }),
    );
  const area = document.createElement("section");
  hostNode.append(area);
  area.innerHTML =
    '<textarea></textarea><select></select><button><span>Action</span></button><a href="#">Link</a><video></video><audio></audio><input type="range"><div contenteditable>Text</div><div role="slider"></div><div data-pixeleaf-gesture="none"></div>';
  for (const el of area.querySelectorAll("*")) expect(arrow(el), el.tagName).toBe(true);
  const shadow = area.attachShadow({ mode: "open" });
  const input = document.createElement("input");
  shadow.append(input);
  expect(arrow(input)).toBe(true);
  expect(gallery.index).toBe(0);
  expect(arrow(element(hostNode, ".pl-photo-next"))).toBe(false);
  expect(gallery.index).toBe(1);
});

it("does not offer an empty caption button when only the information menu has content", async () => {
  const root = host();
  const gallery = createMinimalGallery({ container: root, items });
  instances.push(gallery);
  for (const extra of [
    {},
    { alt: "Lake" },
    { description: "Rain" },
    { metadata: { Camera: "Lens" } },
    { title: "  ", place: " " },
  ]) {
    gallery.setItems([{ ...photo("a"), ...extra }]);
    await vi.waitFor(() =>
      expect(root.querySelector(".pl-photo-count")?.textContent).toBe("01 / 01"),
    );
    expect(root.querySelector("button.pl-photo-copy:not([hidden])")).toBeNull();
    root.querySelector<HTMLButtonElement>(".pl-photo-more")?.click();
    const info = root.querySelector<HTMLButtonElement>(
      '.pl-photo-actions [aria-label="Information"]',
    );
    expect(info).toBeTruthy();
    info?.click();
    expect(root.querySelector<HTMLElement>(".pl-photo-information")?.hidden).toBe(false);
  }
});
it("renders original and consumer metadata separately even when labels collide", async () => {
  const root = host();
  instances.push(
    createProductGallery({
      container: root,
      items: [{ ...photo("a"), metadata: { Source: "Photographer", Dimensions: "Print" } }],
      icons: { close: "M1 1h3" },
    }),
  );
  const panel = element(root, ".pl-photo-information");
  await vi.waitFor(() => expect(panel.textContent).toContain("Photographer"));
  expect(panel.textContent).toContain("1200 × 800");
  expect(panel.querySelector("a")?.href).toContain("a.jpg");
  expect(panel.querySelector('[aria-label="Close information"] path')?.getAttribute("d")).toBe(
    "M1 1h3",
  );
});

it.each(["beforeopen", "beforeclose"] as const)(
  "destroys a session during %s without stale events",
  async (event) => {
    const container = host();
    const original = container.firstChild;
    const end = vi.fn();
    const opened = vi.fn();
    const controller = createPreset(
      { container, items },
      {
        build({ host, frame, dialog }) {
          host.append(frame);
          dialog?.on(event, () => controller.destroy());
        },
      },
    );
    instances.push(controller);
    controller.on("destroy", end);
    controller.on("open", opened);
    await controller.open();
    if (event === "beforeclose") await controller.close();
    expect(controller.isOpen).toBe(false);
    expect(container.firstChild).toBe(original);
    expect(end).toHaveBeenCalledOnce();
    expect(opened).toHaveBeenCalledTimes(event === "beforeopen" ? 0 : 1);
  },
);
it("cleans a failed initialization and a remount interrupted by teardown", () => {
  const container = host();
  const original = container.firstChild;
  expect(() =>
    createPreset(
      { container, items },
      {
        build({ gallery }) {
          gallery.destroy();
        },
      },
    ),
  ).toThrow("Session destroyed");
  expect(container.firstChild).toBe(original);
  let started = false;
  const controller = createPreset(
    { container, items },
    {
      build({ host, frame }) {
        host.append(frame);
        if (started) controller.destroy();
      },
    },
  );
  started = true;
  controller.setItems(items.slice(1));
  expect(container.firstChild).toBe(original);
  expect(container.querySelector(".pl-preset")).toBeNull();
});
it("finishes a transition when only a middle destroy listener fails", () => {
  const container = host();
  const controller = createProductGallery({ container, items });
  const calls: number[] = [];
  controller.on("destroy", () => calls.push(1));
  controller.on("destroy", () => {
    throw new Error("middle");
  });
  controller.on("destroy", () => calls.push(3));
  controller.play();
  controller.next();
  expect(() => controller.destroy()).toThrow("middle");
  expect(calls).toEqual([1, 3]);
  expect(controller.next()).toBe(false);
});

it("leaves ambiguous URLs native and rebinds once the source becomes unique", async () => {
  const root = host();
  const link = element(root, "a");
  const gallery = createMinimalGallery({ container: root, mode: "lightbox", items: [] });
  instances.push(gallery);
  const first = { ...photo("a"), src: "one.jpg" };
  const activate = () => link.dispatchEvent(new MouseEvent("click", { cancelable: true }));
  gallery.setItems([first, { ...first, id: "other" }]);
  expect(activate()).toBe(true);
  gallery.setItems([first]);
  gallery.setItems([first]);
  const opened = vi.fn();
  gallery.on("open", opened);
  expect(activate()).toBe(false);
  await vi.waitFor(() => expect(opened).toHaveBeenCalledOnce());
});
it.each(factories)(
  "names all rendered controls with missing or long metadata in %s",
  async (create) => {
    const container = host();
    const gallery = create({
      container,
      items: [
        photo("empty"),
        { ...photo("long"), title: "Natural".repeat(90), description: "Story".repeat(200) },
      ],
    });
    instances.push(gallery);
    for (const index of [0, 1]) {
      await gallery.open(index);
      await vi.waitFor(() =>
        expect(document.querySelector("dialog output")?.textContent).toContain(
          String(index + 1) + " /",
        ),
      );
      for (const node of document.querySelectorAll("button:not([hidden]),a[data-preset-preview]")) {
        expect(
          node.getAttribute("aria-label")?.trim() ||
            node.textContent.trim() ||
            node.querySelector("img")?.alt.trim(),
          node.outerHTML,
        ).toBeTruthy();
      }
      await gallery.close();
    }
  },
);
