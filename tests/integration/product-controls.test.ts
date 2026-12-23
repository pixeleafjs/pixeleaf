import { it, expect, vi } from "vitest";
import { createProductGallery } from "@pixeleafjs/preset-product";
for (const zoom of [true, false]) {
  it.each([true, false])("allocates only a visible slider (%s), zoom " + String(zoom), (slider) => {
    const container = document.createElement("div");
    const create = vi.spyOn(document, "createElement");
    const gallery = createProductGallery({
      container,
      mode: "inline",
      slider,
      zoom,
      items: [{ id: "a", src: "data:,", width: 20, height: 30 }],
    });
    try {
      expect(create.mock.calls.filter(([tag]) => tag === "input")).toHaveLength(
        zoom && slider ? 1 : 0,
      );
      expect(Boolean(container.querySelector(".pl-photo-fit"))).toBe(zoom);
      expect(Boolean(container.querySelector("input[type=range]"))).toBe(slider && zoom);
    } finally {
      create.mockRestore();
      gallery.destroy();
    }
  });
}
