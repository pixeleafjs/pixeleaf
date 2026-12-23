// Compiled against built package exports only. No test runner or DOM setup.
import { Autoplay, AutoplayUI } from "@pixeleafjs/autoplay";
import Pixeleaf, { PixeleafLightbox, enhanceGalleries } from "@pixeleafjs/preset-classic";
import {
  FilterRegistry,
  ImageContent,
  ResourceScope,
  type Filter,
  type VideoData,
  type Plugin,
  type SlideEventSource,
  type ZoomControls,
} from "@pixeleafjs/core";
import { GalleryDialog } from "@pixeleafjs/dialog";
import { calculateZoomLevels } from "@pixeleafjs/gestures";
import { HistoryPlugin } from "@pixeleafjs/history";
import { PageView, type SlideRenderer } from "@pixeleafjs/page-view";
import { DeepZoomContent, ThumbnailPlugin } from "@pixeleafjs/plugins";
import { ClassicUI } from "@pixeleafjs/preset-classic";
import { ZoomView } from "@pixeleafjs/zoom-view";

// Each key selects both its value and its context.
const filters = new FilterRegistry<{ caption: Filter<string, { id: number }> }>();
filters.add("caption", (value, { id }) => value.toUpperCase() + String(id));
const caption: string = filters.apply("caption", "Lake", { id: 1 });
// @ts-expect-error The context expects a numeric ID.
filters.apply("caption", "Lake", { id: "1" });
// @ts-expect-error The filter preserves a string value.
filters.apply("caption", 1, { id: 1 });
// @ts-expect-error Registration must preserve the value type.
filters.add("caption", () => false);

const zoom = new ZoomView({ content: new ImageContent({ src: "lake.jpg", alt: caption }) });
const controls: ZoomControls = zoom;
const events: SlideEventSource = zoom;
events.on("navigationend", ({ velocity }) => velocity.toFixed());
// @ts-expect-error Consumers cannot write through a zoom observation.
controls.state.value.zoom = 3;

const slideRenderer: SlideRenderer = ({ signal, viewportSize }) => {
  signal.throwIfAborted();
  const levels = calculateZoomLevels({ width: 800, height: 600 }, viewportSize);
  controls.zoomTo(levels.fit);
  return Promise.resolve(zoom);
};
// The event target and event name need no explicit type arguments.
const scope = new ResourceScope();
scope.listen(document, "click", () => {});
const observer: Plugin<PageView> = {
  name: "observe",
  setup({ host, signal }) {
    const unsubscribe = host.on("change", () => {});
    signal.addEventListener("abort", unsubscribe, { once: true });
  },
};
const autoplay = Autoplay.create({ interval: 5000 });
const gallery = new PageView({
  viewportElement: document.body,
  slideCount: 2,
  slideRenderer,
  plugins: [
    autoplay,
    observer,
    HistoryPlugin.create(),
    ThumbnailPlugin.create({
      container: document.body,
      render: ({ index }) => document.createTextNode(String(index)),
    }),
  ],
});
gallery.listenerCount("change");
gallery.on("error", ({ retry }) => retry());
gallery.on("navigationstart", ({ to }) => to.toFixed());
// @ts-expect-error Readiness belongs to ZoomView.
gallery.on("ready", () => {});
// @ts-expect-error A number is not a renderable slide.
export const invalid: SlideRenderer = () => Promise.resolve(42);
// @ts-expect-error An interval is measured in milliseconds.
autoplay.configure({ interval: "5s" });

const dialog = new GalleryDialog({ view: gallery });
new ClassicUI({ gallery, dialog });
new ClassicUI({
  gallery,
  dialog,
  autoplay,
  thumbnails: document.createElement("div"),
  details: () => ({ description: "Lake", shareUrl: new URL("https://example.org") }),
});
new AutoplayUI({ autoplay, container: document.body });
new DeepZoomContent({ width: 800, height: 600, maxLevel: 1, getTileUrl: ({ x }) => String(x) });
const classic = new Pixeleaf({ items: [{ src: "lake.jpg", caption }] });
new PixeleafLightbox(
  [...document.links].filter(
    (link): link is HTMLAnchorElement => link instanceof HTMLAnchorElement,
  ),
  { loop: true },
);
const dispose = enhanceGalleries();
dispose();
const off = classic.pageView.on("change", ({ index }) => console.log(index));
off();
await classic.open();
classic.pageView.goTo(0);
await classic.dialog.close();
classic.destroy();
// @ts-expect-error Unsupported compatibility option.
new Pixeleaf({ items: [], pswpModule: null });
// @ts-expect-error Legacy item aliases are not accepted.
new Pixeleaf({ items: [{ w: 42 }] });
// @ts-expect-error Width is numeric.
new Pixeleaf({ items: [{ width: "800" }] });

import { createMinimalGallery } from "@pixeleafjs/preset-minimal";
import { createEditorialGallery } from "@pixeleafjs/preset-editorial";
import { createProductGallery } from "@pixeleafjs/preset-product";
import { createNewsGallery } from "@pixeleafjs/preset-news";
import { createPreset, type PresetGallery, type PresetPhoto } from "@pixeleafjs/preset-core";
const photos: PresetPhoto[] = [{ id: "lake", src: "lake.jpg", width: 1200, height: 800 }];
for (const create of [
  createMinimalGallery,
  createEditorialGallery,
  createProductGallery,
  createNewsGallery,
]) {
  const instance: PresetGallery = create({ container: "#gallery", items: photos, mode: "both" });
  const release = instance.on("change", ({ index }) => console.log(index));
  instance.setItems(photos);
  await instance.open(0);
  await instance.close();
  release();
  instance.destroy();
}
createPreset(
  { container: "#custom", items: photos },
  {
    build({ host, frame }) {
      host.append(frame);
    },
  },
).destroy();

// Observe controller state through public stores without bypassing validation.
gallery.index.subscribe((index) => index.toFixed());
zoom.state.subscribe((state) => state.zoom.toFixed());
autoplay.state.subscribe((state) => state.remaining.toFixed());
// @ts-expect-error Only PageView can commit a selection.
gallery.index.set(2);
// @ts-expect-error A consumer cannot detach other observers.
autoplay.state.clear();
// @ts-expect-error Zoom snapshots are observations.
zoom.state.value.zoom = 2;
// @ts-expect-error Wheel input is built in, without a marker plugin.
import { MouseWheelZoomPan } from "@pixeleafjs/zoom-view";
void MouseWheelZoomPan;
// @ts-expect-error Direction belongs to PageView.
new ZoomView({ content: new ImageContent({ src: "a" }), rtl: true });
// @ts-expect-error Native video sources have no MIME override.
export const unsupportedVideo: VideoData = { src: "a", type: "video/mp4" };
// @ts-expect-error Only names in the event map are counted.
gallery.listenerCount("ready");
import { createIcon, type IconName } from "@pixeleafjs/ui";
const nextIcon: IconName = "next";
createIcon(nextIcon);
// @ts-expect-error Icon keys are checked against the public action vocabulary.
createIcon("not-an-action");
