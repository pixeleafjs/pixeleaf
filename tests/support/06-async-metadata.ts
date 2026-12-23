import { ResourceScope } from "@pixeleafjs/core";
import {
  control,
  createGallery,
  createZoom,
  photos,
  standardControls,
  fixtureAt,
  type ExampleDefinition,
} from "./common.js";

export const asyncMetadataExample: ExampleDefinition = {
  slug: "async-metadata",
  mount: (context) => {
    const scope = new ResourceScope();
    let latency = 700;
    const result = createGallery(context, {
      slideRenderer: async ({ index, signal }) => {
        await new Promise<void>((resolve, reject) => {
          const timer = globalThis.setTimeout(
            () => {
              signal.removeEventListener("abort", cancel);
              resolve();
            },
            latency + index * 45,
          );
          function cancel(): void {
            clearTimeout(timer);
            reject(signal.reason);
          }
          signal.addEventListener("abort", cancel, { once: true });
        });
        return createZoom(fixtureAt(photos, index));
      },
    });
    const select = document.createElement("select");
    select.setAttribute("aria-label", "Simulated latency");
    for (const value of [150, 700, 1500]) {
      const option = document.createElement("option");
      option.value = String(value);
      option.textContent = `${value} ms latency`;
      option.selected = value === latency;
      select.append(option);
    }
    select.addEventListener("change", () => {
      latency = Number(select.value);
      context.diagnostics.log(`latency set to ${latency} ms`);
    });
    const rapid = control("Rapid next ×4", () => {
      for (let step = 1; step <= 4; step++) {
        scope.timeout(() => {
          const gallery = result.gallery;
          gallery.goTo((gallery.currIndex + 1) % gallery.slideCount);
        }, step * 70);
      }
    });
    context.controls.append(select, rapid);
    standardControls(context, result.gallery);
    return {
      destroy() {
        scope.dispose();
        result.destroy();
      },
    };
  },
};
