import defaults from "./defaults.json";
import {
  createPreset,
  composeReader,
  type PresetSession,
  type ReaderSettings,
  type PresetGallery,
  isPlainClick,
} from "@pixeleafjs/preset-core";
/** Configuration for the Minimal preset. */
export interface MinimalOptions extends ReaderSettings {
  /** Show the preview grid below the inline viewer. Defaults to true. */
  previews?: boolean;
}
/** Mount a photographic gallery with an ordinal progress line. */
export function createMinimalGallery(options: MinimalOptions): PresetGallery {
  const settings = { ...defaults, ...options };
  return createPreset(settings, {
    crop: true,
    build(session) {
      composeReader(session, settings, "minimal", (toolbar) => {
        const { caption, copy, progress } = createCaption(session, options.information !== false);
        if (copy instanceof HTMLButtonElement) toolbar.caption = copy;
        toolbar.position = progress;
        caption.append(copy, progress, toolbar.controls);
        toolbar.bar.before(caption);
      });
      if (!session.dialog && settings.previews) addPreviews(session);
    },
  });
}

function createCaption(session: PresetSession, interactive: boolean) {
  const {
    items,
    scope,
    gallery,
    ui: { make },
  } = session;
  const caption = make("div", "pl-photo-caption");
  const copy = !interactive ? make("div", "pl-photo-copy") : make("button", "pl-photo-copy");
  copy.hidden = true;
  if (copy instanceof HTMLButtonElement) {
    copy.type = "button";
  } else copy.tabIndex = 0;
  const progress = make("div", "pl-photo-position");
  progress.setAttribute("aria-hidden", "true");
  scope.add(
    gallery.on("change", ({ index }) => {
      const item = session.photo(index);
      copy.replaceChildren();
      copy.hidden = !(item.title?.trim() || item.place?.trim());
      if (item.title?.trim()) copy.append(make("strong", "pl-photo-title", item.title));
      if (item.place?.trim()) copy.append(make("span", "pl-photo-place", item.place));
      progress.style.setProperty("--position", String((100 * (index + 1)) / items.length) + "%");
    }),
  );
  return { caption, copy, progress };
}
function addPreviews(session: PresetSession) {
  const {
    items,
    host,
    scope,
    gallery,
    ui: { make, thumbnail },
  } = session;
  const links = make("div", "pl-photo-links");
  for (const [index, item] of items.entries()) {
    const link = make("a", "");
    link.href = item.src;
    link.dataset.presetPreview = "";
    const image = thumbnail(item);
    if (!image.alt.trim()) link.setAttribute("aria-label", "Go to slide " + String(index + 1));
    link.append(image);
    session.previews?.set(item.id, image);
    link.onclick = (event) => {
      if (!isPlainClick(event)) return;
      event.preventDefault();
      gallery.goTo(index);
    };
    links.append(link);
  }
  host.after(links);
  scope.add(() => links.remove());

  let active: Element | null = null;
  scope.add(
    gallery.index.subscribe(
      (index) => {
        active?.removeAttribute("aria-current");
        active = links.children.item(index);
        active?.setAttribute("aria-current", "true");
      },
      { immediate: true },
    ),
  );
}
