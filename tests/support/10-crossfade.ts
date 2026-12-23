import { control, counter, createGallery, type ExampleDefinition } from "./common.js";

export const crossfadeExample: ExampleDefinition = {
  slug: "crossfade",
  mount: (context) => {
    context.surface.classList.add("comparison-surface");
    const swipePane = document.createElement("div");
    const fadePane = document.createElement("div");
    swipePane.className = "comparison-pane";
    fadePane.className = "comparison-pane";
    const swipeLabel = document.createElement("b");
    const fadeLabel = document.createElement("b");
    swipeLabel.textContent = "Continuous swipe";
    fadeLabel.textContent = "Crossfade";
    swipePane.append(swipeLabel);
    fadePane.append(fadeLabel);
    context.surface.append(swipePane, fadePane);
    const swipe = createGallery(
      { ...context, surface: swipePane },
      { transition: "swipe", transitionDuration: 420 },
    );
    const range = document.createElement("input");
    range.type = "range";
    range.min = "0";
    range.max = "1000";
    range.step = "10";
    range.value = "420";
    range.setAttribute("aria-label", "Transition duration in milliseconds");
    const fade = createGallery(
      { ...context, surface: fadePane },
      {
        transition: "crossfade",
        get transitionDuration() {
          return range.valueAsNumber;
        },
      },
    );
    const value = document.createElement("output");
    value.textContent = "420 ms";
    range.addEventListener("input", () => {
      const duration = Number(range.value);
      value.textContent = `${duration} ms`;
    });
    context.controls.append(
      control("Previous both", () => {
        swipe.gallery.prev();
        fade.gallery.prev();
      }),
      counter(swipe.gallery),
      control("Next both", () => {
        swipe.gallery.next();
        fade.gallery.next();
      }),
      range,
      value,
    );
    return {
      destroy: () => {
        swipe.destroy();
        fade.destroy();
        context.surface.classList.remove("comparison-surface");
      },
    };
  },
};
