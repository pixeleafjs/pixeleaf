import { ImageContent, VideoContent, HtmlContent } from "@pixeleafjs/core";
import { ZoomView } from "@pixeleafjs/zoom-view";
import { PageView } from "@pixeleafjs/page-view";
import { GalleryDialog } from "@pixeleafjs/dialog";
import { ClassicUI } from "@pixeleafjs/preset-classic";
import { Autoplay, AutoplayUI } from "@pixeleafjs/autoplay";
import { ThumbnailPlugin } from "@pixeleafjs/plugins";
import { HistoryPlugin } from "@pixeleafjs/history";
import "@pixeleafjs/page-view/style.css";
import "@pixeleafjs/zoom-view/style.css";
import "@pixeleafjs/dialog/style.css";
import "@pixeleafjs/preset-classic/style.css";
import "@pixeleafjs/autoplay/style.css";
import { media, captionSamples, photo, previewSize } from "./media.js";
import "./gallery.css";

function element(tag, text, className) {
  const node = document.createElement(tag);
  if (text) node.textContent = text;
  if (className) node.className = className;
  return node;
}

function control(label, action) {
  const button = element("button", label);
  button.type = "button";
  button.addEventListener("click", () => action(button));
  return button;
}

function preview(item, eager = false) {
  if (!item.src) return element("span", item.title);
  const image = element("img");
  image.loading = eager ? "eager" : "lazy";
  image.src = item.poster ?? item.placeholderSrc;
  image.alt = item.alt;
  Object.assign(image, previewSize(item));
  return image;
}

function delayedMetadata(signal, latency) {
  return new Promise((resolve, reject) => {
    const cancel = () => {
      clearTimeout(timer);
      reject(signal.reason);
    };
    const timer = setTimeout(() => {
      signal.removeEventListener("abort", cancel);
      resolve();
    }, latency);
    signal.addEventListener("abort", cancel, { once: true });
  });
}

function render(item, config, modal, close) {
  if (item.poster)
    return new ZoomView({
      content: new VideoContent(item, {
        autoplay: false,
        controls: true,
        preload: "metadata",
        muted: config.muted ?? false,
        loop: config.repeatVideo ?? false,
        ...config.videoOptions,
      }),
    });
  if (!item.src) {
    const note = element("label", "Field notes", "field-note");
    note.append(element("textarea"));
    return new ZoomView({ content: new HtmlContent(note) });
  }
  const data = config.unknown
    ? { src: item.src, placeholderSrc: item.placeholderSrc, alt: item.alt }
    : item;
  const zoom = new ZoomView({
    content: new ImageContent(data, {
      decoding: "async",
      imageRevealMode: config.fade ? "fade" : "none",
      imageRevealDuration: 220,
      ...config.imageOptions,
    }),
    initialZoom: config.initialZoom ?? "fit",
    secondaryZoom: config.secondaryZoom ?? "original",
    rotation: config.rotation ?? 0,
    doubleTapZoom: config.doubleTapZoom ?? true,
    wheelMode: modal ? (config.wheelMode ?? "auto") : "auto",
    ...config.zoomOptions,
    gesturePolicy: modal ? (config.zoomOptions?.gesturePolicy ?? "all") : "cooperative",
    navigationAxis: config.vertical ? "y" : "x",
    closeOnVerticalDrag: modal && !config.vertical && config.dragClose !== false,
    pinchToClose: modal && config.pinchToClose !== false,
    allowZoomOutToOriginal: config.zoomOptions?.allowZoomOutToOriginal ?? true,
    ...(config.limits ? { minZoomLevel: 0.1, maxZoomLevel: 3 } : {}),
  });
  if (modal) zoom.on("closeintent", ({ reason }) => close(zoom, reason));
  zoom.on("tap", ({ point }) => {
    if (!matchMedia("(pointer:fine)").matches) return;
    if (Math.abs(zoom.zoom - zoom.initialZoom) > 0.01) zoom.reset({ animate: true });
    else zoom.zoomTo(zoom.secondaryZoom, point, { animate: true });
  });
  return zoom;
}

function examplePlugins({
  config,
  items,
  count,
  modal,
  thumbnails,
  persistent,
  byId,
  byIndex,
  close,
}) {
  const plugins = [];
  const autoplay =
    config.autoplay !== false && count > 1 && !config.mixed && !config.video
      ? Autoplay.create({
          interval: config.interval ?? 4000,
          autoStart: false,
          loop: config.loop ?? true,
          pauseOnInteraction: true,
          pauseOnVideo: true,
          respectReducedMotion: true,
          updateInterval: 100,
          endAction: modal ? "close" : "rewind",
          ...config.playback,
          close,
          getItemData: (slide) => byId(slide.id),
          getInterval: (item, index) =>
            config.intervals?.[index] ?? (!config.previewOnly && item.poster ? 8000 : undefined),
        })
      : undefined;
  if (autoplay) plugins.push(autoplay);
  if (config.thumbnails !== false && count > 1)
    plugins.push(
      ThumbnailPlugin.create({
        container: thumbnails,
        windowSize: config.radius ?? (persistent ? 7 : 5),
        render: ({ index }) =>
          config.numbered ? document.createTextNode(String(index + 1)) : preview(byIndex(index)),
      }),
    );
  const parameter = modal ? (config.historyKey ?? "lightbox") : (config.historyKey ?? "inline");
  if (config.history)
    plugins.push(
      HistoryPlugin.create({
        strategy: "query",
        parameter,
        pushInitialEntry: !modal,
        replaceOnChange: !!config.historyKey,
        ...config.historyOptions,
        getIndexById: (id) => items.findIndex((item) => item.id === id),
      }),
    );
  return { plugins, autoplay };
}
function shareUrl(mode, item) {
  if (mode === "None") return undefined;
  if (mode === "Page") return new URL(location.href);
  if (item.src) return new URL(item.src, document.baseURI);
}
function addInterface({
  gallery,
  dialog,
  modal,
  config,
  autoplay,
  count,
  persistent,
  thumbnails,
  byId,
}) {
  const ui = new ClassicUI({
    gallery,
    dialog,
    autoplay: config.playerOptions || (config.countdown && !modal) ? undefined : autoplay,
    labels: config.labels,
    actions: config.firstAction
      ? [
          {
            name: "first",
            label: "First slide",
            icon: "First",
            ...config.action,
            onClick: ({ gallery }) => gallery.goTo(0),
          },
        ]
      : [],
    information: config.information ?? true,
    fullscreen: config.fullscreen ?? true,
    progressBar: config.progressBar ?? true,
    numericCountdown: config.numericCountdown ?? true,
    thumbnails: count > 1 && !persistent && config.thumbnails !== false ? thumbnails : undefined,
    caption: (slide) =>
      config.captions === false
        ? ""
        : config.longTitle
          ? captionSamples(1).title
          : byId(slide.id).title,
    details: (slide) => {
      const item = byId(slide.id);
      const size = item.width ? item.width + " × " + item.height + " px" : "";
      return {
        category: config.captions === false || config.hideCategory ? "" : item.category,
        title: config.longTitle ? captionSamples(1).title : item.title,
        description: config.longDescription
          ? captionSamples(1).description
          : (item.description ?? item.alt),
        metadata: config.hideMetadata
          ? undefined
          : {
              ...item.metadata,
              Dimensions: size,
              Format: item.src?.split(".").pop().toUpperCase() ?? "",
              Position: slide.index + 1 + " of " + gallery.slideCount,
            },
        zoom: config.zoomControls !== false && !!item.placeholderSrc,
        shareUrl: shareUrl(config.share, item),
      };
    },
  });

  if (config.styles) {
    for (const [name, value] of Object.entries(config.styles)) {
      if (value === "Default") continue;
      const owner = name === "--pl-dialog-bg" ? dialog?.element : ui.element;
      owner?.style.setProperty(name, value);
    }
  }
}
function addPlayer({ config, autoplay, actions, gallery, modal }) {
  if (config.playerOptions && autoplay) {
    const player = new AutoplayUI({ autoplay, container: actions, ...config.playerOptions });
    const accent = config.styles?.["--pl-autoplay-accent"];
    if (accent && accent !== "Default")
      player.element.style.setProperty("--pl-autoplay-accent", accent);
    gallery.on("destroy", () => player.destroy());
  }
  if (config.countdown && !modal) {
    const player = new AutoplayUI({
      autoplay,
      container: actions,
      progressBar: true,
      circularCountdown: true,
      numericCountdown: true,
      order: 1,
      playLabel: "Play slideshow",
      pauseLabel: "Pause slideshow",
      renderButton(button, state) {
        button.textContent = state.playing ? "Pause" : "Play";
      },
    });
    gallery.on("destroy", () => player.destroy());
    const playback = element("output");
    const unsubscribe = autoplay.subscribe(
      ({ playing }) => {
        const label = playing ? "Playing" : "Paused";
        if (playback.textContent !== label) playback.textContent = label;
      },
      { immediate: true },
    );
    gallery.on("destroy", unsubscribe);
    actions.append(playback);
    actions.append(
      control("Change to 5 seconds", () => {
        config.intervals = undefined;
        autoplay.configure({
          interval: 5000,
          loop: false,
          endAction: "rewind",
          pauseOnInteraction: true,
        });
      }),
    );
  }
}
function addCollectionActions({ config, gallery, modal, items, actions }) {
  if (config.virtual) {
    for (const [name, index] of [
      ["First", 0],
      ["50,000", 49999],
      ["Last", 99999],
    ]) {
      actions.append(control(name, () => gallery.goTo(index, { transition: "instant" })));
    }
  }
  if (config.dynamic) {
    const extra = config.extra ?? media[6];
    const toggle = control("Prepend photo", (button) => {
      const remove = items[0] === extra;
      if (remove) items.shift();
      else items.unshift(extra);
      if (modal)
        gallery.replaceSlides({
          start: 0,
          deleteCount: remove ? 1 : 0,
          ids: remove ? [] : [extra.id],
        });
      else
        gallery.replaceSlides({
          start: 0,
          count: remove ? 1 : 0,
          items: remove ? [] : [{ id: extra.id }],
        });
      button.textContent = remove ? "Prepend photo" : "Remove first photo";
    });
    actions.append(toggle);
  }
}
function buildGallery({ host, config, items, start, links, trigger }) {
  const modal = !!trigger;
  const viewportElement = modal ? element("div") : host;
  const original = [...items];
  const count = config.virtual ? 100000 : items.length;
  const byIndex = (index) => items[index % items.length];
  const byId = (id) =>
    config.virtual
      ? byIndex(id)
      : (items.find((item) => item.id === id) ?? media.find((item) => item.id === id));
  let dialog;
  const persistent = config.strip && !modal;
  const thumbnails = element("div", null, persistent ? "filmstrip" : "");
  const { plugins, autoplay } = examplePlugins({
    config,
    items,
    count,
    modal,
    thumbnails,
    persistent,
    byId,
    byIndex,
    close: () => dialog?.close("slideshow").catch(console.error),
  });
  const close = (view, reason) => {
    if (gallery.currSlide?.content === view) dialog.close(reason).catch(console.error);
  };
  const gallery = new PageView({
    viewportElement,
    slideCount: config.liveCount ? () => items.length : count,
    initialIndex: start,
    cache: { maxItems: config.cache ?? 6 },
    keyboard: config.keyboard ?? true,
    getSlideId: (index) => (config.virtual ? index : original[index].id),
    loop: config.loop ?? (!config.virtual && count > 2),
    rtl: config.rtl,
    direction: config.vertical ? "vertical" : "horizontal",
    transition: config.transition ?? (config.crossfade ? "crossfade" : "swipe"),
    transitionDuration: config.duration ?? (config.crossfade ? 420 : undefined),
    preload: config.preload ?? (config.latency || config.video ? 0 : 1),
    plugins,
    async slideRenderer({ id, signal }) {
      if (config.latency) await delayedMetadata(signal, config.latency);
      return render(byId(id), config, modal, close);
    },
  });
  if (modal) {
    dialog = new GalleryDialog({
      view: gallery,
      closeOnBackdrop: config.backdrop ?? true,
      closeOnEscape: true,
      lockScroll: true,
      restoreFocus: true,
      ariaLabel: "Image gallery",
      transitionDuration: config.openDuration ?? 260,
      ...config.dialogOptions,
      getTransitionImage() {
        if (config.noProjection) return;
        if (gallery.isMoving) return;
        const index = gallery.currIndex;
        const item = byIndex(index);
        if (!item.placeholderSrc) return;
        const content = gallery.currSlide?.content;
        return {
          thumbnail:
            config.latency ||
            config.rotation ||
            (config.initialZoom && config.initialZoom !== "fit")
              ? undefined
              : links.get(config.virtual ? index : original.indexOf(item))?.querySelector("img"),
          width: item.width,
          height: item.height,
          image: content?.contentElement.querySelector("img"),
        };
      },
    });
  }
  const root = dialog?.viewportElement ?? host;
  addInterface({ gallery, dialog, modal, config, autoplay, count, persistent, thumbnails, byId });
  const actions = element("div", null, "gallery-actions");
  addPlayer({ config, autoplay, actions, gallery, modal });
  addCollectionActions({ config, gallery, modal, items, actions });
  if (actions.childElementCount) {
    if (modal) root.append(actions);
    else host.after(actions);
  }
  if (persistent) host.after(thumbnails);
  if (dialog) {
    const thumb = links.get(start)?.querySelector("img");
    dialog
      .open({
        triggerElement: trigger,
        thumbnailElement: config.noProjection ? undefined : thumb,
        thumbnailBounds: thumb?.getBoundingClientRect(),
      })
      .catch((error) => {
        dialog.destroy();
        console.error(error);
      });
  }
  return { gallery, autoplay, dialog };
}

export function mountExample(root, config) {
  const items = config.items.map((item, position) =>
    config.longCaptions ? { ...photo(item), ...captionSamples(position) } : photo(item),
  );
  const host = element("div", null, "inline-view");
  const links = new Map();
  let inline;
  let activeDialog;
  const parameter = config.historyKey ?? "lightbox";
  const scope = new AbortController();
  let observer;
  function open(index, trigger) {
    inline?.autoplay?.pause();
    host.querySelector("video")?.pause();
    if (config.history && !config.inlineOnly) {
      const url = new URL(location.href);
      if (url.searchParams.get(parameter) !== items[index].id) {
        url.searchParams.set(parameter, items[index].id);
        history.pushState(history.state, "", url);
      }
    }
    activeDialog = buildGallery({
      host,
      config: config.inlineOnly ? { ...config, history: false } : config,
      items: [...items],
      start: index,
      links,
      trigger,
    }).dialog;
    const session = activeDialog;
    activeDialog.on("close", ({ reason }) => {
      activeDialog = undefined;
      if (config.history && !config.inlineOnly && reason !== "history") {
        const url = new URL(location.href);
        url.searchParams.delete(parameter);
        history.replaceState(history.state, "", url);
      }
    });
    activeDialog.on("close", () => session.destroy());
  }
  if (!config.standalone && !config.inlineOnly) {
    const grid = root.querySelector(".previews") ?? element("div", null, "previews");
    const supplied = [...grid.children];
    const indexes = config.virtual ? [0, 24999, 49999, 74999, 99999] : items.map((_, i) => i);
    for (const index of indexes.slice(0, config.previewCount)) {
      const item = items[index % items.length];
      const link = supplied[links.size] ?? element(item.src ? "a" : "button");
      if (!link.childElementCount) {
        if (!item.src) link.type = "button";
        link.append(preview(item, config.lightboxOnly));
        if (item.src) link.href = item.src;
        if (item.poster) link.append(element("span", "Video"));
        if (config.virtual) link.append(element("span", (index + 1).toLocaleString("en-US")));
      }
      link.addEventListener("click", (event) => {
        if (
          event.altKey ||
          event.metaKey ||
          event.ctrlKey ||
          event.shiftKey ||
          !window.HTMLDialogElement?.prototype.showModal
        )
          return;
        event.preventDefault();
        open(index, link);
      });
      links.set(index, link);
      grid.append(link);
    }
    if (!config.lightboxOnly) root.append(element("h3", "Lightbox"));
    root.append(grid);
    if (config.history && !config.inlineOnly) {
      function restore() {
        const id = new URL(location.href).searchParams.get(parameter);
        const index = items.findIndex((item) => item.id === id);
        if (index < 0) activeDialog?.close("history").catch(console.error);
        // A deep link may target a slide outside the preview grid, such as the video.
        else if (!activeDialog) open(index, links.get(index) ?? links.get(0));
      }
      window.addEventListener("popstate", restore, { signal: scope.signal });
      restore();
    }
    if (config.basic) {
      const link = element("a", "Open the third photograph");
      link.href = items[2].src;
      link.addEventListener("click", (event) => {
        if (
          event.ctrlKey ||
          event.metaKey ||
          event.shiftKey ||
          event.altKey ||
          !window.HTMLDialogElement?.prototype.showModal
        )
          return;
        event.preventDefault();
        open(2, link);
      });
      root.append(link);
    }
  }
  const dispose = () => {
    scope.abort();
    observer?.disconnect();
    activeDialog?.destroy();
    inline?.zoom?.destroy();
    inline?.gallery?.destroy();
  };
  dispose.index = () => inline?.gallery?.currIndex;
  if (config.lightboxOnly) return dispose;
  if (!config.inlineOnly) root.append(element("h3", "Inline"));
  root.append(host);
  function activate() {
    if (inline) return;
    if (config.standalone) {
      const zoom = render(items[0], config, false);
      inline = { zoom };
      const controls = element("div", null, "gallery-actions");
      const percentage = element("output");
      const pan = (step) =>
        zoom.panTo(
          { x: zoom.pan.x + step, y: zoom.pan.y },
          { animate: true, velocity: { x: step / 500, y: 0 } },
        );
      const left = control("Pan left", () => pan(100));
      const right = control("Pan right", () => pan(-100));
      const original = control("1:1", () =>
        zoom.zoomTo(1, undefined, { animate: true, clamp: true }),
      );
      const fit = control("Fit", () => zoom.reset({ animate: true }));
      // Content loading may publish provisional bounds. Wait for the first measured frame.
      for (const button of [left, right, original, fit]) button.disabled = true;
      controls.append(left, fit, percentage, original, right);
      zoom.on("ready", () => {
        original.disabled = fit.disabled = false;
        const unsubscribe = zoom.state.subscribe(
          ({ zoom, bounds, pan }) => {
            left.disabled = pan.x >= bounds.max.x;
            right.disabled = pan.x <= bounds.min.x;
            percentage.textContent = Math.round(zoom * 100) + "%";
          },
          { immediate: true },
        );
        zoom.on("destroy", unsubscribe);
      });
      zoom.mount(host);
      host.after(controls);
    } else {
      inline = buildGallery({ host, config, items: [...items], start: config.start ?? 0, links });
      if (config.basic || (config.inlineOnly && !config.previewOnly))
        host.after(
          control("Open current photo in lightbox", (button) =>
            open(inline.gallery.currIndex, button),
          ),
        );
    }
  }
  if ("IntersectionObserver" in window) {
    observer = new IntersectionObserver(([entry]) => {
      if (entry.isIntersecting) activate();
      inline?.autoplay?.setActive(entry.isIntersecting);
      if (!entry.isIntersecting) host.querySelector("video")?.pause();
    });
    observer.observe(host);
  } else activate();
  return dispose;
}
