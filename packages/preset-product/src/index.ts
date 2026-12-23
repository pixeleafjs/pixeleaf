import defaults from "./defaults.json";
import {
  createPreset,
  composeReader,
  type PresetSession,
  type ReaderSettings,
  type PresetGallery,
} from "@pixeleafjs/preset-core";
/** Configuration for the Product preset. */
export interface ProductOptions extends ReaderSettings {
  /** Include the zoom range input beside the step buttons. Defaults to true. */
  slider?: boolean;
}
/** Mount a non-looping product viewer with a filmstrip and zoom slider. */
export function createProductGallery(options: ProductOptions): PresetGallery {
  const settings = { ...defaults, ...options };
  return createPreset(settings, {
    wheelZoom: true,
    build(session) {
      const { make, current } = session.ui;
      const { scope, gallery, strip } = session;
      composeReader(session, settings, "product", (toolbar) => {
        toolbar.stage.prepend(strip);
        const name = make("span", "pl-photo-name");
        toolbar.bar.append(name, toolbar.controls);
        toolbar.scale = (minus, plus, level, fit) => {
          fit.className = "pl-photo-fit";
          const scale = make("div", "pl-photo-scale");
          const slider = settings.slider ? createSlider(session) : undefined;
          scale.append(minus);
          if (slider) scale.append(slider);
          scale.append(plus, level, fit);
          toolbar.controls.after(scale);
          return slider;
        };
        let selected: string | undefined;
        scope.add(
          gallery.on("change", ({ index }) => {
            const item = session.photo(index);
            if (selected === item.id) return;
            selected = item.id;
            current(session)?.reset();
            name.textContent = item.title ?? "";
          }),
        );
      });
    },
  });
}
function createSlider(session: PresetSession) {
  const { make, current } = session.ui;
  const slider = make("input", "pl-photo-slider");
  slider.type = "range";
  slider.step = "0.001";
  slider.disabled = true;
  slider.setAttribute("aria-label", "Zoom");
  slider.oninput = () => current(session)?.zoomTo(slider.valueAsNumber, undefined, { clamp: true });
  return slider;
}
