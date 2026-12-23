import "@pixeleafjs/autoplay/style.css";
import "@pixeleafjs/preset-classic/style.css";
import { Diagnostics, photos, type ExampleDefinition } from "./common.js";
import { classicLightboxExample } from "./01-classic-lightbox.js";
import { standaloneZoomExample } from "./02-standalone-zoom.js";
import { inlineGalleryExample } from "./03-inline-gallery.js";
import { mixedMediaExample } from "./04-mixed-media.js";
import { virtualGalleryExample } from "./05-virtual-gallery.js";
import { asyncMetadataExample } from "./06-async-metadata.js";
import { unknownDimensionsExample } from "./07-unknown-dimensions.js";
import { headlessUiExample } from "./08-headless-ui.js";
import { rtlExample } from "./09-rtl.js";
import { crossfadeExample } from "./10-crossfade.js";
import { historyExample } from "./11-history.js";
import { autoplayExample } from "./12-autoplay.js";
import { dynamicCollectionsExample } from "./13-dynamic-collections.js";
import { presetsExample } from "./14-presets.js";

// No presentation shell or remote assets are needed to exercise the public APIs.
function mount(definition: ExampleDefinition): void {
  const article = document.createElement("article");
  article.className = "example";
  article.id = definition.slug;
  const surface = document.createElement("div");
  surface.className = "example__surface";
  const controls = document.createElement("div");
  controls.className = "example__controls";
  const reset = document.createElement("button");
  reset.className = "reset-button";
  reset.textContent = "Remount";
  const status = document.createElement("div");
  status.dataset.role = "diagnostics";
  article.append(surface, controls, status, reset);
  document.body.append(article);
  function start(): () => void {
    if (definition.slug === "classic-lightbox") {
      const grid = document.createElement("div");
      grid.className = "thumbnail-grid";
      grid.dataset.pixeleafGallery = "lightbox";
      for (const photo of photos.slice(0, 6)) {
        const a = document.createElement("a");
        a.href = photo.src;
        a.dataset.pixeleafWidth = String(photo.width);
        a.dataset.pixeleafHeight = String(photo.height);
        a.dataset.pixeleafCaption = photo.caption;
        const img = new Image();
        img.src = photo.src;
        img.alt = photo.alt;
        a.append(img);
        grid.append(a);
      }
      surface.append(grid);
      const link = document.createElement("a");
      link.href = "/assets/ridge-panorama.jpg";
      link.dataset.openSlide = "3";
      link.textContent = "Open the panoramic photograph";
      controls.append(link);
    }
    const diagnostics = new Diagnostics(status);
    const instance = definition.mount({ surface, controls, diagnostics });
    article.dataset.initialized = "true";
    return () => {
      instance.destroy();
      diagnostics.destroy();
      surface.replaceChildren();
      controls.replaceChildren();
      status.replaceChildren();
    };
  }
  let stop: (() => void) | undefined;
  const observer =
    typeof IntersectionObserver === "undefined"
      ? undefined
      : new IntersectionObserver((entries, owner) => {
          if (!entries.some((entry) => entry.isIntersecting)) return;
          owner.disconnect();
          stop = start();
        });
  if (observer) observer.observe(article);
  else stop = start();
  reset.onclick = () => {
    observer?.disconnect();
    stop?.();
    stop = start();
  };
  window.addEventListener(
    "pagehide",
    () => {
      observer?.disconnect();
      stop?.();
    },
    { once: true },
  );
}
for (const fixture of [
  classicLightboxExample,
  standaloneZoomExample,
  inlineGalleryExample,
  mixedMediaExample,
  virtualGalleryExample,
  asyncMetadataExample,
  unknownDimensionsExample,
  headlessUiExample,
  rtlExample,
  crossfadeExample,
  historyExample,
  autoplayExample,
  dynamicCollectionsExample,
  presetsExample,
])
  mount(fixture);
