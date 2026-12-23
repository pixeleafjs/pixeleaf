import { ResourceScope, TypedEventEmitter } from "@pixeleafjs/core";
import defaults from "./defaults.json";
import { isPlainClick, isPhotoLink, readPhotoLink } from "./html.js";
import { at, createSession, release } from "./session.js";
import type {
  PresetLayout,
  PresetPhoto,
  PresetGallery,
  PresetSession,
  PresetSettings,
  Visit,
} from "./types.js";

type Failure = { error: unknown };
class PresetEvents extends TypedEventEmitter<
  Record<"open" | "change" | "close" | "destroy", { index: number }>
> {
  finish(index: number, failure?: Failure) {
    this.emitFinal("destroy", { index }, failure);
  }
}

function read(link: HTMLAnchorElement): PresetPhoto {
  const data = link.dataset;
  const { element, ...photo } = readPhotoLink(link);
  return {
    ...photo,
    id: data.photo || data.id || element.href,
    width: photo.width ?? Number(data.width),
    height: photo.height ?? Number(data.height),
    title: data.pixeleafCaption ?? "",
    category: data.category ?? "",
    place: data.place ?? "",
    description: data.description ?? "",
    caption: data.caption ?? photo.caption ?? "",
    credit: data.credit ?? "",
  };
}
function validate(items: readonly PresetPhoto[]) {
  const ids = new Set<string>();
  for (const item of items) {
    if (
      !item.id ||
      ids.has(item.id) ||
      !item.src ||
      !["http:", "https:", "blob:", "data:"].includes(
        new URL(item.src, document.baseURI).protocol,
      ) ||
      ![item.width, item.height].every((n) => Number.isFinite(n) && n > 0)
    )
      throw new TypeError("Provide unique photo IDs, sources and positive original dimensions.");
    ids.add(item.id);
  }
  return [...items];
}
// Never infer a link identity from the position of a programmatic item.
function linkPositions(links: HTMLAnchorElement[], items: readonly PresetPhoto[]) {
  const ids = new Map<string, number>();
  const sources = new Map<string, number>();
  items.forEach((item, index) => {
    ids.set(item.id, index);
    const url = new URL(item.src, document.baseURI).href;
    sources.set(url, sources.has(url) ? -1 : index);
  });
  return links.map((link) => {
    const id = link.dataset.photo || link.dataset.id;
    return (id ? ids.get(id) : sources.get(link.href)) ?? -1;
  });
}

/**
 * Build a custom photographic preset. Connect the session frame in build and register
 * cleanup on the session scope.
 * @returns A controller that owns the inline and modal lifetimes.
 */
export function createPreset(options: PresetSettings, layout: PresetLayout): PresetGallery {
  const root =
    typeof options.container === "string"
      ? document.querySelector<HTMLElement>(options.container)
      : options.container;
  if (!root) throw new TypeError("Missing gallery container");
  const container = layout.figure ? (root.querySelector("figure") ?? root) : root;
  const links = Array.from(
    container.querySelectorAll<HTMLAnchorElement>("a[data-photo], a[data-pixeleaf-width]"),
  ).filter(isPhotoLink);
  const original = [...container.childNodes];
  let items = validate(options.items ?? links.map(read));
  const selectedLink = links.findIndex((link) => link.getAttribute("aria-current") === "true");
  let index = options.initialIndex ?? Math.max(0, linkPositions(links, items)[selectedLink] ?? 0);
  if (items.length) at(items, index);
  else index = -1;
  let inline: PresetSession | undefined;
  let active: PresetSession | undefined;
  let visit: Visit | undefined;
  let opener: HTMLElement | undefined;
  let lifetime = new ResourceScope();
  const events = new PresetEvents();
  const emit = (key: "change" | "open" | "close") => events.emit(key, { index });
  const lightbox = options.mode === "lightbox";
  let destroyed = false;
  // Only a mounted collection can open a dialog. Reserve this slot during
  // synchronous construction so user callbacks cannot build a second viewer.
  let readyToOpen: ResourceScope | undefined;
  // Publish a distinct lifetime before external cleanup. A nested replacement
  // disposes this token even when it leaves the controller alive.
  const owns = (owner: ResourceScope) => lifetime === owner && !owner.disposed && !destroyed;
  function follow(session: PresetSession) {
    session.scope.add(
      session.gallery.on("change", ({ index: next }) => {
        if (session !== (active ?? inline) || next === index) return;
        index = next;
        emit("change");
      }),
    );
  }
  function bindLinks(owner: ResourceScope) {
    const positions = linkPositions(links, items);
    for (const [position, link] of links.entries()) {
      const targetIndex = positions[position] ?? -1;
      if (targetIndex < 0) continue;
      owner.listen(link, "click", (event) => {
        if (!isPlainClick(event)) return;
        event.preventDefault();
        open(targetIndex, link).catch(console.error);
      });
    }
  }
  function mount(owner: ResourceScope) {
    if (!lightbox) container.replaceChildren();
    if (!owns(owner) || !items.length) return;
    if (!lightbox) {
      const launch =
        options.mode === "inline"
          ? undefined
          : (trigger: HTMLElement) => {
              if (!owns(owner)) return;
              open(inline?.gallery.currIndex, trigger).catch(console.error);
            };
      const session = createSession({
        root: container,
        layout,
        settings: options,
        items,
        index,
        mode: "inline",
        launch,
      });
      if (!owns(owner)) {
        session.gallery.destroy();
        return;
      }
      inline = session;
      follow(inline);
    } else {
      bindLinks(owner);
    }
    if (!owns(owner)) return;
    readyToOpen = owner;
    if (options.mode !== "inline")
      layout.restore?.(items, owner, (requestedIndex) => {
        if (!owns(owner)) return;
        if (requestedIndex < 0) {
          active?.dialog?.close("history").catch(console.error);
        } else if (!active)
          open(requestedIndex, opener ?? inline?.openButton ?? undefined, true).catch(
            console.error,
          );
      });
  }
  function bindDialog(
    session: PresetSession,
    dialog: NonNullable<PresetSession["dialog"]>,
    owner: ResourceScope,
    next: number,
  ) {
    let selected = next;
    dialog.on("beforeclose", () => {
      selected = session.gallery.currIndex;
      session.player.pause();
    });
    dialog.on("close", ({ reason }) => {
      if (active !== session) return;
      active = undefined;
      const closingVisit = visit;
      visit = undefined;
      index = selected;
      const failure = release([
        () => dialog.destroy(),
        () => closingVisit?.finish(reason),
        () => {
          if (!owner.disposed) inline?.gallery.goTo(index, { transition: "instant" });
        },
        () => {
          if (!owner.disposed) emit("close");
        },
      ]);
      if (failure) throw failure.error;
    });
  }
  async function open(next = index, trigger?: HTMLElement, restore = false) {
    if (destroyed || options.mode === "inline" || !items.length) return;
    at(items, next);
    if (active) {
      active.gallery.goTo(next);
      return;
    }
    const owner = lifetime;
    if (readyToOpen !== owner) return;
    readyToOpen = undefined;
    let viewer: PresetSession | undefined;
    try {
      inline?.player.pause();
      if (!owns(owner)) return;
      opener = trigger;
      const pending = layout.visit?.(items, next, restore);
      if (!owns(owner)) {
        pending?.finish("destroy");
        return;
      }
      visit = pending;
      const session = createSession({
        root: container,
        layout,
        settings: options,
        items,
        index: next,
        mode: "modal",
        visit,
        previews: inline?.previews,
      });
      viewer = session;
      const dialog = session.dialog;
      if (!dialog) throw new Error("Missing dialog");
      if (owner.disposed) {
        dialog.destroy();
        return;
      }
      active = viewer;
      readyToOpen = owner;
      follow(viewer);
      bindDialog(session, dialog, owner, next);
      await dialog.open(trigger ? { triggerElement: trigger } : {});
      if (active === viewer && dialog.isOpen) emit("open");
    } catch (error) {
      if (!owner.disposed && active === viewer) {
        const failed = active;
        const failedVisit = visit;
        active = undefined;
        visit = undefined;
        release([() => failed?.dialog?.destroy(), () => failedVisit?.finish("error")], { error });
      }
      throw error;
    } finally {
      if (owns(owner) && !viewer) readyToOpen = owner;
    }
  }
  function clear(owner: ResourceScope) {
    const closing = active;
    const article = visit;
    const mounted = inline;
    readyToOpen = undefined;
    opener = undefined;
    active = undefined;
    visit = undefined;
    inline = undefined;
    return release([
      () => owner.dispose(),
      () => closing?.dialog?.destroy(),
      () => article?.finish("destroy"),
      () => mounted?.gallery.destroy(),
    ]);
  }
  function destroy() {
    if (destroyed) return;
    destroyed = true;
    const failure = clear(lifetime);
    events.finish(
      index,
      lightbox ? failure : release([() => container.replaceChildren(...original)], failure),
    );
  }
  function initialize(owner: ResourceScope) {
    try {
      mount(owner);
    } catch (error) {
      if (owns(owner)) release([destroy], { error });
      throw error;
    }
  }
  function setItems(next: readonly PresetPhoto[]) {
    if (destroyed) return;
    const previous = lifetime;
    const updated = validate(next);
    const old = current()?.gallery.currIndex ?? index;
    const found = updated.findIndex((item) => item.id === items[old]?.id);
    if (!owns(previous)) return;
    const owner = new ResourceScope();
    lifetime = owner;
    const failure = clear(previous);
    if (!owns(owner)) {
      if (failure) throw failure.error;
      return;
    }
    items = updated;
    index = found < 0 ? Math.min(Math.max(0, old), items.length - 1) : found;
    initialize(owner);
    if (failure) throw failure.error;
    if (owns(owner)) emit("change");
  }
  const current = () => active ?? inline;
  initialize(lifetime);
  function goTo(next: number) {
    if (destroyed || !items.length || !Number.isSafeInteger(next)) return false;
    const session = current();
    if (session) return session.gallery.goTo(next);
    const target = !(options.loop ?? defaults.common.loop)
      ? Math.min(items.length - 1, Math.max(0, next))
      : ((next % items.length) + items.length) % items.length;
    if (index === target) return false;
    index = target;
    emit("change");
    return true;
  }
  return {
    get index() {
      return current()?.gallery.currIndex ?? index;
    },
    get isOpen() {
      return Boolean(active);
    },
    goTo,
    next: () => goTo((current()?.gallery.currIndex ?? index) + 1),
    prev: () => goTo((current()?.gallery.currIndex ?? index) - 1),
    open: (next, trigger) => open(next ?? current()?.gallery.currIndex ?? index, trigger),
    close: () => active?.dialog?.close() ?? Promise.resolve(),
    play: () => current()?.player.play(),
    pause: () => current()?.player.pause(),
    on: (event, listener) => (destroyed ? () => undefined : events.on(event, listener)),
    setItems,
    destroy,
  };
}
