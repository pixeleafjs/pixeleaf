import { hasZoomControls, slideData, ResourceScope, type ZoomControls } from "@pixeleafjs/core";
import type { GalleryDialog } from "@pixeleafjs/dialog";
import type { PageView, PageSlide } from "@pixeleafjs/page-view";
import {
  createIcon,
  type IconName as Icon,
  InformationPanel,
  ActionPanel as Panels,
  shareLink,
  type SlideDetails,
} from "@pixeleafjs/ui";

import defaults from "./defaults.json";

/** Register a button in the gallery toolbar. */
export interface ToolbarAction {
  /** Action identifier. */
  name: string;
  /** Required accessible name, independent of the visible icon. */
  label: string;
  /** Short visible text. The button uses its label when omitted. */
  icon?: string;
  /** Order of this toolbar action. Defaults to 0. */
  order?: number;
  /** Run a command with the current gallery and optional dialog. */
  onClick(context: {
    /** Page controller that owns the current selection. */
    gallery: PageView;
    /** Enclosing modal when the toolbar belongs to a dialog. */
    dialog?: GalleryDialog;
  }): void;
}

/** Compose controls with a gallery and optional plugins. */
export interface ClassicUIOptions {
  /** PageView controlled by this UI. */
  gallery: PageView;
  /** Provide the modal owner for close and fullscreen. */
  dialog?: GalleryDialog;
  /** Borrow this mount point or create a new div when omitted. */
  root?: HTMLElement;
  /** Supply plain text or a node for the current slide. Stop async work on abort. */
  caption?: (slide: PageSlide, signal: AbortSignal) => string | Node | Promise<string | Node>;
  /** Transform known-safe caption text into trusted markup. */
  trustedCaption?: (value: string) => string;
  /** Additional toolbar actions sorted by ascending order. */
  actions?: ToolbarAction[];
  /** Optional synchronous plain text metadata for the selected slide. */
  details?: (slide: PageSlide) => SlideDetails;
  /** Detached ThumbnailPlugin container. Released on dismissal or teardown. */
  thumbnails?: HTMLElement;
  /** Optional borrowed playback controller, normally an installed Autoplay. */
  autoplay?: {
    /** Whether activation should pause instead of starting playback. */
    readonly isPlaying: boolean;
    /** Optional timing source used by progress and countdown controls. */
    readonly state?: {
      /** Current timing snapshot for the active slide. */
      readonly value: {
        /** Fraction of the slide interval already elapsed. */
        progress: number;
        /** Milliseconds left until automatic advance. */
        remaining: number;
        /** Total slide interval in milliseconds. Zero hides timing controls. */
        duration: number;
        /** Set false to hide the play button for a short collection. */
        available?: boolean;
      };
    };
    /** Switch between playing and paused states. */
    toggle(): void;
    /** Report timing changes and return a disposer for this UI. */
    subscribe(
      listener: () => void,
      options?: {
        /** Deliver the current value during registration. Defaults to false. */
        immediate?: boolean;
      },
    ): () => void;
  };
  /** Display elapsed slide progress from the borrowed controller. Defaults to false. */
  progressBar?: boolean;
  /** Offer native fullscreen in a supported dialog. Defaults to true. */
  fullscreen?: boolean;
  /** Show Information when details are available. Defaults to true. */
  information?: boolean;
  /** Display remaining whole seconds, rounded up. Defaults to false. */
  numericCountdown?: boolean;
  /** Replace the path of a built-in toolbar icon in a 24 × 24 viewBox. */
  icons?: Partial<Record<Icon, string>>;
  /** Override accessible control names. Defaults to English labels. */
  labels?: Partial<Record<"previous" | "next" | "close" | "zoom" | "fullscreen", string>>;
  /** Create a node for the header slot. */
  header?: (slide: PageSlide) => Node;
  /** Create a node for the footer slot. */
  footer?: (slide: PageSlide) => Node;
}

function isZoomed(content: ZoomControls): boolean {
  const initial = content.initialZoom ?? content.state.value.levels.fit;
  return Math.abs(content.zoom - initial) >= 0.01;
}

/** Borrows the gallery and any supplied UI root. Destroy cancels pending slot updates. */
export class ClassicUI {
  /** Root element used by ClassicUI for layout and input. */
  readonly element: HTMLElement;
  /** Toolbar owned by this UI. Its buttons can move into the compact actions panel. */
  readonly toolbar: HTMLElement = document.createElement("div");
  readonly #scope = new ResourceScope();
  readonly #counter: HTMLElement = document.createElement("span");
  readonly #caption: HTMLElement = document.createElement("div");
  readonly #loading: HTMLElement = document.createElement("div");
  readonly #zoomButton: HTMLButtonElement;
  readonly #percent = document.createElement("span");
  readonly #minus: HTMLButtonElement;
  readonly #plus: HTMLButtonElement;
  readonly #info: HTMLButtonElement;
  readonly #share: HTMLButtonElement;
  readonly #category = document.createElement("div");
  readonly #panels: Panels;
  readonly #information: InformationPanel;
  readonly #menu = document.createElement("div");
  #details: SlideDetails = {};
  readonly #header: HTMLElement = document.createElement("div");
  readonly #footer: HTMLElement = document.createElement("div");
  #slideScope = new ResourceScope();

  /**
   * Attach controls to a borrowed gallery. Failed setup restores the root and releases
   * subscriptions.
   * @throws The original construction error after rollback.
   */
  constructor(
    /** Construction settings retained by ClassicUI. Treat them as immutable. */
    readonly options: ClassicUIOptions,
  ) {
    this.element = options.root ?? document.createElement("div");
    const originalClass = this.element.getAttribute("class");
    const hadClass = this.element.classList.contains("pl-ui");
    const parent = this.element.parentNode;
    let initialized = false;
    this.#scope.add(() => {
      if (initialized) {
        if (!hadClass) this.element.classList.remove("pl-ui");
        if (originalClass === null && !this.element.className)
          this.element.removeAttribute("class");
      } else if (originalClass === null) this.element.removeAttribute("class");
      else this.element.setAttribute("class", originalClass);
      if (!parent) this.element.remove();
    });
    try {
      this.element.classList.add("pl-ui");
      const { gallery, dialog } = options;
      const { top, dock } = this.#createToolbar();
      this.#panels = new Panels(this.#scope, dialog?.element ?? gallery.element, (name) =>
        this.#icon(name),
      );
      const playback = this.#addPlayback(top);
      const navigation = this.#navigation();
      const screen = this.#addDialogControls();
      this.#addCustomActions(top);
      const zoom = this.#addZoom(dock);
      this.#minus = zoom.minus;
      this.#plus = zoom.plus;
      this.#zoomButton = zoom.toggle;
      this.#info = this.#button("info", "Information", "information", () =>
        this.#panels.hide(false),
      );
      this.#information = this.#createInformation();
      this.#share = this.#shareButton(navigation.more);
      top.append(this.#info, this.#share);
      if (screen) top.append(screen.toggle);
      top.append(navigation.more);
      const compactActions = this.#responsiveActions(playback);
      const updateNavigation = () => navigation.update(compactActions, screen);
      this.#observeLayout(updateNavigation);
      this.#attach(navigation.previous, navigation.next);
      updateNavigation();
      this.#bindGallery();
      initialized = true;
    } catch (error) {
      this.destroy();
      throw error;
    }
  }

  #createToolbar() {
    this.toolbar.className = "pl-ui__toolbar";

    this.#counter.className = "pl-ui__counter";
    this.#counter.setAttribute("aria-live", "polite");

    this.#caption.className = "pl-ui__caption";
    this.#caption.dir = this.#category.dir = "auto";
    this.#caption.hidden = true;

    this.#loading.className = "pl-ui__loading";
    this.#loading.textContent = "Loading…";
    this.#loading.setAttribute("role", "status");
    this.#loading.hidden = true;

    this.#header.className = "pl-ui__header";
    this.#header.hidden = true;

    this.#footer.className = "pl-ui__footer";
    this.#footer.hidden = true;

    const top = document.createElement("div");
    top.className = "pl-ui__top";
    const dock = document.createElement("div");
    dock.className = "pl-ui__dock";
    const title = document.createElement("div");
    title.className = "pl-ui__title";
    this.#category.className = "pl-ui__category";
    title.append(this.#category, this.#caption);
    this.toolbar.append(this.#counter, top, title, dock);

    return { top, dock };
  }
  #addPlayback(top: HTMLElement) {
    const options = this.options;
    const { autoplay } = options;
    const playText = document.createTextNode("");

    let playControl: HTMLButtonElement | undefined;
    if (autoplay) {
      const play = this.#button("play", "Play slideshow", "play", () => {
        if (this.#menu.contains(play)) this.#panels.hide();
        autoplay.toggle();
      });
      const progress = document.createElement("progress");
      progress.className = "pl-ui__progress";
      progress.max = 1;
      progress.setAttribute("aria-label", "Slide progress");
      const countdown = document.createElement("span");
      countdown.className = "pl-ui__countdown";
      countdown.setAttribute("aria-live", "off");
      if (options.progressBar && autoplay.state) this.toolbar.append(progress);
      if (options.numericCountdown && autoplay.state) top.append(countdown);
      this.#scope.add(
        autoplay.subscribe(
          () => {
            const playing = autoplay.isPlaying;
            const state = autoplay.state?.value;
            if (state) {
              play.hidden = state.available === false;
              progress.hidden = countdown.hidden = !state.duration;
              if (options.progressBar) progress.value = state.progress;
              if (options.numericCountdown) {
                const remaining = `${Math.ceil(state.remaining / 1000)} s`;
                if (countdown.textContent !== remaining) countdown.textContent = remaining;
              }
            }
            if (play.getAttribute("aria-pressed") === String(playing)) return;
            play.setAttribute("aria-pressed", String(playing));
            play.title = playing ? "Pause slideshow" : "Play slideshow";
            play.setAttribute("aria-label", play.title);
            play.replaceChildren(this.#icon(playing ? "pause" : "play"));
            playText.data = play.title;
            if (play.parentElement === this.#menu) play.append(playText);
          },
          { immediate: true },
        ),
      );
      playControl = play;
      top.append(play);
    }
    return { playControl, playText };
  }
  #navigation() {
    const options = this.options;
    const { gallery } = options;
    const previous = this.#button(
      "previous",
      options.labels?.previous ?? defaults.labels.previous,
      "previous",
      () => gallery.prev(),
    );
    const next = this.#button("next", options.labels?.next ?? defaults.labels.next, "next", () =>
      gallery.next(),
    );
    this.#menu.className = "pl-ui__actions";
    const more = this.#button("more", "More actions", "more", () =>
      this.#panels.toggle(more, "more", this.#menu),
    );
    more.setAttribute("aria-expanded", "false");
    const back = this.#menuAction(previous.title, "previous", () => gallery.prev());
    const forward = this.#menuAction(next.title, "next", () => gallery.next());
    const first = this.#menuAction("First slide", "first", () => gallery.goTo(0), "Home");
    const last = this.#menuAction(
      "Last slide",
      "last",
      () => gallery.goTo(gallery.slideCount - 1),
      "End",
    );
    const update = (
      compactActions: (compact: boolean) => void,
      screen: { toggle: HTMLButtonElement; compact: HTMLButtonElement } | undefined,
    ) => {
      const loop = gallery.options.loop && gallery.slideCount > 1;
      previous.hidden = next.hidden = gallery.slideCount < 2;
      previous.disabled = !loop && gallery.currIndex <= 0;
      next.disabled = !loop && gallery.currIndex >= gallery.slideCount - 1;
      back.hidden = previous.disabled || previous.offsetWidth > 0;
      forward.hidden = next.disabled || next.offsetWidth > 0;
      first.hidden = gallery.currIndex === 0;
      last.hidden = gallery.currIndex >= gallery.slideCount - 1;
      if (screen) screen.compact.hidden = screen.toggle.hidden || screen.toggle.offsetWidth > 0;
      // A disconnected or hidden toolbar has no measured layout yet.
      const width = this.toolbar.clientWidth;
      if (width > 0) compactActions(width < 440);
      more.hidden = !this.#menu.querySelector("button:not([hidden])");
    };
    return { previous, next, more, update };
  }
  #observeLayout(updateNavigation: () => void) {
    const { gallery } = this.options;
    this.#scope.add(gallery.on("collectionchange", updateNavigation));
    if (typeof ResizeObserver === "function") {
      const resize = new ResizeObserver(() => {
        updateNavigation();
        // PageView may already have refreshed and returned focus to the covered trigger.
        if (
          this.#information.isSheet &&
          (!this.#panels.element.hidden || this.toolbar.contains(document.activeElement))
        ) {
          this.#panels.hide(false);
          this.#information.focusClose();
        } else if (
          !this.#panels.element.hidden &&
          this.#menu.contains(document.activeElement) &&
          !document.activeElement?.getClientRects().length
        ) {
          this.#panels.hide();
        }
      });
      this.#scope.add(() => resize.disconnect());
      resize.observe(this.element);
      resize.observe(this.toolbar);
    }
    this.#scope.add(
      gallery.on("change", () =>
        queueMicrotask(() => {
          if (!this.#scope.disposed) updateNavigation();
        }),
      ),
    );
    this.#scope.add(gallery.index.subscribe(updateNavigation, { immediate: true }));
  }
  #addDialogControls() {
    const options = this.options;
    const { dialog } = options;
    if (dialog) {
      const toggle = this.#button(
        "fullscreen",
        options.labels?.fullscreen ?? defaults.labels.fullscreen,
        "expand",
        () => {
          dialog.toggleFullscreen().catch((error: unknown) => {
            console.error("Pixeleaf fullscreen toggle failed", error);
          });
        },
      );
      toggle.hidden = toggle.disabled =
        !(options.fullscreen ?? defaults.fullscreen) ||
        typeof dialog.viewportElement.requestFullscreen !== "function" ||
        !document.fullscreenEnabled;
      const compact = this.#menuAction("Enter fullscreen", "expand", () => toggle.click());
      compact.hidden = toggle.hidden;

      toggle.setAttribute("aria-pressed", "false");
      this.#scope.add(
        dialog.on("fullscreenchange", ({ active }) => {
          toggle.setAttribute("aria-pressed", String(active));
          toggle.replaceChildren(this.#icon(active ? "shrink" : "expand"));
          compact.title = active ? "Exit fullscreen" : "Enter fullscreen";
          compact.setAttribute("aria-label", compact.title);
          compact.replaceChildren(this.#icon(active ? "shrink" : "expand"), compact.title);
        }),
      );
      this.toolbar.append(
        toggle,
        this.#button("close", options.labels?.close ?? defaults.labels.close, "close", () => {
          dialog
            .close("button")
            .catch((error: unknown) => console.error("Pixeleaf close button failed", error));
        }),
      );
      this.#scope.add(dialog.on("beforeclose", () => this.#panels.hide(false)));
      return { toggle, compact };
    }
    return undefined;
  }
  #addCustomActions(top: HTMLElement) {
    const options = this.options;
    const { gallery, dialog } = options;
    for (const action of [...(options.actions ?? [])].sort(
      (a, b) => (a.order ?? 0) - (b.order ?? 0),
    )) {
      const button = this.#button(action.name, action.label, undefined, () =>
        action.onClick({ gallery, ...(dialog ? { dialog } : {}) }),
      );
      button.textContent = action.icon ?? action.label;
      top.append(button);
    }
  }
  #addZoom(dock: HTMLElement) {
    const options = this.options;
    const { thumbnails } = options;
    const minus = this.#button("minus", "Zoom out", "minus", () => this.#stepZoom(1 / 1.5));
    const plus = this.#button("plus", "Zoom in", "plus", () => this.#stepZoom(1.5));
    const toggle = this.#button(
      "zoom",
      options.labels?.zoom ?? defaults.labels.zoom,
      "enlarge",
      () => this.#toggleZoom(),
    );
    toggle.append(this.#percent);
    const zoom = document.createElement("div");
    zoom.className = "pl-ui__tools";
    zoom.append(minus, toggle, plus);
    dock.append(zoom);
    if (thumbnails) {
      const button = this.#button("thumbnails", "Thumbnails", "grid", () =>
        this.#panels.toggle(button, "thumbnails", thumbnails),
      );
      zoom.append(button);
      this.#scope.listen(thumbnails, "click", (event) => {
        if (event.target instanceof Element && event.target.closest("button")) this.#panels.hide();
      });
    }
    return { minus, plus, toggle };
  }
  #createInformation() {
    const { dialog, gallery } = this.options;
    const panel = new InformationPanel(
      this.#scope,
      dialog?.element ?? gallery.element,
      this.#info,
      gallery,
      (name) => this.#icon(name),
    );
    if (dialog) this.#scope.add(dialog.on("close", () => panel.hide(false)));
    return panel;
  }
  #shareButton(more: HTMLButtonElement) {
    return this.#button("share", "Share", "forward", () => {
      const url = this.#details.shareUrl;
      if (!url) return;
      const compact = this.#menu.contains(this.#share);
      if (compact) this.#panels.hide();
      shareLink(url, compact ? more : this.#share, this.#panels, this.#slideScope.signal).catch(
        (error: unknown) => console.error("Sharing failed", error),
      );
    });
  }
  #responsiveActions({
    playControl,
    playText,
  }: {
    playControl: HTMLButtonElement | undefined;
    playText: Text;
  }) {
    const shareText = document.createTextNode(""); // Keep the original buttons and listeners when the toolbar collapses.
    let compactMode: boolean | undefined;
    const compactActions = (compact: boolean): void => {
      if (compact === compactMode) return;
      compactMode = compact;
      for (const button of [playControl, this.#share]) {
        if (!button) continue;
        button.classList.toggle("pl-ui__action", compact);
        const text = button === playControl ? playText : shareText;
        if (compact) {
          text.data = button.title;
          button.append(text);
          this.#menu.append(button);
        } else {
          text.remove();
          if (button === playControl) this.#info.before(button);
          else this.#info.after(button);
        }
      }
    };
    return compactActions;
  }
  #attach(previous: HTMLButtonElement, next: HTMLButtonElement) {
    const { dialog, gallery } = this.options;
    const surface = document.createElement("div");
    surface.className = "pl-ui__surface";
    surface.append(
      previous,
      next,
      this.#header,
      this.toolbar,
      this.#footer,
      this.#loading,
      this.#panels.element,
    );
    const controls = [surface, this.#information.element];
    this.#scope.add(() => {
      for (const control of controls) control.remove();
    });
    this.element.append(...controls);
    if (!this.element.parentNode) (dialog?.viewportElement ?? gallery.element).append(this.element);
  }
  #bindGallery() {
    const { gallery } = this.options;
    this.#scope.add(gallery.on("navigationstart", () => this.#panels.hide()));
    this.#scope.add(
      gallery.on("renderstart", ({ index, priority }) => {
        if (priority === "current" && index === gallery.currIndex) this.#loading.hidden = false;
      }),
    );
    this.#scope.add(
      gallery.on("error", ({ index }) => {
        if (index !== gallery.currIndex) return;
        if (!gallery.currSlide) this.#update(undefined);
        else this.#loading.hidden = true;
      }),
    );
    this.#scope.add(
      gallery.on("collectionchange", () => {
        if (!gallery.slideCount) this.#update(undefined);
      }),
    );
    this.#scope.add(
      gallery.on("change", ({ slide }) => {
        if (
          gallery.currSlide === slide &&
          gallery.currIndex === slide.index &&
          gallery.slideCount
        ) {
          this.#update(slide);
        }
      }),
    );
    this.#scope.add(gallery.on("destroy", () => this.destroy()));
    this.#update(gallery.currSlide);
    if (!gallery.currSlide && gallery.diagnostics.pendingRequests) this.#loading.hidden = false;
  }
  #icon(name: Icon): SVGElement {
    return createIcon(name, this.options.icons?.[name]);
  }

  #button(
    name: string,
    label: string,
    symbol: Icon | undefined,
    onClick: () => void,
  ): HTMLButtonElement {
    const button = document.createElement("button");
    button.type = "button";
    button.className = `pl-ui__${name}`;
    button.setAttribute("aria-label", label);
    button.title = label;
    if (symbol) button.append(this.#icon(symbol));
    this.#scope.listen(button, "click", onClick);
    return button;
  }

  #menuAction(label: string, symbol: Icon, run: () => void, shortcut?: string): HTMLButtonElement {
    const button = this.#button("action", label, symbol, () => {
      this.#panels.hide();
      run();
    });
    button.append(label);
    if (shortcut && this.options.gallery.options.keyboard !== false) {
      const key = document.createElement("kbd");
      button.removeAttribute("aria-label");
      button.setAttribute("aria-keyshortcuts", shortcut);
      key.textContent = shortcut;
      button.append(" ", key);
    }
    this.#menu.append(button);
    return button;
  }

  #update(slide: PageSlide | undefined): void {
    if (this.#scope.disposed) return;
    const previous = this.#slideScope;
    const scope = new ResourceScope();
    this.#slideScope = scope;
    const isActive = (): boolean => !scope.disposed;
    previous.dispose();
    if (!isActive()) return;
    this.#loading.hidden = true;
    this.#panels.hide();
    this.#counter.replaceChildren();
    if (slide) {
      const number = (value: number): HTMLElement => {
        const part = document.createElement("span");
        part.textContent = String(value);
        if (value < 10) part.className = "pl-ui__digit";
        return part;
      };
      this.#counter.append(number(slide.index + 1), " / ", number(this.options.gallery.slideCount));
    }
    this.#details = {};
    this.#showDetails();
    this.#syncZoomButton(slide);
    this.#renderSlot(this.#header, undefined);
    this.#renderSlot(this.#footer, undefined);
    this.#renderSlot(this.#caption, undefined);
    if (!slide) {
      this.#information.hide(false);
      return;
    }
    const data = slideData(slide.content);
    if (!isActive()) return;
    if (
      data &&
      typeof data === "object" &&
      "placeholderSrc" in data &&
      typeof data.placeholderSrc === "string" &&
      data.placeholderSrc
    ) {
      const frame = this.options.gallery.element;
      // CSS resolves a relative url() against the stylesheet, unlike an image src.
      const source = document.createElement("a");
      source.href = data.placeholderSrc;
      frame.style.setProperty("--pl-preview-image", "url(" + JSON.stringify(source.href) + ")");
      frame.classList.add("pl-ui-preview");
      scope.add(() => {
        frame.classList.remove("pl-ui-preview");
        frame.style.removeProperty("--pl-preview-image");
      });
    }
    if (hasZoomControls(slide.content)) {
      scope.add(
        slide.content.state.subscribe(() => {
          if (isActive()) this.#syncZoomButton(slide);
        }),
      );
    }
    if (!isActive()) return;
    this.#renderContent(slide, scope.signal).catch((error: unknown) => {
      if (isActive()) console.error("Pixeleaf UI renderer failed", error);
    });
  }

  async #renderContent(slide: PageSlide, signal: AbortSignal): Promise<void> {
    // Slot callbacks can synchronously initiate another navigation.
    const isActive = (): boolean => !signal.aborted;
    const details = this.options.details?.(slide);
    if (!isActive()) return;
    if (details) {
      this.#details = details;
      this.#showDetails();
      this.#syncZoomButton(slide);
    }
    const header = this.options.header?.(slide);
    if (!isActive()) return;
    this.#renderSlot(this.#header, header);
    const footer = this.options.footer?.(slide);
    if (!isActive()) return;
    this.#renderSlot(this.#footer, footer);
    if (!this.options.caption) return;
    const value = await this.options.caption(slide, signal);
    if (!isActive()) return;
    if (typeof value === "string" && this.options.trustedCaption) {
      const html = this.options.trustedCaption(value);
      if (!isActive()) return;
      this.#caption.innerHTML = html;
    } else if (typeof value === "string" && value.trim()) {
      // Keep arbitrary slot nodes and trusted HTML outside buttons. They may own controls.
      const button = document.createElement("button");
      button.type = "button";
      button.className = "pl-ui__caption-action";
      const text = document.createElement("span");
      text.textContent = value;
      button.append(text);
      button.onclick = () => {
        this.#panels.hide(false);
        this.#information.toggle(button);
      };
      this.#caption.append(button);
    } else if (typeof value !== "string") {
      this.#caption.append(value);
    }
    this.#caption.hidden = !this.#caption.hasChildNodes();
    this.#updateInformation(this.#caption.textContent);
  }

  #updateInformation(caption: string): void {
    this.#information.update(this.#details, caption);
    // A title remains readable through the caption even without extra information.
    this.#info.hidden =
      !(this.options.information ?? defaults.information) ||
      !(
        this.#details.description?.trim() ||
        Object.values(this.#details.metadata ?? {}).some((value) => value.trim())
      );
  }

  #showDetails(): void {
    this.#category.textContent = this.#details.category ?? "";
    this.#updateInformation("");
    const url = this.#details.shareUrl;
    this.#share.hidden = !url || !["http:", "https:"].includes(url.protocol);
  }

  #stepZoom(factor: number): void {
    const content = this.options.gallery.currSlide?.content;
    if (hasZoomControls(content))
      content.zoomTo(content.zoom * factor, undefined, { animate: true });
  }

  #toggleZoom(): void {
    const slide = this.options.gallery.currSlide;
    if (!slide || !hasZoomControls(slide.content)) return;
    if (isZoomed(slide.content)) slide.content.reset({ animate: true });
    else slide.content.zoomTo(slide.content.secondaryZoom ?? 1, undefined, { animate: true });
  }

  #syncZoomButton(slide: PageSlide | undefined): void {
    const zoomable =
      this.#details.zoom !== false && slide && hasZoomControls(slide.content)
        ? slide.content
        : undefined;
    this.#zoomButton.disabled = !zoomable;
    this.#zoomButton.hidden = this.#minus.hidden = this.#plus.hidden = !zoomable;
    if (zoomable) {
      const percent = `${Math.round(zoomable.zoom * 100)} %`;
      if (this.#percent.textContent !== percent) {
        this.#percent.textContent = percent;
        const label = this.options.labels?.zoom ?? defaults.labels.zoom;
        this.#zoomButton.setAttribute("aria-label", label + ", " + percent);
      }
      const range = "zoomRange" in zoomable ? zoomable.zoomRange : undefined;
      if (
        range &&
        typeof range === "object" &&
        "min" in range &&
        typeof range.min === "number" &&
        "max" in range &&
        typeof range.max === "number"
      ) {
        this.#minus.disabled = zoomable.zoom <= range.min + 0.001;
        this.#plus.disabled = zoomable.zoom >= range.max - 0.001;
      } else {
        this.#minus.disabled = zoomable.zoom <= zoomable.state.value.levels.fit + 0.001;
        this.#plus.disabled = false;
      }
      this.#zoomButton.title = isZoomed(zoomable)
        ? "Fit"
        : `Zoom to ${Math.round((zoomable.secondaryZoom ?? 1) * 100)}%`;
    }
    const zoomed = zoomable ? isZoomed(zoomable) : false;
    if (this.#zoomButton.getAttribute("aria-pressed") === String(zoomed)) return;
    this.#zoomButton.replaceChildren(this.#icon(zoomed ? "reduce" : "enlarge"), this.#percent);
    this.#zoomButton.setAttribute("aria-pressed", String(zoomed));
  }

  #renderSlot(element: HTMLElement, value: Node | undefined): void {
    element.replaceChildren();
    element.hidden = value === undefined;
    if (value !== undefined) element.append(value);
  }

  /** Release UI controls and listeners while leaving the borrowed gallery alive. */
  destroy(): void {
    this.#scope.dispose();
    this.#slideScope.dispose();
  }
}
