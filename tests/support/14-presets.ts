import { createMinimalGallery } from "@pixeleafjs/preset-minimal";
import { createEditorialGallery } from "@pixeleafjs/preset-editorial";
import { createProductGallery } from "@pixeleafjs/preset-product";
import { createNewsGallery } from "@pixeleafjs/preset-news";
import "@pixeleafjs/preset-minimal/style.css";
import "@pixeleafjs/preset-editorial/style.css";
import "@pixeleafjs/preset-product/style.css";
import "@pixeleafjs/preset-news/style.css";
import { control, photos, type ExampleDefinition } from "./common.js";

const factories = {
  Minimal: createMinimalGallery,
  Editorial: createEditorialGallery,
  Product: createProductGallery,
  News: (options: Parameters<typeof createNewsGallery>[0]) =>
    createNewsGallery({ ...options, parameter: false, headline: "Outdoors" }),
};

export const presetsExample: ExampleDefinition = {
  slug: "presets",
  mount({ surface, controls, diagnostics }) {
    const items = photos.map((photo) => ({
      ...photo,
      title: photo.caption,
      description: photo.alt,
    }));
    function mount(create: (typeof factories)[keyof typeof factories], initialIndex = 0) {
      const gallery = create({
        container: surface,
        items,
        initialIndex,
      });
      gallery.on("change", ({ index }) => diagnostics.log("Photo " + String(index + 1)));
      return gallery;
    }
    let current = mount(factories.Minimal);
    for (const [label, create] of Object.entries(factories)) {
      controls.append(
        control(label, () => {
          const index = current.index;
          current.destroy();
          current = mount(create, index);
          diagnostics.log(label);
        }),
      );
    }
    return { destroy: () => current.destroy() };
  },
};
