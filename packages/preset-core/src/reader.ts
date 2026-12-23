import { InformationPanel, shareLink } from "@pixeleafjs/ui";
import {
  make,
  playback,
  fullscreen,
  current,
  step,
  watchZoom,
  count,
  type SymbolName,
} from "./controls.js";
import defaults from "./defaults.json";
import { at } from "./session.js";
import type { PresetSession, PresetSettings } from "./types.js";

/** Configuration of the shared photo toolbar. */
export interface ReaderSettings extends PresetSettings {
  /** Show previous and next buttons. Defaults to true. */
  navigation?: boolean;
  /** Show zoom controls. Defaults to true. */
  zoom?: boolean;
  /** Include playback progress. Defaults to true. */
  progressBar?: boolean;
  /** Include a slideshow timer. Defaults to true. */
  numericCountdown?: boolean;
  /** Offer an information panel. Defaults to true. */
  information?: boolean;
}
/** Mutable control references passed to the reader composition callback. */
export interface Toolbar {
  /** Container for the image frame and toolbar. */
  stage: HTMLDivElement;
  /** Host for playback, zoom and menu actions. */
  bar: HTMLDivElement;
  /** Navigation controls that the layout must place in its DOM. */
  controls: HTMLDivElement;
  /** Button requesting the preceding photo. */
  previous: HTMLButtonElement;
  /** Button requesting the following photo. */
  next: HTMLButtonElement;
  /** Optional trigger whose visibility follows the caption content. */
  caption?: HTMLButtonElement;
  /** Optional progress element receiving elapsed playback updates. */
  position?: HTMLDivElement;
  /** Place zoom controls and return a range input only when the slider is enabled. */
  scale?: (
    minus: HTMLButtonElement,
    plus: HTMLButtonElement,
    level: HTMLElement,
    fit: HTMLButtonElement,
  ) => HTMLInputElement | undefined;
}
/** Assemble the reader once during layout construction. The session owns controls and subscriptions. */
export function composeReader(
  session: PresetSession,
  options: ReaderSettings,
  name: string,
  compose: (toolbar: Toolbar) => void,
): void {
  // A spread of the caller's object prevents static elimination of disabled features.
  const progressBar = options.progressBar ?? defaults.reader.progressBar;
  const numericCountdown = options.numericCountdown ?? defaults.reader.numericCountdown;
  const { host, dialog, frame, ui } = session;
  host.classList.add("pl-photo-example", "pl-photo-reader", "pl-photo-" + name);
  if (dialog) host.classList.add("pl-photo-lightbox");
  const { button } = ui;
  const layout = make("div", "pl-photo-layout");
  const stage = make("div", "pl-photo-stage");
  const bar = make("div", "pl-photo-header");
  const toolbar = navigation(
    session,
    {
      visible: options.navigation ?? defaults.reader.navigation,
      loop: options.loop ?? defaults.common.loop,
    },
    stage,
    bar,
  );
  host.append(layout);
  layout.append(stage);
  stage.append(frame, bar);

  compose(toolbar);
  if (toolbar.position && !progressBar) toolbar.position.remove();
  addPlayback(session, toolbar, layout, { progressBar, numericCountdown });
  const menu = createMenu(session, toolbar, layout);
  if (options.zoom ?? defaults.reader.zoom) addZoom(session, toolbar, menu);
  if (!toolbar.scale) addThumbnails(session, toolbar, menu);
  if (options.information ?? defaults.reader.information) {
    const info = new InformationPanel(
      session.scope,
      host,
      toolbar.caption ?? null,
      session.gallery,
      ui.icon,
    );
    addInformation(session, { caption: toolbar.caption, info }, menu, layout);
  }
  addSharing(session, menu, options.share ?? ui.shareEnabled);
  const { actions, more, panel } = menu;
  if (actions.childElementCount) bar.append(more);
  bar.append(panel);
  addViewerActions(session, toolbar, more, options.fullscreen ?? ui.fullscreenEnabled);
  if (dialog)
    layout.prepend(
      button("Close gallery", "close", () => {
        dialog.close().catch(console.error);
      }),
    );
}

function navigation(
  session: PresetSession,
  options: { visible: boolean; loop: boolean },
  stage: HTMLDivElement,
  bar: HTMLDivElement,
): Toolbar {
  const {
    scope,
    items,
    gallery,
    ui: { button },
  } = session;
  const controls = make("div", "pl-photo-controls");
  const previous = button("Previous photo", "previous", () => gallery.prev());
  const next = button("Next photo", "next", () => gallery.next());
  const counter = make("output", "pl-photo-count");
  counter.setAttribute("aria-atomic", "true");
  if (options.visible) controls.append(previous, counter, next);
  else controls.append(counter);
  scope.add(
    gallery.index.subscribe(
      (index) => {
        previous.disabled = items.length === 1 || (!options.loop && index === 0);
        next.disabled = items.length === 1 || (!options.loop && index === items.length - 1);
      },
      { immediate: true },
    ),
  );
  scope.add(
    gallery.on("change", ({ index }) => {
      counter.textContent = count(index, items.length);
    }),
  );
  return { stage, bar, controls, previous, next };
}
function addPlayback(
  session: PresetSession,
  toolbar: Toolbar,
  layout: HTMLElement,
  { progressBar, numericCountdown }: { progressBar: boolean; numericCountdown: boolean },
) {
  const { bar } = toolbar;
  const { position, scale } = toolbar;
  const { play, progress, time } = playback(session, "pl-photo", (value) => {
    if (!position || !progressBar) return;
    if (value === undefined) position.style.removeProperty("--elapsed");
    else position.style.setProperty("--elapsed", String(value * 100) + "%");
  });
  const timing = scale ? bar : make("div", "pl-photo-timing");
  if (progressBar) timing.append(progress);
  if (scale && numericCountdown) {
    const playback = make("div", "pl-photo-playback");
    playback.append(play, time);
    bar.append(playback);
  } else {
    if (numericCountdown) timing.append(time);
    bar.append(play);
  }
  if (timing !== bar && timing.childElementCount) layout.append(timing);
}
type Menu = ReturnType<typeof createMenu>;
function createMenu(session: PresetSession, { bar }: Toolbar, layout: HTMLElement) {
  const {
    scope,
    host,
    ui: { actionPanel, button },
  } = session;
  const panels = actionPanel(scope, host);
  const panel = panels.element;
  panel.className = "pl-photo-panel";
  const actions = make("div", "pl-photo-actions");
  const more = button("More actions", "more", () => {
    if (panel.parentElement !== bar) bar.append(panel);
    panels.toggle(more, "more", actions);
    alignMenu();
  });
  // Keep the menu over its trigger even when the sidebar changes the column width.
  function alignMenu() {
    if (panel.hidden || panel.parentElement !== bar) return;
    const rect = bar.getBoundingClientRect();
    const bounds = layout.getBoundingClientRect();
    const anchor = more.getBoundingClientRect();
    const left = Math.max(
      bounds.left + 4,
      Math.min(anchor.right - panel.offsetWidth + 4, bounds.right - panel.offsetWidth - 4),
    );
    panel.style.setProperty("--menu-left", String(left - rect.left) + "px");
    panel.style.setProperty("--menu-height", String(Math.max(100, anchor.top - 16)) + "px");
    panel.style.setProperty("--menu-bottom", String(rect.bottom - anchor.top + 8) + "px");
  }
  const observer = new ResizeObserver(alignMenu);
  scope.add(() => observer.disconnect());
  for (const element of [layout, bar, panel]) observer.observe(element);
  scope.listen(window, "scroll", alignMenu, { passive: true });
  more.setAttribute("aria-expanded", "false");
  function action(label: string | HTMLSpanElement, symbol: SymbolName, run: () => void) {
    const control = button(typeof label === "string" ? label : label.textContent, symbol, run);
    control.className = "pl-photo-action";
    control.removeAttribute("aria-label");
    control.removeAttribute("title");
    control.append(typeof label === "string" ? make("span", "", label) : label);
    actions.append(control);
    return control;
  }
  return { actions, action, panels, panel, more };
}
function addZoom(session: PresetSession, { bar, scale }: Toolbar, { action }: Menu) {
  const {
    dialog,
    ui: { button },
  } = session;
  const zoom = () => current(session);

  const direct = dialog || scale;
  const adjust = (factor: number) => step(session, factor);
  const create = direct ? button : action;
  const minus = create("Zoom out", "minus", adjust(1 / 1.5));
  const plus = create("Zoom in", "plus", adjust(1.5));
  const reset = () => zoom()?.reset();
  const fit = scale
    ? button("Fit to screen", "contain", reset)
    : action("Fit to screen", "contain", reset);
  const original = action("Actual size (1:1)", "actual", () => zoom()?.zoomTo(1));
  original.classList.add("pl-photo-original");
  for (const control of [minus, plus, fit, original]) control.disabled = true;
  const level = make("span", "pl-photo-level");
  const slider = scale?.(minus, plus, level, fit);
  if (!scale) {
    if (direct) bar.prepend(minus, level, plus);
    else minus.append(level);
  }
  watchZoom(session, (state) => {
    fit.disabled = original.disabled = !state;
    if (slider) slider.disabled = !state || state.min === state.max;
    if (!state) {
      minus.disabled = plus.disabled = true;
      level.textContent = "";
      return;
    }
    const { zoom, min, max } = state;
    level.textContent = String(Math.round(zoom * 100)) + "%";
    minus.disabled = zoom <= min + 0.001;
    plus.disabled = zoom >= max - 0.001;
    if (slider) {
      slider.min = String(min);
      slider.max = String(max);
      slider.valueAsNumber = zoom;
      const fraction = max > min ? (zoom - min) / (max - min) : 0;
      slider.style.setProperty("--filled", String(Math.min(1, Math.max(0, fraction)) * 100) + "%");
      slider.setAttribute("aria-valuetext", level.textContent);
    }
  });
}
function addThumbnails(
  session: PresetSession,
  { bar, stage }: Toolbar,
  { panels, panel, action, more }: Menu,
) {
  const {
    dialog,
    strip,
    scope,
    ui: { button },
  } = session;

  const thumbs = strip;
  const show = () => {
    // The filmstrip shares dismissal and focus handling with More, but occupies its own row.
    if (!dialog) panels.hide(false);
    if (panel.parentElement !== stage) stage.append(panel);
    panels.toggle(dialog ? grid : more, "thumbnails", thumbs);
  };
  const grid = dialog ? button("Thumbnails", "grid", show) : action("Thumbnails", "grid", show);
  if (dialog) bar.append(grid);
  scope.listen(thumbs, "click", () => panels.hide());
}
function addInformation(
  session: PresetSession,
  { caption, info }: { caption: Toolbar["caption"]; info: InformationPanel },
  { panels, action, actions, more }: Menu,
  layout: HTMLElement,
) {
  const { scope, host, gallery, items, ui } = session;

  let row = 0;
  scope.add(
    gallery.on("navigationstart", () => {
      row++;
    }),
  );

  info.element.classList.add("pl-photo-information");
  host.append(info.element);
  const infoLabel = make("span", "", "Information");
  const open = action(infoLabel, "information", () => {
    panels.hide(false);
    info.toggle(more);
  });
  scope.add(
    gallery.on("change", ({ index }) => {
      const item = at(items, index);
      const currentRow = ++row;
      const hidden = caption?.hidden;
      info.update(
        {
          category: item.place || item.category || "",
          title: item.title?.trim() || item.alt || "",
          description: item.description ?? "",
          metadata: item.metadata ?? {},
        },
        item.alt ?? "",
        [
          {
            label: "Dimensions",
            value: String(item.width) + " × " + String(item.height) + " px",
          },
          {
            label: "Source",
            value: sourceLink(item.src, ui, () => !scope.disposed && currentRow === row),
          },
        ],
      );
      // A panel with technical details may have no visible caption trigger.
      if (caption && hidden) caption.hidden = true;
    }),
  );
  scope.listen(
    more,
    "click",
    () => {
      open.hidden = !info.element.hidden && actions.childElementCount > 1;
      const label = info.element.hidden ? "Information" : "Close information";
      open.setAttribute("aria-label", label);
      infoLabel.textContent = label;
    },
    { capture: true },
  );
  const resize = new ResizeObserver(() => {
    if (info.isSheet && layout.contains(document.activeElement)) {
      panels.hide(false);
      info.focusClose();
    }
  });
  scope.add(() => resize.disconnect());
  resize.observe(host);
}
function addSharing(session: PresetSession, { action, more, panels }: Menu, enabled: boolean) {
  const { scope, gallery, items } = session;
  let sharing: AbortController | undefined;
  if (enabled)
    action("Share", "forward", () => {
      panels.hide();
      sharing?.abort();
      sharing = new AbortController();
      const item = at(items, gallery.currIndex);
      shareLink(new URL(item.src, document.baseURI), more, panels, sharing.signal).catch(
        console.error,
      );
    });
  scope.add(() => sharing?.abort());
  scope.add(
    gallery.on("navigationstart", () => {
      sharing?.abort();
      panels.hide();
    }),
  );
}
function addViewerActions(
  session: PresetSession,
  { bar, position, scale }: Toolbar,
  more: HTMLButtonElement,
  enabled: boolean,
) {
  const {
    host,
    launch,
    frame,
    ui: { button },
  } = session;
  if (enabled && document.fullscreenEnabled && typeof host.requestFullscreen === "function") {
    const message = make("span", "pl-photo-message", "Fullscreen unavailable");
    const full = fullscreen(session, () => {
      message.setAttribute("role", "status");
      if (!message.isConnected) bar.append(message);
    });
    if (more.parentNode) more.before(full);
    else bar.append(full);
  }
  if (launch) {
    const open = button("Open lightbox", "diagonal", () => launch(open));
    session.openButton = open;
    open.className = "pl-photo-open";
    open.append(make("span", "", "Open lightbox"));
    if (position) bar.append(open);
    else if (scale) bar.before(open);
    else bar.prepend(open);
    if (!scale) frame.classList.add("pl-photo-interactive");
  }
}
// Keep the actual URL selectable when the clipboard is unavailable.
function sourceLink(src: string, { button, icon }: PresetSession["ui"], isCurrent: () => boolean) {
  const value = make("div", "pl-photo-source");
  const link = make("a", "", "View original");
  link.href = src;
  link.target = "_blank";
  link.rel = "noopener";
  link.append(icon("external"));
  const copy = button("Copy image URL", "clipboard", () => {
    copyUrl().catch(console.error);
  });
  let latest = 0;
  async function copyUrl() {
    if (!isCurrent()) return;
    const request = ++latest;
    try {
      await navigator.clipboard.writeText(link.href);
      if (!isCurrent() || latest !== request) return;
      copy.replaceChildren(icon("check"));
      copy.setAttribute("aria-label", "Copied");
      copy.title = "Copied";
    } catch {
      if (!isCurrent() || latest !== request) return;
      const input = make("input", "pl-photo-url");
      input.readOnly = true;
      input.value = link.href;
      input.setAttribute("aria-label", "Image URL");
      value.replaceChildren(input);
      input.select();
    }
  }
  value.append(link, copy);
  return value;
}
