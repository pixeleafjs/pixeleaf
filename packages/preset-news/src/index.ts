import defaults from "./defaults.json";
import { HistoryPlugin } from "@pixeleafjs/history";
import {
  createPreset,
  type PresetSettings,
  type PresetGallery,
  type PresetLayout,
  type PresetPhoto,
  type PresetSession,
} from "@pixeleafjs/preset-core";
import { viewerControls } from "./viewer.js";
/** Configuration for the News preset. */
export interface NewsOptions extends PresetSettings {
  /** Title in the article viewer. Defaults to Photo essay. */
  headline?: string;
  /**
   * Distinct query key for this story. Set false to disable URL synchronization. Defaults to
   * newsPhoto.
   */
  parameter?: string | false;
}

function state(): Record<string, unknown> {
  const current: unknown = history.state;
  if (typeof current !== "object" || current === null) return {};
  return { ...current };
}
// The article owns a single visit. HistoryPlugin replaces the ID within that visit.
function historyHooks(parameter: string): Pick<PresetLayout, "visit" | "restore"> {
  const selected = () => new URL(location.href).searchParams.get(parameter);
  return {
    restore(items, scope, select) {
      const restore = () => select(items.findIndex((item) => item.id === selected()));
      scope.listen(window, "popstate", restore);
      restore();
    },
    visit(items, index, restore) {
      const link = (i: number) => {
        const url = new URL(location.href);
        url.searchParams.set(parameter, items[i]?.id ?? "");
        return url;
      };
      if (!restore) history.pushState({ ...state(), pixeleafArticle: parameter }, "", link(index));
      return {
        link,
        plugin: HistoryPlugin.create({
          parameter,
          strategy: "query",
          replaceOnChange: true,
          getIndexById: (id) => items.findIndex((item) => item.id === id),
        }),
        finish(reason) {
          if (reason === "history" || !items.some((item) => item.id === selected())) return;
          if (state().pixeleafArticle === parameter && reason !== "destroy" && reason !== "error") {
            history.back();
            return;
          }
          const url = new URL(location.href);
          url.searchParams.delete(parameter);
          const next = { ...state() };
          delete next.pixeleafArticle;
          history.replaceState(next, "", url);
        },
      };
    },
  };
}
/** Enhance a photo essay or build a standalone news viewer from article data. */
export function createNewsGallery(options: NewsOptions): PresetGallery {
  const parameter = options.parameter ?? defaults.parameter;
  const headline = options.headline ?? options.ariaLabel ?? defaults.headline;
  return createPreset(
    { ariaLabel: headline, ...options },
    {
      figure: true,
      crop: true,
      ...(parameter ? historyHooks(parameter) : {}),
      build(session, visit) {
        const {
          host,
          gallery,
          frame,
          items,
          dialog,
          scope,
          strip,
          ui: { button, make, count },
          launch,
        } = session;
        host.classList.add(dialog ? "pl-news-viewer" : "pl-news-inline");
        if (!dialog && !host.closest(".pl-news-story")) host.classList.add("pl-news-story");
        frame.classList.remove("pl-photo-view");
        frame.classList.add("pl-news-frame");
        const stage = make("div", "pl-news-stage");
        const previous = button("Previous photo", "previous", () => gallery.prev());
        const next = button("Next photo", "next", () => gallery.next());
        stage.append(frame, previous, next);
        const caption = make("div", "pl-news-caption");
        const row = make(dialog ? "div" : "figcaption", "pl-news-row");
        const counter = make("output", "pl-news-count");
        counter.setAttribute("aria-atomic", "true");
        row.append(counter, caption);
        if (launch) {
          const open = button("Open lightbox", "diagonal", () => launch(open));
          session.openButton = open;
          open.append("Open lightbox");
          row.append(open);
          if (gallery.options.keyboard)
            scope.listen(frame, "keydown", (event) => {
              if (
                event instanceof KeyboardEvent &&
                event.target === frame &&
                !event.defaultPrevented &&
                !event.isComposing &&
                event.key === "Enter"
              )
                launch(frame);
            });
        }
        strip.className = "pl-news-strip";
        host.append(stage, strip, row);
        let current = -1;
        scope.add(
          gallery.on("change", ({ index }) => {
            if (current === index) return;
            current = index;
            previous.disabled = items.length === 1 || (!gallery.options.loop && index === 0);
            next.disabled =
              items.length === 1 || (!gallery.options.loop && index === items.length - 1);
            const item = session.photo(index);
            counter.textContent = count(index, items.length);
            renderCaption(session, caption, item);
          }),
        );
        if (dialog)
          viewerControls({
            session,
            dialog,
            headline,
            row,
            caption,
            link: () =>
              visit?.link(gallery.currIndex) ??
              new URL(session.photo(gallery.currIndex).src, document.baseURI),
          });
      },
    },
  );
}
function renderCaption(session: PresetSession, caption: HTMLElement, item: PresetPhoto) {
  const { make } = session.ui;
  caption.replaceChildren(item.caption || item.title || "");
  if (item.credit) caption.append(make("small", "", "Photograph: " + item.credit));
  caption.scrollTop = 0;
}
