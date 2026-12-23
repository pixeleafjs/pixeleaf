import { isInteractiveTarget, ImageContent, ResourceScope } from "@pixeleafjs/core";
import { PageView } from "@pixeleafjs/page-view";
import { ZoomView } from "@pixeleafjs/zoom-view";
import { GalleryDialog } from "@pixeleafjs/dialog";
import { ThumbnailPlugin } from "@pixeleafjs/plugins";
import { Autoplay } from "@pixeleafjs/autoplay";
import defaults from "./defaults.json";
import { controls, fitPreview, make, ready, reveal, thumbnail } from "./controls.js";
import type { PresetLayout, PresetPhoto, PresetSession, PresetSettings, Visit } from "./types.js";

type Failure = { error: unknown };
// Session owners propagate the first failure after giving each owner a chance to release resources.
export function release(steps: (() => void)[], failure?: Failure) {
  for (const step of steps) {
    try {
      step();
    } catch (error) {
      if (!failure) failure = { error };
      else console.error("Additional preset teardown failed", error);
    }
  }
  return failure;
}

export function at(items: readonly PresetPhoto[], index: number) {
  const item = items[index];
  if (!item) throw new RangeError("Invalid photo index");
  return item;
}

interface SessionInput {
  root: HTMLElement;
  layout: PresetLayout;
  settings: PresetSettings;
  items: readonly PresetPhoto[];
  index: number;
  mode: "inline" | "modal";
  launch?: PresetSession["launch"];
  visit?: Visit | undefined;
  previews?: Map<string, HTMLImageElement> | undefined;
}
export function createSession(input: SessionInput): PresetSession {
  const {
    root,
    layout,
    settings,
    items,
    index,
    launch,
    visit,
    previews = new Map<string, HTMLImageElement>(),
  } = input;
  const modal = input.mode === "modal";
  const scope = new ResourceScope();
  const ui = controls(settings);
  const frame = make("div", "pl-photo-view");
  if (layout.crop) frame.classList.add("pl-photo-cover");
  const strip = make("div", "pl-photo-strip");
  const label = settings.ariaLabel ?? defaults.common.ariaLabel;
  frame.setAttribute("role", "group");
  frame.setAttribute("aria-label", label);
  const rtl = settings.rtl ?? getComputedStyle(root).direction === "rtl";
  const loop = settings.loop ?? defaults.common.loop;
  const player = Autoplay.create({
    autoStart: false,
    interval: settings.interval ?? defaults.common.interval,
    loop,
    pauseOnInteraction: true,
  });
  const thumbs = ThumbnailPlugin.create({
    container: strip,
    render: ({ index }) => thumbnail(at(items, index)),
  });
  let dialog: GalleryDialog | undefined;
  const gallery: PageView = new PageView({
    viewportElement: frame,
    slideCount: items.length,
    initialIndex: index,
    keyboard: settings.keyboard ?? defaults.common.keyboard,
    plugins: [player, thumbs, ...(visit ? [visit.plugin] : [])],
    rtl,
    loop,
    preload: 1,
    cache: { maxItems: 1 },
    getSlideId: (index) => at(items, index).id,
    slideRenderer: renderer(
      input,
      frame,
      () => gallery,
      () => dialog,
    ),
  });
  gallery.on("destroy", () => scope.dispose());
  try {
    if (modal) dialog = createDialog(gallery, label, items, previews);
    const host = dialog?.viewportElement ?? make(layout.figure ? "figure" : "div", "");
    if (!modal) root.append(host);
    scope.add(() => {
      if (!modal) host.remove();
    });
    host.dir = rtl ? "rtl" : "ltr";
    host.classList.add("pl-preset");
    const session = {
      scope,
      host,
      previews,
      frame,
      strip,
      player,
      gallery,
      dialog,
      items,
      ui,
      launch,
      photo: (index: number) => at(items, index),
    };
    layout.build(session, visit);
    if (scope.disposed) throw new Error("Session destroyed during initialization");
    bindKeyboard(session);
    observeSession(session);
    return session;
  } catch (error) {
    release([() => (dialog ? dialog.destroy() : gallery.destroy())], { error });
    throw error;
  }
}

function renderer(
  input: SessionInput,
  frame: HTMLElement,
  getGallery: () => PageView,
  getDialog: () => GalleryDialog | undefined,
) {
  const { items, layout, root, launch, settings } = input;
  const modal = input.mode === "modal";
  return ({ index }: { index: number }) => {
    const item = at(items, index);
    const zoom = new ZoomView({
      content: new ImageContent(item),
      wheelMode: modal && layout.wheelZoom ? "zoom" : "auto",
      gesturePolicy: !(settings.gestures ?? defaults.common.gestures)
        ? "none"
        : modal
          ? "all"
          : "cooperative",
      initialZoom: "fit",
      allowZoomOutToOriginal: modal || !layout.figure,
      closeOnVerticalDrag: modal,
      pinchToClose: modal,
    });
    zoom.on("ready", () => ready.add(zoom));
    if (!modal && layout.crop) fitPreview(zoom, item, root);
    if (launch && layout.crop)
      zoom.on("tap", () => {
        if (
          getGallery().currSlide?.content === zoom &&
          !getGallery().isMoving &&
          !document.fullscreenElement
        )
          launch(frame);
      });
    if (modal)
      zoom.on("closeintent", ({ reason }) => {
        if (getGallery().currSlide?.content === zoom)
          getDialog()?.close(reason).catch(console.error);
      });
    return zoom;
  };
}
function createDialog(
  gallery: PageView,
  label: string,
  items: readonly PresetPhoto[],
  previews: Map<string, HTMLImageElement>,
) {
  return new GalleryDialog({
    view: gallery,
    ariaLabel: label,
    closeOnBackdrop: true,
    getTransitionImage() {
      const view = gallery.currSlide?.content;
      if (
        !(view instanceof ZoomView) ||
        gallery.isMoving ||
        Math.abs(view.zoom - view.initialZoom) > 0.01
      )
        return;
      const item = at(items, gallery.currIndex);
      return {
        image: view.contentElement.querySelector("img") ?? undefined,
        thumbnail: previews.get(item.id),
        width: item.width,
        height: item.height,
      };
    },
  });
}
function bindKeyboard({ gallery, scope, host, frame, ui }: PresetSession) {
  if (gallery.options.keyboard)
    scope.listen(host, "keydown", (event) => {
      if (
        !(event instanceof KeyboardEvent) ||
        event.defaultPrevented ||
        event.isComposing ||
        event.altKey ||
        event.metaKey ||
        event.ctrlKey ||
        event.shiftKey ||
        !(event.target instanceof Node) ||
        frame.contains(event.target) ||
        (isInteractiveTarget(event) &&
          (!ui.ownsButton(event.target) ||
            (event.target instanceof Element &&
              event.target.closest("[data-pixeleaf-gesture=none]"))))
      )
        return;
      if (event.key !== "ArrowLeft" && event.key !== "ArrowRight") return;
      if (!frame.dispatchEvent(new KeyboardEvent("keydown", { key: event.key, cancelable: true })))
        event.preventDefault();
    });
}
function observeSession({ scope, host, strip, player, gallery, dialog }: PresetSession) {
  const resize = new ResizeObserver(() => reveal(strip));
  scope.add(() => resize.disconnect());
  resize.observe(strip);
  scope.add(gallery.on("change", () => reveal(strip)));
  if (!dialog) {
    gallery.mount(host);
    if (typeof IntersectionObserver !== "undefined") {
      const visibility = new IntersectionObserver((entries) =>
        player.setActive(Boolean(entries[0]?.isIntersecting)),
      );
      scope.add(() => visibility.disconnect());
      visibility.observe(host);
    }
  }
}
