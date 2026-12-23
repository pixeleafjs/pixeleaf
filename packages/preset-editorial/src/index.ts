import {
  createPreset,
  composeReader,
  type PresetSession,
  type PresetPhoto,
  type ReaderSettings,
  type PresetGallery,
} from "@pixeleafjs/preset-core";
import defaults from "./defaults.json";

/** Configuration for the Editorial preset. */
export interface EditorialOptions extends Omit<ReaderSettings, "information"> {
  /** Include dimensions after the article. Defaults to true. */
  showDimensions?: boolean;
}
/** Pair each photograph with an independently scrollable article. */
export function createEditorialGallery(options: EditorialOptions): PresetGallery {
  const settings = { ...defaults, ...options };
  return createPreset(settings, {
    crop: true,
    build(session) {
      const { make } = session.ui;
      composeReader(
        session,
        { ...settings, information: false },
        "editorial",
        ({ controls, bar, previous, next }) => {
          previous.append(make("span", "pl-photo-direction", "Previous"));
          next.prepend(make("span", "pl-photo-direction", "Next"));
          const caption = make("div", "pl-photo-caption");
          const copy = make("div", "pl-photo-copy");
          copy.tabIndex = 0;
          caption.append(copy, controls);
          bar.before(caption);
          let selected: string | undefined;
          session.scope.add(
            session.gallery.on("change", ({ index }) => {
              const item = session.photo(index);
              if (selected === item.id) return;
              selected = item.id;
              renderArticle(copy, item, session.ui, settings.showDimensions);
            }),
          );
        },
      );
    },
  });
}

function renderArticle(
  copy: HTMLElement,
  item: PresetPhoto,
  ui: PresetSession["ui"],
  showDimensions: boolean,
) {
  const { make } = ui;
  copy.replaceChildren();
  if (item.place) {
    const place = make("span", "pl-photo-place", item.place);
    place.prepend(ui.icon("location"));
    copy.append(place);
  }
  if (item.title) copy.append(make("strong", "pl-photo-title", item.title));
  for (const paragraph of (item.description ?? "").split("\n\n"))
    if (paragraph.trim()) copy.append(make("p", "pl-photo-paragraph", paragraph));
  if (showDimensions) {
    copy.append(make("small", "pl-photo-data", formatDimensions(item)));
  }
  copy.scrollTop = 0;
}
function formatDimensions(item: PresetPhoto) {
  const format = item.src
    .match(/\.(jpe?g|webp|png|avif)(?:[?#]|$)/i)?.[1]
    ?.toUpperCase()
    .replace(/^JPG$/, "JPEG");
  return (
    String(item.width) + " × " + String(item.height) + " px" + (format ? "  ·  " + format : "")
  );
}
