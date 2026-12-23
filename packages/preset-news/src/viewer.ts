import { shareLink } from "@pixeleafjs/ui";
import type { PresetSession } from "@pixeleafjs/preset-core";
function zoomControls(session: PresetSession) {
  const { button, make, step, watchZoom, current } = session.ui;
  const controls = make("div", "pl-news-zoom");
  const minus = button("Zoom out", "minus", step(session, 1 / 1.5));
  const plus = button("Zoom in", "plus", step(session, 1.5));
  const level = make("button", "pl-news-level");
  level.type = "button";
  level.onclick = () => {
    const view = current(session);
    if (!view) return;
    if (Math.abs(view.zoom - view.initialZoom) < 0.001) view.zoomTo(1);
    else view.reset();
  };
  controls.append(minus, level, plus);
  minus.disabled = plus.disabled = level.disabled = true;
  watchZoom(session, (state) => {
    level.disabled = !state;
    minus.disabled = !state || state.zoom <= state.min + 0.001;
    plus.disabled = !state || state.zoom >= state.max - 0.001;
    level.textContent = state ? String(Math.round(state.zoom * 100)) + "%" : "Fit";
    level.title = state?.atFit ? "View at 1:1" : "Fit";
    level.setAttribute("aria-label", level.textContent + " · " + level.title);
  });
  return controls;
}
interface ViewerControls {
  session: PresetSession;
  dialog: NonNullable<PresetSession["dialog"]>;
  headline: string;
  row: HTMLElement;
  caption: HTMLElement;
  link: () => URL;
}
export function viewerControls({ session, dialog, headline, row, caption, link }: ViewerControls) {
  const {
    host,
    scope,
    gallery,
    strip,
    ui: { button, actionPanel, playback, make, fullscreen },
    player,
  } = session;
  const bar = make("div", "pl-news-bar");
  const close = () => {
    dialog.close().catch(console.error);
  };
  const back = button("Back to article", "previous", close);
  back.append(make("span", "", "Back to article"));
  const title = make("strong", "pl-news-headline", headline);
  title.tabIndex = 0;
  bar.append(back, title);
  const { progress, time, play } = playback(session, "pl-news");
  bar.append(progress, time, play);
  const panels = actionPanel(scope, host);
  panels.element.className = "pl-news-panel";
  const actions = make("div", "pl-news-actions");
  const more = button("More actions", "more", () => panels.toggle(more, "more", actions));
  more.setAttribute("aria-expanded", "false");
  let sharing: AbortController | undefined;
  const share = button("Share", "forward", () => {
    player.pause();
    panels.hide();
    sharing?.abort();
    sharing = new AbortController();
    shareLink(link(), narrow.matches ? more : share, panels, sharing.signal).catch(console.error);
  });
  share.append(make("span", "", "Share"));
  scope.add(() => sharing?.abort());
  scope.add(
    gallery.on("navigationstart", () => {
      sharing?.abort();
      panels.hide();
    }),
  );
  const full = fullscreen(
    session,
    () => {
      const message = make("p", "", "Fullscreen unavailable");
      message.setAttribute("role", "status");
      panels.toggle(narrow.matches ? more : full, "fullscreen", message);
    },
    () => panels.hide(),
  );
  bar.append(more, button("Close gallery", "close", close));
  caption.tabIndex = 0;
  caption.setAttribute("role", "group");
  caption.setAttribute("aria-label", "Caption and credit");
  const zoom = zoomControls(session);
  const grid = button("Thumbnails", "grid", () => {
    strip.hidden = !strip.hidden;
    grid.setAttribute("aria-expanded", String(!strip.hidden));
  });
  grid.setAttribute("aria-expanded", "true");
  row.append(grid);
  host.prepend(bar);
  strip.before(row);
  host.append(panels.element);
  const narrow = matchMedia("(max-width: 52em), (max-height: 30em)");
  function arrange() {
    panels.hide();
    const buttons = session.ui.shareEnabled ? [share] : [];
    if (
      session.ui.fullscreenEnabled &&
      document.fullscreenEnabled &&
      typeof host.requestFullscreen === "function"
    )
      buttons.push(full);
    more.hidden = !narrow.matches;
    if (narrow.matches) actions.append(...buttons, zoom);
    else {
      more.before(...buttons);
      grid.before(zoom);
    }
  }
  scope.listen(narrow, "change", arrange);
  arrange();
}
