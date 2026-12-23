import { control, createGallery, photos, type ExampleDefinition } from "./common.js";

export const headlessUiExample: ExampleDefinition = {
  slug: "headless-ui",
  mount: (context) => {
    context.surface.classList.add("headless-surface");
    const result = createGallery(context, {}, false);
    const panel = document.createElement("div");
    panel.className = "headless-panel";
    const label = document.createElement("small");
    label.textContent = "HEADLESS / CUSTOM";
    const status = document.createElement("strong");
    const caption = document.createElement("span");
    const update = (): void => {
      const photo = photos[result.gallery.currIndex];
      status.textContent = `${String(result.gallery.currIndex + 1).padStart(2, "0")} / ${String(result.gallery.slideCount).padStart(2, "0")}`;
      caption.textContent = photo?.caption ?? "";
    };
    const unsubscribe = result.gallery.on("change", update);
    panel.append(
      label,
      status,
      caption,
      control("PREV", () => result.gallery.prev()),
      control("NEXT", () => result.gallery.next()),
    );
    context.surface.append(panel);
    update();
    return {
      destroy: () => {
        unsubscribe();
        result.destroy();
        context.surface.classList.remove("headless-surface");
      },
    };
  },
};
