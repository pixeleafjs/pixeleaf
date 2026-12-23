import {
  control,
  createGallery,
  createZoom,
  photos,
  counter,
  fixtureAt,
  type ExampleDefinition,
} from "./common.js";

export const virtualGalleryExample: ExampleDefinition = {
  slug: "virtual-gallery",
  mount: (context) => {
    const result = createGallery(context, {
      slideCount: 100_000,
      getSlideId: (index) => `photo-${index}`,
      slideRenderer: ({ index }) => createZoom(fixtureAt(photos, index % photos.length)),
      cache: { maxItems: 8 },
    });
    const input = document.createElement("input");
    input.className = "index-input";
    input.type = "number";
    input.min = "1";
    input.max = "100000";
    input.step = "1";
    input.value = "1";
    input.setAttribute("aria-label", "Item index from 1 to 100000");
    let editing = false;
    const syncInput = (force = false): void => {
      if (!force && editing && document.activeElement === input) return;
      editing = false;
      input.value = String(result.gallery.currIndex + 1);
      input.setCustomValidity("");
      input.removeAttribute("aria-invalid");
    };
    const readIndex = (): number | undefined => {
      const value = Number(input.value);
      if (
        input.value.trim() === "" ||
        !Number.isInteger(value) ||
        value < 1 ||
        value > result.gallery.slideCount
      ) {
        input.setCustomValidity(`Enter a whole number from 1 to ${result.gallery.slideCount}`);
        input.setAttribute("aria-invalid", "true");
        return undefined;
      }
      input.setCustomValidity("");
      input.removeAttribute("aria-invalid");
      return value - 1;
    };
    const jump = (): void => {
      const index = readIndex();
      if (index === undefined) {
        input.reportValidity();
        return;
      }
      editing = false;
      input.value = String(index + 1);
      if (!result.gallery.goTo(index)) syncInput(true);
    };
    const navigate = (index: number): void => {
      editing = false;
      input.blur();
      if (!result.gallery.goTo(index)) syncInput(true);
    };
    input.addEventListener("input", () => {
      editing = true;
    });
    input.addEventListener("change", jump);
    input.addEventListener("blur", () => {
      if (input.validity.valid && !editing) syncInput();
    });
    input.addEventListener("keydown", (event) => {
      if (event.key === "Enter") {
        event.preventDefault();
        jump();
        input.blur();
      } else if (event.key === "Escape") {
        event.preventDefault();
        syncInput(true);
        input.blur();
      }
    });
    const offChange = result.gallery.on("change", () => syncInput());
    const offCollection = result.gallery.on("collectionchange", () => syncInput());
    context.controls.append(
      control("First", () => navigate(0)),
      control("Middle", () => navigate(49_999)),
      input,
      control("Jump", jump),
      control("Last", () => navigate(99_999)),
      counter(result.gallery),
    );
    syncInput(true);
    return {
      ...result,
      destroy: () => {
        offChange();
        offCollection();
        result.destroy();
      },
    };
  },
};
