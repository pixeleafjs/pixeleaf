import {
  AnimationCoordinator,
  PluginHost,
  ResourceScope,
  SlideStateStore,
  Store,
  TypedEventEmitter,
  ViewportStore,
  createCancellableAction,
  isInteractiveTarget,
  type SlideEvents,
  type CancellableAction,
  type Plugin,
  type SlideId,
  type Size,
  type View,
} from "@pixeleafjs/core";
import {
  axisSign,
  direction as directionOf,
  normalize,
  slideOffset,
  swipeDirection,
  wantedIndexes,
} from "./navigation.js";
import { SlideCollection, type CollectionEdit, type Replacement } from "./slide-collection.js";
import { pauseSlideMedia, SlideWindow, type MountedRecord } from "./slide-window.js";

/** Selects the primary navigation axis. */
export type PageDirection = "horizontal" | "vertical";
/** Built-in ways to switch the active slide. */
export type PageTransition = "swipe" | "crossfade" | "instant";

/** Provides a stable ID, priority, cancellation signal and per-slide state. */
export interface SlideRenderContext {
  /** Zero-based slide position. */
  index: number;
  /** Stable slide identifier. */
  id: SlideId;
  /** Abort signal for the current lifetime. */
  signal: AbortSignal;
  /** Current viewport dimensions. */
  viewportSize: Size;
  /** Current slide or preload request. */
  priority: "current" | "preload";
  /** State stores for the slide collection. */
  state: SlideStateStore;
}

/** A renderer can return a DOM element or a view. */
export type SlideRenderable = View | HTMLElement;
/**
 * Resolves one request. Release partial work on abort.
 * PageView takes ownership of returned views, including late results.
 */
export type SlideRenderer = (
  context: SlideRenderContext,
) => SlideRenderable | Promise<SlideRenderable>;

/** Rendered slide, stable ID, current position and host element. */
export interface PageSlide {
  /** Zero-based slide position. */
  index: number;
  /** Stable slide identifier. */
  id: SlideId;
  /** Rendered slide content. */
  content: SlideRenderable;
  /** Mounted element associated with the slide content. */
  element: HTMLElement;
}

/**
 * Navigation, rendering and lifecycle events. Use beforechange to veto navigation and
 * error.retry to repeat a failed render.
 */
export interface PageViewEvents {
  /** A requested change can be prevented synchronously. */
  beforechange: CancellableAction<{
    /** Zero-based position before the request. */
    from: number;
    /** Requested zero-based destination. */
    to: number;
  }>;
  /** Accepted after all beforechange listeners. Settlement still requires change. */
  navigationstart: {
    /** Zero-based position before the request. */
    from: number;
    /** Requested zero-based destination. */
    to: number;
  };
  /** The selection or view state changes. */
  change: {
    /** Zero-based position in the current collection. */
    index: number;
    /** Stable identity of the affected slide. */
    id: SlideId;
    /** Mounted slide associated with this notification. */
    slide: PageSlide;
  };
  /** Track motion starts or finishes. */
  motionchange: {
    /** True while navigation motion is active. */
    active: boolean;
  };
  /** Rendering begins for a current or preloaded slide. */
  renderstart: {
    /** Zero-based position in the current collection. */
    index: number;
    /** Stable identity of the affected slide. */
    id: SlideId;
    /** Whether the request serves the selection or a preloaded neighbor. */
    priority: "current" | "preload";
  };
  /** A newly rendered view has mounted. Its content may still load or fail. */
  renderend: {
    /** Zero-based position in the current collection. */
    index: number;
    /** Stable identity of the affected slide. */
    id: SlideId;
    /** Mounted slide associated with this notification. */
    slide: PageSlide;
  };
  /** Reports a failure. The payload retains the original error. */
  error: {
    /** Zero-based position in the current collection. */
    index: number;
    /** Stable identity of the affected slide. */
    id: SlideId;
    /** Original failure reported by the operation. */
    error: unknown;
    /** Request another render while this slide still belongs to the active generation. */
    retry: () => void;
  };
  /** The collection size or identity mapping changes. */
  collectionchange: {
    /** Number of slides after the collection edit. */
    count: number;
  };
  /** A new diagnostic snapshot is available. */
  diagnostics: PageViewDiagnostics;
  /** The owning instance is being destroyed. */
  destroy: {
    /** View that emitted this notification. */
    view: PageView;
  };
}

/** Snapshot of active, cached and pending work. */
export interface PageViewDiagnostics {
  /** Current zero-based index. */
  currentIndex: number;
  /** Current stable identifier. */
  currentId?: SlideId;
  /** Number of mounted slides. */
  mountedSlides: number;
  /** Number of retained slides. */
  cachedSlides: number;
  /** Unfinished requests. */
  pendingRequests: number;
  /** Names of installed plugins. */
  activePlugins: string[];
}

/** Source, destination, direction and interruption signal for custom motion. */
export interface CustomTransitionContext {
  /** Outgoing slide, when available. */
  from?: PageSlide;
  /** Incoming slide. */
  to: PageSlide;
  /** Motion direction, with zero for no displacement. */
  direction: -1 | 0 | 1;
  /** Abort signal for the current lifetime. */
  signal: AbortSignal;
}

/** Configure navigation, rendering and the virtual window. */
export interface PageViewOptions {
  /** Connected host for the slide track. */
  viewportElement: HTMLElement;
  /** Initial count. A change reported by a function on refresh replaces the current count. */
  slideCount: number | (() => number);
  /** Stable IDs for original source indexes. Inserted IDs are provided to replaceSlides. */
  getSlideId?: (index: number) => SlideId;
  /** Create a view immediately or after a cancellable metadata lookup. */
  slideRenderer: SlideRenderer;
  /** Non-negative integer radius or a pair [before, after]. Defaults to [1, 2]. */
  preload?: number | [before: number, after: number];
  /** Bound reusable slides with maxItems. Defaults to 10 items. */
  cache?: {
    /** Non-negative integer slide cache capacity. Defaults to 10. */
    maxItems?: number;
  };
  /** Zero-based start position. Defaults to 0. */
  initialIndex?: number;
  /**
   * Main navigation axis. Vertical mode takes precedence over drag to close. Defaults to
   * horizontal.
   */
  direction?: PageDirection;
  /** Reverse horizontal navigation. Defaults to false. */
  rtl?: boolean;
  /** Wrap around both collection boundaries. Defaults to false. */
  loop?: boolean;
  /**
   * Motion between slides. Custom transition functions receive an interruption signal.
   * Defaults to swipe.
   */
  transition?: PageTransition | ((context: CustomTransitionContext) => void | Promise<void>);
  /** Milliseconds for crossfade. Zero disables programmatic motion. Swipe uses spring physics. */
  transitionDuration?: number;
  /** Handle navigation keys within the gallery. Defaults to true. */
  keyboard?: boolean;
  /** Install HistoryPlugin alongside selected UI modules. */
  plugins?: Plugin<PageView>[];
}

function reportPreloadFailure(error: unknown): void {
  console.error("PageView preload failed", error);
}

function reportNavigationFailure(error: unknown): void {
  console.error("PageView navigation failed", error);
}

/** Starts rendering on construction. Observe `change` for settled navigation and `error` for slide failures. */
export class PageView extends TypedEventEmitter<PageViewEvents> implements View {
  /** Root element used by PageView for layout and input. */
  readonly element: HTMLElement;
  /** Requested position. A target may still be rendering. */
  /** Committed zero-based selection. Use goTo to request a change. */
  get index(): Pick<Store<Readonly<number>>, "value" | "subscribe"> {
    return this.#index;
  }
  readonly #index: Store<number>;
  /** Stores keyed by stable slide ID. */
  readonly slideStates = new SlideStateStore();
  /** Plugin host for this instance. */
  readonly plugins: PluginHost<PageView>;
  readonly #scope = new ResourceScope();
  readonly #animations = new AnimationCoordinator();
  readonly #viewport: ViewportStore;
  readonly #window: SlideWindow;
  readonly #collection: SlideCollection;
  #generation = 0;
  // Mounted content chosen for the transition, before the settled change event.
  #current: MountedRecord | undefined;
  #destroyed = false;
  #transitionController: AbortController | undefined;
  #transitionVisualTarget: { index: number; offset: number } | undefined;
  // Track origin. During motion the adjacent slide can already be current.
  #visualIndex: number;
  #trackOffset = 0;
  #gestureStartOffset = 0;
  #interactive = false;
  #motionActive = false;
  #motionToken = 0;
  #interruption: ResourceScope | undefined;

  /**
   * Borrow a DOM viewport, validate the count and install plugins before loading slides. Setup
   * failures propagate.
   * @throws If the DOM is unavailable, the count is invalid or plugin setup fails.
   */
  constructor(
    /** Construction settings retained by PageView. Treat them as immutable. */
    readonly options: PageViewOptions,
  ) {
    super();
    if (typeof document === "undefined")
      throw new Error("PageView can be imported during SSR but must be constructed in a browser");
    if (!Number.isSafeInteger(options.initialIndex ?? 0))
      throw new RangeError("Invalid initialIndex");
    const preload = options.preload ?? [1, 2];
    const distances = typeof preload === "number" ? [preload, preload] : preload;
    if (distances.length !== 2 || distances.some((n) => !Number.isSafeInteger(n) || n < 0)) {
      throw new RangeError("Preload distances must be non-negative integers");
    }
    this.#collection = new SlideCollection(options.slideCount, options.getSlideId);
    this.element = options.viewportElement;
    this.#window = new SlideWindow({
      page: this,
      notify: (name, event) => this.#notify(name, event),
      collection: this.#collection,
      viewportSize: () => this.#viewport.value,
      generation: () => this.#generation,
      bindNavigation: (listen) => {
        listen("navigate", ({ direction }) => this.goTo(this.currIndex + direction));
        listen("interactionstart", () => {
          if (!this.#interruption) this.#cancelMotion();
        });
        listen("navigationstart", ({ axis }) => this.#startNavigation(axis));
        listen("navigationmove", (event) => this.#moveNavigation(event));
        listen("navigationend", (event) => {
          this.#endNavigation(event).catch(reportNavigationFailure);
        });
      },
      failed: (record) => {
        if (this.#current !== record) return;
        this.#current = undefined;
        if (this.#transitionController) this.#cancelMotion();
      },
      layout: (errorIndex) => {
        if (errorIndex === this.currIndex && !this.#motionActive) {
          this.#current = undefined;
          this.#completeVisualTransition(errorIndex);
        } else {
          this.#positionSlides();
        }
      },
    });
    this.#prepareViewport();
    this.#index = new Store(this.#normalize(options.initialIndex ?? 0));
    this.#visualIndex = this.index.value;
    this.#viewport = new ViewportStore(this.element);
    this.#scope.add(() => this.#viewport.destroy());
    this.#scope.add(
      this.#viewport.subscribe(() => {
        this.#refresh().catch(reportNavigationFailure);
      }),
    );
    this.plugins = new PluginHost(this);
    try {
      for (const plugin of options.plugins ?? []) this.plugins.use(plugin);
    } catch (error) {
      try {
        this.destroy();
      } catch (cleanupError) {
        console.error("Plugin rollback failed", cleanupError);
      }
      throw error;
    }
    const realm = this.element.ownerDocument.defaultView ?? window;
    if (options.keyboard !== false)
      this.#scope.listen(this.element, "keydown", (event) => {
        if (event instanceof realm.KeyboardEvent) this.#onKeyDown(event);
      });
    this.#scope.listen(
      this.element,
      "pointerdown",
      (event) => {
        if (event instanceof realm.PointerEvent && !isInteractiveTarget(event))
          this.#takeOverMotion(event.pointerId);
      },
      { capture: true },
    );
    this.#refresh().catch(reportNavigationFailure);
  }

  #prepareViewport(): void {
    const { element, options } = this;
    const hadClass = element.classList.contains("pl-page-view");
    const vertical = element.classList.contains("pl-page-view--vertical");
    const dir = element.getAttribute("dir");
    const focusable = element.hasAttribute("tabindex");
    const offset = element.style.getPropertyValue("--pl-track-offset");
    const priority = element.style.getPropertyPriority("--pl-track-offset");
    this.#scope.add(() => {
      if (!hadClass) element.classList.remove("pl-page-view");
      if (!vertical && options.direction === "vertical")
        element.classList.remove("pl-page-view--vertical");
      if (!focusable) element.removeAttribute("tabindex");
      if (options.rtl) {
        if (dir === null) element.removeAttribute("dir");
        else element.setAttribute("dir", dir);
      }
      element.style.setProperty("--pl-track-offset", offset, priority);
    });
    element.classList.add("pl-page-view");
    if (options.direction === "vertical") element.classList.add("pl-page-view--vertical");
    if (options.rtl) element.dir = "rtl";
    if (!focusable) element.tabIndex = 0;
  }

  /** Current zero-based slide position. */
  get currIndex(): number {
    return this.index.value;
  }
  /** Last active mounted slide, possibly absent during loading or on an empty collection. */
  get currSlide(): PageSlide | undefined {
    return this.#current;
  }
  /** Number of slides in the collection. */
  get slideCount(): number {
    return this.#collection.count;
  }
  /** Whether the gallery track is displaced from its current visual origin. */
  get isShifted(): boolean {
    return !this.#destroyed && this.#trackOffset !== 0;
  }
  /** Whether navigation motion is active. */
  get isMoving(): boolean {
    return this.#motionActive;
  }
  /** Snapshot of rendering and resource counts. */
  get diagnostics(): PageViewDiagnostics {
    const id = this.slideCount ? this.#collection.idAt(this.currIndex) : undefined;
    return {
      currentIndex: this.currIndex,
      ...(id === undefined ? {} : { currentId: id }),
      mountedSlides: this.#window.mounted.size,
      cachedSlides: this.#window.cacheSize,
      pendingRequests: this.#window.pendingCount,
      activePlugins: this.plugins.names,
    };
  }

  /** Attach the viewport and refresh its measurements and visible slide window. */
  mount(container: HTMLElement): void {
    if (this.#destroyed) return;
    if (!this.element.isConnected) container.append(this.element);
    this.#viewport.measure();
    this.#refresh().catch(reportNavigationFailure);
  }

  /**
   * Request the following slide. Return whether navigation was accepted, before visual
   * settlement.
   */
  next(): boolean {
    return this.goTo(this.currIndex + 1);
  }
  /**
   * Request the preceding slide. Return whether navigation was accepted, before visual
   * settlement.
   */
  prev(): boolean {
    return this.goTo(this.currIndex - 1);
  }

  /**
   * Requests a zero-based index. A later request may interrupt navigation.
   * @returns Whether the request was accepted.
   */
  goTo(
    index: number,
    options: {
      /** Override the built-in transition for this request only. */
      transition?: PageTransition;
    } = {},
  ): boolean {
    if (this.#destroyed || this.slideCount === 0 || !Number.isSafeInteger(index)) return false;
    const target = this.#normalize(index);
    if (target === this.currIndex && this.#current) return false;
    if (!this.#requestNavigation(target)) return false;
    const previous = this.currIndex;
    const requestedDirection = directionOf(index - previous);
    if (!this.#interruptMotion(target)) return false;
    const generation = this.#generation;
    this.#commitIndex(target);
    if (!this.#isCurrent(generation)) return false;
    this.#refresh(previous, options.transition, requestedDirection).catch(reportNavigationFailure);
    return true;
  }

  /** Update collection length using a non-negative safe integer. */
  setSlideCount(count: number): void {
    if (this.#destroyed) return;
    const edit = this.#collection.resize(count);
    this.#collectionChanged(edit, this.#normalize(this.currIndex));
  }

  /** Edit an index range while preserving surviving IDs. Invalid offsets raise RangeError. */
  replaceSlides(change: Replacement): void {
    if (this.#destroyed) return;
    const index = this.currIndex;
    const id = this.slideCount ? this.#collection.idAt(index) : undefined;
    const edit = this.#collection.replace(change);
    const target =
      id === undefined
        ? 0
        : (edit.relocate(index, id) ?? Math.min(edit.start, this.slideCount - 1));
    this.#collectionChanged(edit, this.#normalize(target));
  }

  // Store commits before notifying subscribers. A failed observer cannot roll back the index.
  #commitIndex(index: number): void {
    try {
      this.#index.set(index);
    } catch (error) {
      console.error("PageView index subscriber failed", error);
    }
  }

  #collectionChanged(edit: CollectionEdit, target: number): void {
    const generation = ++this.#generation;
    // Finish remapping before disposal can reenter through user code.
    const release = new ResourceScope();
    this.#window.remap(edit, release);
    if (this.#current && !this.#window.mounted.has(this.#current.id)) this.#current = undefined;
    for (const id of edit.removed) this.slideStates.delete(id);
    if (!this.slideCount) this.slideStates.clear();
    try {
      this.#commitIndex(target);
      if (!this.#isCurrent(generation)) return;
      this.#cancelMotion();
      if (this.#isCurrent(generation))
        this.#completeVisualTransition(this.#current?.index ?? target);
    } finally {
      release.dispose();
    }
    if (!this.#isCurrent(generation)) return;
    this.#notify("collectionchange", { count: this.slideCount });
    if (this.#isCurrent(generation)) this.#refresh().catch(reportNavigationFailure);
  }

  /** Refresh local edits. A changed count callback supplies a new absolute length. */
  refresh(): void {
    if (this.#destroyed) return;
    const edit = this.#collection.refresh();
    if (edit) this.#collectionChanged(edit, this.#normalize(this.currIndex));
    else this.#refresh().catch(reportNavigationFailure);
  }

  /** Request another render after a failure. */
  retry(index = this.currIndex): void {
    if (this.#destroyed || !Number.isSafeInteger(index) || index < 0 || index >= this.slideCount)
      return;
    const id = this.#collection.idAt(index);
    if (this.#window.removeFailure(id)) {
      if (this.#current?.id === id) this.#current = undefined;
      // The active navigation will request its neighbors when it settles.
      if (index !== this.currIndex) {
        const settled = this.#current?.index === this.currIndex && !this.#motionActive;
        if (settled && this.#wantedIndexes().includes(index)) {
          this.#window.ensure(index, "preload", this.#generation).catch(reportPreloadFailure);
        }
        return;
      }
    }
    const generation = this.#generation;
    this.#window.invalidate(id, generation);
    if (this.#isCurrent(generation)) this.#refresh().catch(reportNavigationFailure);
  }

  #isCurrent(generation: number, record?: MountedRecord): boolean {
    return (
      !this.#destroyed &&
      generation === this.#generation &&
      (!record || this.#window.mounted.get(record.id) === record)
    );
  }

  async #refresh(
    previousIndex = this.currIndex,
    forcedTransition?: PageTransition,
    requestedDirection?: -1 | 0 | 1,
  ): Promise<void> {
    if (this.#destroyed) return;
    const generation = ++this.#generation;
    if (this.slideCount === 0) {
      this.#window.releaseOutside(new Set(), generation);
      if (!this.#isCurrent(generation)) return;
      this.#current = undefined;
      this.#visualIndex = 0;
      this.#setTrack(0);
      this.#emitDiagnostics();
      return;
    }
    const currentIndex = this.currIndex;
    const wanted = new Set(this.#wantedIndexes().map((index) => this.#collection.idAt(index)));
    if (this.#current) wanted.add(this.#current.id);
    this.#retainMountedTransitionPath(wanted, currentIndex);
    this.#window.releaseOutside(wanted, generation);

    const current = await this.#window.ensure(currentIndex, "current", generation);
    if (!current || !this.#isCurrent(generation, current)) return;
    const previous = this.#current;
    this.#current = current;
    const direction = requestedDirection ?? directionOf(currentIndex - previousIndex);
    await this.#transition(previous, current, direction, forcedTransition);
    if (!this.#isCurrent(generation, current)) return;
    this.#positionSlides();
    this.#trimWindow(generation);
    if (!this.#publishChange(current, generation)) return;

    await this.#preloadNeighbors(this.#wantedIndexes(), generation);
  }

  // Observer failures must not abort settlement or turn a mounted slide into a load error.
  #notify<K extends keyof PageViewEvents>(name: K, event: PageViewEvents[K]): void {
    try {
      this.emit(name, event);
    } catch (error) {
      console.error(`PageView ${name} listener failed`, error);
    }
  }

  #publishChange(slide: MountedRecord, generation: number): boolean {
    if (!this.#isCurrent(generation, slide)) return false;
    this.#notify("change", { index: slide.index, id: slide.id, slide });
    if (!this.#isCurrent(generation, slide)) return false;
    this.#emitDiagnostics();
    return this.#isCurrent(generation, slide);
  }

  #prepareCrossfade(to: MountedRecord): string {
    const originalOffset = to.host.style.getPropertyValue("--pl-offset");
    to.host.style.setProperty("--pl-offset", "0");
    return originalOffset;
  }
  #prepareSwipe(to: MountedRecord, direction: -1 | 0 | 1): number {
    // A sparse virtual window may have no continuous path to a distant target.
    const targetOffset = this.#slideOffset(to.index);
    let visualOffset = targetOffset;
    if (!this.#hasMountedTransitionPath(targetOffset)) {
      visualOffset = (direction || 1) * axisSign(this.options);
    }
    this.#transitionVisualTarget = { index: to.index, offset: visualOffset };
    to.host.style.setProperty("--pl-offset", String(visualOffset));
    return visualOffset;
  }
  // Only the active motion can publish a visual commit. Recheck after each external effect.
  async #transition(
    from: MountedRecord | undefined,
    to: MountedRecord,
    direction: -1 | 0 | 1,
    forced?: PageTransition,
  ): Promise<void> {
    const generation = this.#generation;
    this.#cancelMotion();
    if (!this.#isCurrent(generation, to)) return;
    const token = ++this.#motionToken;
    const controller = new AbortController();
    this.#transitionController = controller;
    const active = (): boolean => token === this.#motionToken && this.#isCurrent(generation, to);
    try {
      this.#setMotionActive(true);
      if (!active()) return;
      from?.host.removeAttribute("inert");
      to.host.removeAttribute("inert");
      if (typeof this.options.transition === "function") {
        await this.options.transition({
          ...(from ? { from } : {}),
          to,
          direction,
          signal: controller.signal,
        });
        if (active()) this.#completeVisualTransition(to.index);
        return;
      }
      const transition = forced ?? this.options.transition ?? "swipe";
      const duration = matchMedia("(prefers-reduced-motion: reduce)").matches
        ? 0
        : (this.options.transitionDuration ?? 260);
      if (to.index === this.#visualIndex && this.#trackOffset !== 0) {
        await this.#animateTrack(0, 0, token);
        if (active()) this.#completeVisualTransition(to.index);
        return;
      }
      if (!from || from === to || transition === "instant" || duration === 0) {
        this.#completeVisualTransition(to.index);
        return;
      }
      if (transition === "crossfade") {
        const originalOffset = this.#prepareCrossfade(to);
        await Promise.all([
          this.#animations.animate(from.host, [{ opacity: 1 }, { opacity: 0 }], {
            duration,
            easing: "ease-out",
          }),
          this.#animations.animate(to.host, [{ opacity: 0 }, { opacity: 1 }], {
            duration,
            easing: "ease-out",
          }),
        ]);
        if (!active()) return;
        to.host.style.setProperty("--pl-offset", originalOffset);
        from.host.style.opacity = "";
        to.host.style.opacity = "";
      } else {
        const visualOffset = this.#prepareSwipe(to, direction);
        await this.#animateTrack(-visualOffset * this.#axisSize(), 0, token);
      }
      if (active()) this.#completeVisualTransition(to.index);
    } catch (error) {
      if (!active()) return;
      // A failed transition does not invalidate successfully mounted content.
      this.#completeVisualTransition(to.index);
      const retry = (): void => {
        if (this.#isCurrent(generation, to)) this.retry(to.index);
      };
      this.#notify("error", { index: to.index, id: to.id, error, retry });
    } finally {
      if (token === this.#motionToken) {
        if (this.#transitionController === controller) this.#transitionController = undefined;
        this.#transitionVisualTarget = undefined;
        this.#setMotionActive(false);
      }
    }
  }

  #positionSlides(): void {
    for (const record of this.#window.mounted.values()) {
      const offset = this.#slideOffset(record.index);
      record.host.style.setProperty("--pl-offset", String(offset));
      const current = offset === 0;
      if (!current && record.host.getAttribute("aria-hidden") !== "true")
        pauseSlideMedia(record.host);
      record.host.setAttribute("aria-hidden", String(!current));
      if ("inert" in record.host) record.host.inert = !current;
    }
  }

  #startNavigation(axis: "x" | "y"): void {
    if (!this.#isNavigationAxis(axis) || this.slideCount < 2) return;
    const generation = this.#generation;
    this.#cancelMotion();
    if (!this.#isCurrent(generation)) return;
    this.#interactive = true;
    this.#setMotionActive(true);
    // eslint-disable-next-line @typescript-eslint/no-unnecessary-condition -- A motionchange listener can cancel the gesture synchronously.
    if (!this.#interactive || !this.#isCurrent(generation)) return;
    this.#gestureStartOffset = this.#trackOffset;
    this.#ensureInteractiveNeighbors().catch(reportNavigationFailure);
  }

  #moveNavigation(event: SlideEvents["navigationmove"]): void {
    if (!this.#interactive || !this.#isNavigationAxis(event.axis)) return;
    let offset = this.#gestureStartOffset + event.offset;
    const direction = directionOf(-offset * axisSign(this.options));
    if (!this.#canMove(direction)) offset *= 0.35;
    this.#setTrack(offset);
  }

  async #endNavigation(event: SlideEvents["navigationend"]): Promise<void> {
    if (!this.#interactive || !this.#isNavigationAxis(event.axis)) return;
    this.#interactive = false;
    const intended = swipeDirection(
      this.#trackOffset,
      event.velocity,
      this.#axisSize(),
      this.options,
    );
    const generation = this.#generation;
    let diff = !event.cancelled && this.#canMove(intended) ? intended : 0;
    const token = ++this.#motionToken;
    const releaseVelocity = event.cancelled ? 0 : event.velocity;
    try {
      if (diff) {
        const targetIndex = this.#normalize(this.#visualIndex + diff);
        if (!this.#requestNavigation(targetIndex)) diff = 0;
        if (token !== this.#motionToken || !this.#isCurrent(generation)) return;
      }
      if (!diff) {
        await this.#animateTrack(0, releaseVelocity, token);
        if (
          token === this.#motionToken &&
          this.#isCurrent(generation) &&
          this.currIndex === this.#visualIndex
        )
          this.#trimWindow(generation);
        return;
      }

      const targetIndex = this.#normalize(this.#visualIndex + diff);
      const target = await this.#window.ensure(targetIndex, "current", generation);
      if (token !== this.#motionToken || !this.#isCurrent(generation)) return;
      if (!target || !this.#isCurrent(generation, target)) {
        await this.#animateTrack(0, releaseVelocity, token);
        return;
      }

      target.host.removeAttribute("inert");
      await this.#animateTrack(this.#stepOffset(diff), releaseVelocity, token);
      if (token !== this.#motionToken || !this.#isCurrent(generation, target)) return;
      this.#commitIndex(targetIndex);
      if (token !== this.#motionToken || !this.#isCurrent(generation, target)) return;
      this.#current = target;
      this.#completeVisualTransition(targetIndex);
      if (this.#publishChange(target, generation))
        this.#settleCollectionAfterNavigation().catch(reportNavigationFailure);
    } catch (error) {
      if (token === this.#motionToken && this.#isCurrent(generation)) {
        this.#completeVisualTransition(this.#visualIndex);
      }
      throw error;
    } finally {
      if (token === this.#motionToken) this.#setMotionActive(false);
    }
  }

  async #loadNeighbors(indexes: number[], generation: number): Promise<void> {
    await Promise.all(
      indexes.map((index) =>
        this.#window.ensure(index, "preload", generation).catch(reportPreloadFailure),
      ),
    );
  }

  async #ensureInteractiveNeighbors(): Promise<void> {
    const generation = this.#generation;
    const indexes: number[] = [];
    if (this.#canMove(-1)) indexes.push(this.#normalize(this.#visualIndex - 1));
    if (this.#canMove(1)) indexes.push(this.#normalize(this.#visualIndex + 1));
    await this.#loadNeighbors(indexes, generation);
    if (this.#isCurrent(generation)) this.#positionSlides();
  }

  #trimWindow(generation: number): number[] {
    const indexes = this.#wantedIndexes();
    const wanted = new Set(indexes.map((index) => this.#collection.idAt(index)));
    this.#window.releaseOutside(wanted, generation);
    return indexes;
  }

  async #settleCollectionAfterNavigation(): Promise<void> {
    const generation = ++this.#generation;
    const indexes = this.#trimWindow(generation);
    await this.#preloadNeighbors(indexes, generation);
  }

  async #preloadNeighbors(indexes: number[], generation: number): Promise<void> {
    const neighbors = indexes.filter((index) => index !== this.currIndex);
    await this.#loadNeighbors(neighbors, generation);
    if (this.#isCurrent(generation)) {
      this.#positionSlides();
      this.#emitDiagnostics();
    }
  }

  #isNavigationAxis(axis: "x" | "y"): boolean {
    return axis === (this.options.direction === "vertical" ? "y" : "x");
  }

  #axisSize(): number {
    return this.options.direction === "vertical"
      ? this.#viewport.value.height
      : this.#viewport.value.width;
  }

  #slideOffset(index: number): number {
    return slideOffset(index, this.#visualIndex, this.slideCount, this.options);
  }

  #retainMountedTransitionPath(wanted: Set<SlideId>, targetIndex: number): void {
    if (Math.abs(this.#trackOffset) > 0.5) {
      for (const record of this.#window.mounted.values()) wanted.add(record.id);
    }
    const targetOffset = this.#slideOffset(targetIndex);
    if (!targetOffset) return;
    for (const record of this.#window.mounted.values()) {
      const offset = this.#slideOffset(record.index);
      if (
        Math.sign(offset) === Math.sign(targetOffset) &&
        Math.abs(offset) <= Math.abs(targetOffset)
      ) {
        wanted.add(record.id);
      }
    }
  }

  #hasMountedTransitionPath(targetOffset: number): boolean {
    if (!targetOffset) return true;
    const offsets = new Set(
      [...this.#window.mounted.values()].map((record) => this.#slideOffset(record.index)),
    );
    const direction = Math.sign(targetOffset);
    for (let offset = direction; Math.abs(offset) <= Math.abs(targetOffset); offset += direction) {
      if (!offsets.has(offset)) return false;
    }
    return true;
  }

  #canMove(direction: -1 | 0 | 1): boolean {
    if (!direction) return false;
    return (
      this.options.loop === true ||
      (this.#visualIndex + direction >= 0 && this.#visualIndex + direction < this.slideCount)
    );
  }

  #stepOffset(diff: number): number {
    if (!diff) return 0;
    const rtlFactor = axisSign(this.options);
    return -diff * rtlFactor * this.#axisSize();
  }

  #setTrack(offset: number): void {
    this.#trackOffset = Number.isFinite(offset) ? offset : 0;
    this.element.style.setProperty("--pl-track-offset", `${this.#trackOffset}px`);
  }

  async #animateTrack(target: number, velocity: number, token: number): Promise<void> {
    const from = this.#trackOffset;
    if (Math.abs(from - target) < 0.5) {
      this.#setTrack(target);
      return;
    }
    await this.#animations.spring({
      from,
      to: target,
      velocity,
      naturalFrequency: 30,
      dampingRatio: 1,
      positionTolerance: 0.5,
      velocityTolerance: 0.05,
      onUpdate: (value) => {
        if (token === this.#motionToken) this.#setTrack(value);
      },
    });
  }

  #completeVisualTransition(index: number): void {
    this.#visualIndex = index;
    this.#setTrack(0);
    this.#positionSlides();
  }

  #takeOverMotion(pointerId: number): void {
    if (this.#interruption || (!this.isMoving && !this.isShifted)) return;
    if (!this.#interruptMotion()) return;
    // Preserve the exact coordinate until either panstart takes over or the contact ends.
    const scope = new ResourceScope();
    this.#interruption = scope;
    const generation = this.#generation;
    const realm = this.element.ownerDocument.defaultView ?? window;
    const release = (event: Event): void => {
      if (event instanceof realm.PointerEvent && event.pointerId !== pointerId) return;
      scope.dispose();
      this.#interruption = undefined;
      if (this.#isCurrent(generation))
        this.#settleInterruption(generation).catch(reportNavigationFailure);
    };
    for (const type of ["pointerup", "pointercancel", "lostpointercapture"]) {
      scope.listen(realm, type, release, { capture: true });
    }
    scope.listen(realm, "blur", release);
  }

  async #settleInterruption(generation: number): Promise<void> {
    const token = ++this.#motionToken;
    try {
      this.#setMotionActive(true);
      if (token !== this.#motionToken || !this.#isCurrent(generation)) return;
      await this.#animateTrack(0, 0, token);
      if (token !== this.#motionToken || !this.#isCurrent(generation)) return;
      this.#completeVisualTransition(this.#visualIndex);
      if (this.#current && this.#publishChange(this.#current, generation))
        this.#settleCollectionAfterNavigation().catch(reportNavigationFailure);
    } finally {
      if (token === this.#motionToken) this.#setMotionActive(false);
    }
  }

  #cancelMotion(): void {
    this.#interruption?.dispose();
    this.#interruption = undefined;
    this.#motionToken += 1;
    this.#interactive = false;
    this.#transitionController?.abort();
    this.#transitionController = undefined;
    this.#transitionVisualTarget = undefined;
    this.#animations.stopAll();
    this.#setMotionActive(false);
  }

  #requestNavigation(target: number): boolean {
    const generation = this.#generation;
    const action = createCancellableAction({ from: this.currIndex, to: target });
    this.emit("beforechange", action);
    if (action.defaultPrevented || !this.#isCurrent(generation)) return false;
    this.emit("navigationstart", action.detail);
    return this.#isCurrent(generation);
  }

  #setMotionActive(active: boolean): void {
    if (this.#motionActive === active) return;
    this.#motionActive = active;
    this.#notify("motionchange", { active });
  }

  #interruptMotion(target?: number): boolean {
    const generation = this.#generation;
    const interruptedTransition = this.#transitionController !== undefined;
    const interruptedTarget = this.#transitionVisualTarget;
    this.#cancelMotion();
    if (!this.#isCurrent(generation)) return false;
    if (!interruptedTransition) return true;
    const interruptedGeneration = ++this.#generation;
    const size = this.#axisSize();
    const physicalShift = size === 0 ? 0 : Math.round(-this.#trackOffset / size);
    // A continuous second step can keep the same origin even after crossing
    // halfway. Limit this to an already mounted path inside the preload window.
    if (physicalShift && target !== undefined && interruptedTarget && !this.options.loop) {
      const offset = this.#slideOffset(target);
      const extending = offset === interruptedTarget.offset + Math.sign(interruptedTarget.offset);
      if (
        extending &&
        wantedIndexes(this.#visualIndex, this.slideCount, this.options).includes(target) &&
        this.#hasMountedTransitionPath(offset)
      )
        return true;
    }
    if (physicalShift) {
      const rtlFactor = axisSign(this.options);
      const logicalShift = physicalShift * rtlFactor;
      const candidate = this.#visualIndex + logicalShift;
      const mappedTarget =
        interruptedTarget?.offset === physicalShift ? interruptedTarget.index : undefined;
      const nextIndex = mappedTarget ?? candidate;
      const valid = this.options.loop === true || (nextIndex >= 0 && nextIndex < this.slideCount);
      if (valid && this.#window.mounted.has(this.#collection.idAt(this.#normalize(nextIndex)))) {
        this.#visualIndex = this.#normalize(nextIndex);
        this.#setTrack(this.#trackOffset + physicalShift * size);
      }
    }
    this.#commitIndex(this.#visualIndex);
    if (!this.#isCurrent(interruptedGeneration)) return false;
    this.#current = this.#window.mounted.get(this.#collection.idAt(this.#visualIndex));
    this.#positionSlides();
    return true;
  }

  #wantedIndexes(): number[] {
    return wantedIndexes(this.currIndex, this.slideCount, this.options);
  }

  #normalize(index: number): number {
    return normalize(index, this.slideCount, this.options.loop);
  }

  #onKeyDown(event: KeyboardEvent): void {
    if (
      event.defaultPrevented ||
      event.isComposing ||
      event.altKey ||
      event.ctrlKey ||
      event.metaKey ||
      event.shiftKey ||
      this.slideCount === 0
    )
      return;
    if (isInteractiveTarget(event)) return;
    const horizontal = this.options.direction !== "vertical";
    const nextKey = horizontal ? (this.options.rtl ? "ArrowLeft" : "ArrowRight") : "ArrowDown";
    const previousKey = horizontal ? (this.options.rtl ? "ArrowRight" : "ArrowLeft") : "ArrowUp";
    if (event.key === nextKey || event.key === "PageDown") {
      event.preventDefault();
      this.next();
    } else if (event.key === previousKey || event.key === "PageUp") {
      event.preventDefault();
      this.prev();
    } else if (event.key === "Home") {
      event.preventDefault();
      this.goTo(0);
    } else if (event.key === "End") {
      event.preventDefault();
      this.goTo(this.slideCount - 1);
    }
  }

  #emitDiagnostics(): void {
    if (!this.#destroyed) this.#notify("diagnostics", this.diagnostics);
  }

  /**
   * Cancel navigation and rendering, release mounted and cached slides and restore the
   * viewport.
   */
  destroy(): void {
    if (this.#destroyed) return;
    this.#destroyed = true;
    this.#generation += 1;
    this.#motionToken += 1;
    this.#motionActive = false;
    this.#interactive = false;
    this.#current = undefined;
    this.#interruption?.dispose();
    this.#interruption = undefined;
    this.#window.destroy();
    this.#transitionController?.abort();
    this.#transitionController = undefined;
    this.#animations.destroy();
    this.plugins.destroy();
    this.slideStates.clear();
    this.#index.clear();
    this.#scope.dispose();
    this.emitFinal("destroy", { view: this });
  }
}
