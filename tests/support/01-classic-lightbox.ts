import { PixeleafLightbox } from "@pixeleafjs/preset-classic";
import { control, type ExampleDefinition } from "./common.js";

export const classicLightboxExample: ExampleDefinition = {
  slug: "classic-lightbox",
  mount: ({ surface, controls, diagnostics }) => {
    const galleryElement = surface.querySelector<HTMLElement>("[data-pixeleaf-gallery]");
    if (!galleryElement)
      throw new Error("Classic example markup is missing [data-pixeleaf-gallery]");
    const links = [...galleryElement.querySelectorAll<HTMLAnchorElement>("a")];
    const lightbox = new PixeleafLightbox(links, {
      loop: true,
      wheelMode: "zoom",
      onError: (error) => diagnostics.log(String(error)),
    });
    const inlineLink = controls.querySelector<HTMLAnchorElement>("[data-open-slide]");
    const openInline = (event: Event): void => {
      event.preventDefault();
      lightbox
        .open(Number(inlineLink?.dataset.openSlide ?? 0), inlineLink ?? undefined)
        .catch((error: unknown) => diagnostics.log(String(error)));
    };
    inlineLink?.addEventListener("click", openInline);
    controls.append(
      control("Open first photograph", () => galleryElement.querySelector("a")?.click()),
    );
    diagnostics.update({
      mountedSlides: 0,
      cachedSlides: 0,
      pendingRequests: 0,
      activePlugins: [],
    });
    return {
      destroy: () => {
        inlineLink?.removeEventListener("click", openInline);
        lightbox.destroy();
      },
    };
  },
};
