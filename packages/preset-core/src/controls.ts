import { ZoomView } from "@pixeleafjs/zoom-view";
import type { ResourceScope } from "@pixeleafjs/core";
import { ActionPanel, createIcon, type IconName } from "@pixeleafjs/ui";
import type { PresetPhoto, PresetSettings, PresetSession } from "./types.js";
import defaults from "./defaults.json";

/** Create a detached element with the given class and plain text.
 * @typeParam K - HTML tag that determines the returned element type. */
export function make<K extends keyof HTMLElementTagNameMap>(
  tag: K,
  className: string,
  text = "",
): HTMLElementTagNameMap[K] {
  const node = document.createElement(tag);
  node.className = className;
  node.textContent = text;
  return node;
}
export type SymbolName = IconName;
/** Controls available to one layout, independent of the chosen preset. */
export interface PresetControls {
  /** Create an owned button with an accessible label and an icon. */
  button: (label: string, symbol: IconName, action: () => void) => HTMLButtonElement;
  /** Whether the layout should offer sharing. */
  readonly shareEnabled: boolean;
  /** Whether the layout should offer native fullscreen when available. */
  readonly fullscreenEnabled: boolean;
  /** Recognize buttons created for this session when forwarding keyboard input. */
  ownsButton: (target: EventTarget) => boolean;
  /** Render an SVG using the supplied override or the built-in path. */
  icon: (name: IconName) => SVGElement;
  /** Create a dismissible menu and register its cleanup in the supplied scope. */
  actionPanel: (scope: ResourceScope, host: HTMLElement) => ActionPanel;
  /** Create a typed HTML element with optional plain text. */
  make: typeof make;
  /** Create a lazy preview with the original aspect ratio. */
  thumbnail: typeof thumbnail;
  /** Return the mounted zoom view when the selected slide has one. */
  current: typeof current;
  /** Build a click action that multiplies the current zoom within its limits. */
  step: typeof step;
  /** Observe the selected image until replacement or session teardown. */
  watchZoom: typeof watchZoom;
  /** Bind play, elapsed progress and remaining time to the session player. */
  playback: typeof playback;
  /** Return a fullscreen toggle and report rejected requests to the layout. */
  fullscreen: typeof fullscreen;
  /** Format the zero-based index as a one-based position and total. */
  count: typeof count;
}
export function controls({
  icons,
  share,
  fullscreen: allowFullscreen,
}: PresetSettings): PresetControls {
  const owned = new WeakSet<EventTarget>();
  function icon(name: SymbolName) {
    return createIcon(name, icons?.[name]);
  }
  function button(label: string, symbol: SymbolName, action: () => void) {
    const node = make("button", "pl-photo-" + symbol);
    owned.add(node);
    node.type = "button";
    node.setAttribute("aria-label", label);
    node.title = label;
    node.append(icon(symbol));
    node.onclick = action;
    return node;
  }
  function actionPanel(scope: ResourceScope, host: HTMLElement) {
    return new ActionPanel(scope, host, icon);
  }
  return {
    button,
    shareEnabled: share ?? defaults.common.share,
    fullscreenEnabled: allowFullscreen ?? defaults.common.fullscreen,
    ownsButton: (target: EventTarget) => owned.has(target),
    icon,
    actionPanel,
    make,
    thumbnail,
    current,
    step,
    watchZoom,
    playback,
    fullscreen,
    count,
  };
}
// Keep a cropped article preview at the gesture engine's resting scale.
export function fitPreview(zoom: ZoomView, item: PresetPhoto, root: HTMLElement) {
  const fit = () => {
    const size = zoom.viewportSize;
    if (!size.width || !size.height) return;
    if (root.matches(":fullscreen") || root.contains(document.fullscreenElement)) {
      zoom.setContentSize({ width: item.width, height: item.height });
      return;
    }
    const scale = Math.max(size.width / item.width, size.height / item.height);
    zoom.setContentSize({ width: size.width / scale, height: size.height / scale });
  };
  zoom.on("ready", () => {
    fit();
    const observer = new ResizeObserver(fit);
    // A cached image can become ready during the viewport's own resize delivery.
    const frame = requestAnimationFrame(() => observer.observe(zoom.element));
    zoom.on("destroy", () => {
      cancelAnimationFrame(frame);
      observer.disconnect();
    });
  });
}

/** Return the current ZoomView or undefined while no photo is mounted. */
export function current({ gallery }: PresetSession): ZoomView | undefined {
  const view = gallery.currSlide?.content;
  return view instanceof ZoomView ? view : undefined;
}
/** Return an action that scales the selected view and clamps the result. */
export function step(session: PresetSession, scale: number): () => void {
  return () => {
    const view = current(session);
    if (view) view.zoomTo(view.zoom * scale, undefined, { clamp: true });
  };
}
/** Clear the display on selection, then subscribe when the image becomes ready. */
export function watchZoom(
  { scope, gallery }: PresetSession,
  render: (
    state:
      | {
          /** Current image scale, with one at native size. */
          zoom: number;
          /** Lowest selectable scale. */
          min: number;
          /** Highest selectable scale. */
          max: number;
          /** Whether scale is within 0.001 of the initial zoom. */
          atFit: boolean;
        }
      | undefined,
  ) => void,
): void {
  let stop: (() => void) | undefined;
  scope.add(
    gallery.on("change", ({ slide }) => {
      stop?.();
      const view = slide.content;
      if (!(view instanceof ZoomView)) return;
      render(undefined);
      const watch = () => {
        stop = view.state.subscribe(
          ({ zoom }) =>
            render({ zoom, ...view.zoomRange, atFit: Math.abs(zoom - view.initialZoom) < 0.001 }),
          { immediate: true },
        );
      };
      if (ready.has(view)) watch();
      else stop = view.once("ready", watch);
    }),
  );
  scope.add(() => stop?.());
}
export const ready = new WeakSet<ZoomView>();
/** Build session playback controls. The elapsed callback receives a fraction while playing. */
export function playback(
  { player, ui, scope }: PresetSession,
  prefix: string,
  elapsed?: (value: number | undefined) => void,
): {
  /** Toggle playback intent. */
  play: HTMLButtonElement;
  /** Elapsed fraction of the interval. */
  progress: HTMLProgressElement;
  /** Remaining whole seconds. */
  time: HTMLSpanElement;
} {
  const play = ui.button("Play slideshow", "play", () => player.toggle());
  const time = make("span", prefix + "-time");
  time.setAttribute("role", "timer");
  const progress = make("progress", prefix + "-progress");
  progress.max = 1;
  progress.setAttribute("aria-label", "Slide progress");
  let playing: boolean | undefined;
  scope.add(
    player.subscribe(
      (state) => {
        play.hidden = !state.available;
        progress.hidden = time.hidden = !state.duration;
        progress.value = state.progress;
        elapsed?.(state.playing ? state.progress : undefined);
        const seconds = String(Math.ceil(state.remaining / 1000)) + " s";
        if (time.textContent !== seconds) time.textContent = seconds;
        const label = state.playing ? "Pause slideshow" : "Play slideshow";
        if (playing === state.playing) return;
        playing = state.playing;
        play.title = label;
        play.setAttribute("aria-label", label);
        play.replaceChildren(ui.icon(state.playing ? "pause" : "play"));
      },
      { immediate: true },
    ),
  );
  return { play, progress, time };
}
/** Toggle the dialog or host fullscreen state and notify the caller if the request fails. */
export function fullscreen(
  { ui, host, dialog, scope }: PresetSession,
  failed: () => void,
  before?: () => void,
): HTMLButtonElement {
  const toggle = async () => {
    before?.();
    if (dialog) await dialog.toggleFullscreen();
    else if (document.fullscreenElement === host) await document.exitFullscreen();
    else await host.requestFullscreen();
  };
  const full = ui.button("Enter fullscreen", "expand", () => {
    toggle().catch(() => {
      if (!scope.disposed) failed();
    });
  });
  const update = () => {
    const active = document.fullscreenElement === host;
    full.title = active ? "Exit fullscreen" : "Enter fullscreen";
    full.setAttribute("aria-label", full.title);
    full.replaceChildren(
      ui.icon(active ? "shrink" : "expand"),
      make("span", "pl-photo-full-label", full.title),
    );
    if (!dialog) host.classList.toggle("pl-photo-lightbox", active);
  };
  scope.listen(document, "fullscreenchange", update);
  update();
  return full;
}
/** Return a padded one-based position and total for display. */
export function count(index: number, total: number): string {
  const format = (n: number) => String(n).padStart(2, "0");
  return format(index + 1) + " / " + format(total);
}
export function reveal(strip: HTMLElement) {
  const current = strip.querySelector("[aria-current=true]");
  if (!current || strip.hidden) return;
  const box = strip.getBoundingClientRect();
  const target = current.getBoundingClientRect();
  if (target.left < box.left) strip.scrollLeft += target.left - box.left;
  else if (target.right > box.right) strip.scrollLeft += target.right - box.right;
  if (target.top < box.top) strip.scrollTop += target.top - box.top;
  else if (target.bottom > box.bottom) strip.scrollTop += target.bottom - box.bottom;
}
/** Use a placeholder URL when supplied and defer loading until near the viewport. */
export function thumbnail(item: PresetPhoto): HTMLImageElement {
  const image = make("img", "");
  image.src = item.placeholderSrc ?? item.src;
  image.alt = item.alt ?? "";
  image.loading = "lazy";
  image.width = item.width;
  image.height = item.height;
  return image;
}
