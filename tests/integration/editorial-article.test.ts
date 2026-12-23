import { it, expect, vi } from "vitest";
import { createEditorialGallery } from "@pixeleafjs/preset-editorial";
it.each([true, false])(
  "renders article paragraphs and optional JPEG details (%s)",
  async (showDimensions) => {
    const container = document.createElement("section");
    const gallery = createEditorialGallery({
      container,
      mode: "inline",
      showDimensions,
      items: [
        {
          id: "a",
          src: "image.JPG?version=1",
          width: 20,
          height: 30,
          description: "one\n\n  \n\ntwo",
        },
      ],
    });
    await vi.waitFor(() =>
      expect(container.querySelectorAll(".pl-photo-paragraph")).toHaveLength(2),
    );
    expect(container.querySelector(".pl-photo-data")?.textContent).toBe(
      showDimensions ? "20 × 30 px  ·  JPEG" : undefined,
    );
    expect(container.querySelector(".pl-photo-information")).toBeNull();
    gallery.destroy();
  },
);
