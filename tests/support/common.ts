import { ImageContent, hasZoomState, type SlideId } from "@pixeleafjs/core";
import {
  PageView,
  type PageSlide,
  type PageViewDiagnostics,
  type PageViewOptions,
} from "@pixeleafjs/page-view";
import { ClassicUI } from "@pixeleafjs/preset-classic";
import { ZoomView, type ZoomViewOptions } from "@pixeleafjs/zoom-view";

export interface DemoPhoto {
  id: string;
  src: string;
  width: number;
  height: number;
  alt: string;
  caption: string;
}

export const photos = [
  {
    id: "forest",
    src: "/assets/forest-landscape.jpg",
    width: 1800,
    height: 1200,
    alt: "Sunlight passing through a green forest",
    caption: "Forest light",
  },
  {
    id: "mountain",
    src: "/assets/mountain-portrait.jpg",
    width: 900,
    height: 1350,
    alt: "Mountain valley at sunset",
    caption: "Mountain portrait",
  },
  {
    id: "lake",
    src: "/assets/lake-square.jpg",
    width: 1200,
    height: 1200,
    alt: "Quiet lake surrounded by mountains",
    caption: "Still water",
  },
  {
    id: "ridge",
    src: "/assets/ridge-panorama.jpg",
    width: 2000,
    height: 700,
    alt: "Panoramic rocky mountain ridge",
    caption: "Panoramic ridge",
  },
  {
    id: "woods",
    src: "/assets/woods-landscape.jpg",
    width: 1600,
    height: 1067,
    alt: "Misty woods",
    caption: "Misty morning",
  },
  {
    id: "coast",
    src: "/assets/coast-portrait.jpg",
    width: 900,
    height: 1200,
    alt: "Person overlooking a rugged coast",
    caption: "Coastal path",
  },
  {
    id: "small",
    src: "/assets/forest-small.jpg",
    width: 480,
    height: 320,
    alt: "Small forest photograph",
    caption: "Small original",
  },
] satisfies [DemoPhoto, ...DemoPhoto[]];

export function fixtureAt<T>(items: readonly T[], index: number): T {
  const item = items[index];
  if (item === undefined) throw new RangeError(`Missing fixture at index ${index}`);
  return item;
}

export interface ExampleInstance {
  destroy(): void;
  setActive?(active: boolean): void;
}

export interface ExampleContext {
  surface: HTMLElement;
  controls: HTMLElement;
  diagnostics: Diagnostics;
}

export interface ExampleDefinition {
  slug: string;
  source?: string;
  mount(context: ExampleContext): ExampleInstance;
}

export class Diagnostics {
  readonly #rows = new Map<string, HTMLElement>();
  readonly #events: HTMLOListElement;
  readonly #pending = new Map<string, string>();
  #frame = 0;
  #destroyed = false;

  constructor(readonly root: HTMLElement) {
    const values = document.createElement("dl");
    values.className = "diagnostics-values";
    this.#events = document.createElement("ol");
    this.#events.className = "diagnostics-events";
    root.replaceChildren(values, this.#events);
    for (const name of ["Index", "Stable ID", "Zoom", "Mounted", "Cache", "Pending", "Plugins"]) {
      const row = document.createElement("div");
      const term = document.createElement("dt");
      const value = document.createElement("dd");
      term.textContent = name;
      value.textContent = "—";
      row.append(term, value);
      values.append(row);
      this.#rows.set(name, value);
    }
  }

  update(value: Partial<PageViewDiagnostics> & { zoom?: number; id?: SlideId }): void {
    if (this.#destroyed) return;
    const entries: Array<[string, string]> = [
      ["Index", value.currentIndex === undefined ? "—" : String(value.currentIndex)],
      ["Stable ID", String(value.currentId ?? value.id ?? "—")],
      ["Zoom", value.zoom === undefined ? "—" : value.zoom.toFixed(3)],
      ["Mounted", value.mountedSlides === undefined ? "—" : String(value.mountedSlides)],
      ["Cache", value.cachedSlides === undefined ? "—" : String(value.cachedSlides)],
      ["Pending", value.pendingRequests === undefined ? "—" : String(value.pendingRequests)],
      ["Plugins", value.activePlugins?.join(", ") || "none"],
    ];
    for (const [name, result] of entries) this.#pending.set(name, result);
    if (!this.#frame) this.#frame = requestAnimationFrame(() => this.#flush());
  }

  log(message: string): void {
    if (this.#destroyed) return;
    const item = document.createElement("li");
    const time = document.createElement("time");
    const text = document.createElement("span");
    time.textContent = new Date().toLocaleTimeString([], { hour12: false });
    text.textContent = message;
    item.append(time, text);
    this.#events.prepend(item);
    while (this.#events.children.length > 8) this.#events.lastElementChild?.remove();
  }

  #flush(): void {
    this.#frame = 0;
    for (const [name, result] of this.#pending) {
      const row = this.#rows.get(name);
      if (row && row.textContent !== result) row.textContent = result;
    }
    this.#pending.clear();
  }

  destroy(): void {
    this.#destroyed = true;
    if (this.#frame) cancelAnimationFrame(this.#frame);
    this.#pending.clear();
  }
}

export function createZoom(
  photo: DemoPhoto = photos[0],
  options: Partial<ZoomViewOptions> & { knownDimensions?: boolean } = {},
): ZoomView {
  const { knownDimensions = true, ...zoomOptions } = options;
  const content = new ImageContent({
    src: photo.src,
    ...(knownDimensions ? { width: photo.width, height: photo.height } : {}),
    alt: photo.alt,
  });
  return new ZoomView({
    content,
    maxZoomLevel: 4,
    gesturePolicy: "cooperative",
    ...zoomOptions,
  });
}

export interface GalleryResult extends ExampleInstance {
  gallery: PageView;
  viewport: HTMLElement;
}

export function createGallery(
  context: ExampleContext,
  options: Partial<PageViewOptions> = {},
  ui: boolean | ((slide: PageSlide) => string) = true,
): GalleryResult {
  const viewport = document.createElement("div");
  viewport.className = "demo-viewport";
  viewport.setAttribute("aria-label", "Interactive gallery. Focus to use arrow keys.");
  context.surface.append(viewport);
  const defaults: PageViewOptions = {
    viewportElement: viewport,
    slideCount: photos.length,
    getSlideId: (index) => fixtureAt(photos, index).id,
    slideRenderer: ({ index }) => createZoom(fixtureAt(photos, index)),
    preload: [1, 2],
    cache: { maxItems: 8 },
  };
  // Preserve live getters such as the crossfade range instead of sampling them on mount.
  const gallery = new PageView(
    Object.defineProperties(defaults, Object.getOwnPropertyDescriptors(options)),
  );
  const defaultUI = ui
    ? new ClassicUI({
        gallery,
        caption:
          typeof ui === "function"
            ? ui
            : (slide) => photos[slide.index]?.caption ?? String(slide.id),
      })
    : undefined;
  const subscriptions: Array<() => void> = [];
  let zoomSubscription: (() => void) | undefined;
  subscriptions.push(
    gallery.on("diagnostics", (value) => {
      const content = gallery.currSlide?.content;
      context.diagnostics.update(
        hasZoomState(content) ? { ...value, zoom: content.state.value.zoom } : value,
      );
    }),
  );
  subscriptions.push(
    gallery.on("renderstart", ({ id, priority }) =>
      context.diagnostics.log(`${priority} request: ${String(id)}`),
    ),
  );
  subscriptions.push(
    gallery.on("change", ({ index, id, slide }) => {
      context.diagnostics.log(`change → ${index} (${String(id)})`);
      zoomSubscription?.();
      zoomSubscription = undefined;
      if (hasZoomState(slide.content)) {
        zoomSubscription = slide.content.state.subscribe(
          (state) => {
            context.diagnostics.update({ ...gallery.diagnostics, zoom: state.zoom });
          },
          { immediate: true },
        );
      } else {
        context.diagnostics.update(gallery.diagnostics);
      }
    }),
  );
  context.diagnostics.update(gallery.diagnostics);
  return {
    gallery,
    viewport,
    destroy: () => {
      zoomSubscription?.();
      for (const unsubscribe of subscriptions) unsubscribe();
      defaultUI?.destroy();
      gallery.destroy();
    },
  };
}

export function control(label: string, action: () => void, className = ""): HTMLButtonElement {
  const button = document.createElement("button");
  button.type = "button";
  button.className = `demo-control ${className}`.trim();
  button.textContent = label;
  button.addEventListener("click", action);
  return button;
}

export function counter(gallery: PageView): HTMLElement {
  const output = document.createElement("output");
  output.className = "demo-counter";
  const update = (): void => {
    output.textContent = `${gallery.currIndex + 1} / ${gallery.slideCount}`;
  };
  gallery.on("change", update);
  gallery.on("collectionchange", update);
  update();
  return output;
}

export function standardControls(context: ExampleContext, gallery: PageView): void {
  context.controls.append(
    control("← Previous", () => gallery.prev()),
    counter(gallery),
    control("Next →", () => gallery.next()),
  );
}
