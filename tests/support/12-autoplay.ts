import { Autoplay, AutoplayUI, type AutoplayEndAction } from "@pixeleafjs/autoplay";
import { control, createGallery, standardControls, type ExampleDefinition } from "./common.js";

export const autoplayExample: ExampleDefinition = {
  slug: "autoplay",
  source: `<div id="autoplay-gallery" class="gallery-viewport"></div>
<div id="autoplay-controls"></div>

let interval = 2200
const autoplay = Autoplay.create({
  interval,
  loop: true,
  pauseOnInteraction: true,
  getInterval: (_item, index) => index === 1 ? interval * 1.5 : interval
})

const gallery = new PageView({
  viewportElement,
  plugins: [autoplay],
  // slideCount, slideRenderer, ...
})

new AutoplayUI({
  autoplay,
  container: controls,
  progressBar: true,
  circularCountdown: true,
  numericCountdown: true
})`,
  mount: (context) => {
    let interval = 2200;
    const autoplay = Autoplay.create({
      interval,
      loop: true,
      pauseOnInteraction: true,
      endAction: "stop",
      close: () => context.diagnostics.log("close end action requested"),
      getInterval: (_item, index) => (index === 1 ? interval * 1.5 : interval),
    });
    const result = createGallery(context, { plugins: [autoplay] });
    const toolbar = document.createElement("div");
    toolbar.className = "autoplay-toolbar";
    context.surface.append(toolbar);
    const autoplayUI = new AutoplayUI({
      autoplay,
      container: toolbar,
      progressBar: true,
      circularCountdown: true,
      numericCountdown: true,
    });

    const select = document.createElement("select");
    select.setAttribute("aria-label", "Autoplay interval");
    for (const milliseconds of [1200, 2200, 4000]) {
      const option = document.createElement("option");
      option.value = String(milliseconds);
      option.textContent = `${(milliseconds / 1000).toFixed(1)} s interval`;
      option.selected = milliseconds === interval;
      select.append(option);
    }
    select.addEventListener("change", () => {
      interval = Number(select.value);
      autoplay.configure({ interval });
    });
    const endSelect = document.createElement("select");
    endSelect.setAttribute("aria-label", "Autoplay end action");
    for (const action of ["stop", "rewind", "close"] as const) {
      const option = document.createElement("option");
      option.value = action;
      option.textContent = `End: ${action}`;
      endSelect.append(option);
    }
    endSelect.addEventListener("change", () => {
      const endAction = endSelect.value as AutoplayEndAction;
      autoplay.configure({ endAction, loop: false });
    });
    const interaction = document.createElement("label");
    interaction.className = "demo-check";
    const interactionInput = document.createElement("input");
    interactionInput.type = "checkbox";
    interactionInput.checked = true;
    interactionInput.addEventListener("change", () =>
      autoplay.configure({ pauseOnInteraction: interactionInput.checked }),
    );
    interaction.append(interactionInput, " Pause on interaction");
    context.controls.append(
      control("▶ Play", () => autoplay.play()),
      control("Pause", () => autoplay.pause()),
      control("Resume", () => autoplay.resume()),
      control("Stop", () => autoplay.stop()),
      select,
      endSelect,
      interaction,
    );
    standardControls(context, result.gallery);
    context.diagnostics.log("native @pixeleafjs/autoplay installed");
    return {
      destroy: () => {
        autoplayUI.destroy();
        result.destroy();
      },
      setActive: (active) => autoplay.setActive(active),
    };
  },
};
