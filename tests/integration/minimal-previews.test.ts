import { it, expect, vi } from "vitest";
import { createMinimalGallery } from "@pixeleafjs/preset-minimal";
it.each([5, 1000])("changes only two of %i preview states", (size) => {
  const container = document.createElement("section");
  const items = Array.from({ length: size }, (_, i) => ({
    id: String(i),
    src: "data:,",
    width: 20,
    height: 30,
  }));
  const gallery = createMinimalGallery({ container, items, mode: "inline" });
  const links = container.querySelectorAll("[data-preset-preview]");
  expect(links).toHaveLength(size);
  const remove = vi.spyOn(HTMLAnchorElement.prototype, "removeAttribute");
  const set = vi.spyOn(HTMLAnchorElement.prototype, "setAttribute");
  try {
    gallery.goTo(size - 1);
    expect(remove.mock.calls.filter(([name]) => name === "aria-current")).toHaveLength(1);
    expect(set.mock.calls.filter(([name]) => name === "aria-current")).toHaveLength(1);
    expect(links[0]?.hasAttribute("aria-current")).toBe(false);
    expect(links[size - 1]?.getAttribute("aria-current")).toBe("true");
  } finally {
    remove.mockRestore();
    set.mockRestore();
    gallery.destroy();
  }
});
