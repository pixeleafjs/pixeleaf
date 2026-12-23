import {
  AnimationCoordinator,
  HtmlContent,
  VideoContent,
  PluginHost,
  ResourceScope,
  Store,
  TypedEventEmitter,
  ViewportStore,
  slideData,
  type SlideEvents,
  type ZoomControls,
  type Content,
  type Plugin,
  type Point,
  type Size,
  type View,
} from "@pixeleafjs/core";
import {
  GestureController,
  calculatePanBounds,
  clamp,
  project,
  rubberBand,
  zoomPointPan,
  type GestureEvents,
  type PanBounds,
  type ZoomLevels,
} from "@pixeleafjs/gestures";
import {
  contentToViewport,
  recalculateGeometry,
  resolveZoom,
  rotatedSize,
  viewportToContent,
  zoomLimits,
} from "./geometry.js";

const ZOOM_SPRING = {
  positionTolerance: 0.001,
  velocityTolerance: 0.002,
  naturalFrequency: 18,
  dampingRatio: 1,
};
/** Current transform, limits and interaction state. */
export interface ZoomState {
  /** Current scale relative to intrinsic dimensions. */
  zoom: number;
  /** Offset from the centered position. */
  pan: Point;
  /** Clockwise rotation in degrees. */
  rotation: Rotation;
  /** Calculated zoom levels. */
  levels: ZoomLevels;
  /** Current pan limits. */
  bounds: PanBounds;
  /** Whether an interaction is underway. */
  interacting: boolean;
}

/** State, readiness, dismissal requests and inherited slide events. */
export interface ZoomViewEvents extends SlideEvents {
  /** Zoom content is ready. */
  ready: {
    /** View that emitted this notification. */
    view: ZoomView;
  };
  /** The selection or view state changes. */
  change: ZoomState;
  /** A single tap is recognized. */
  tap: {
    /** Contact coordinates relative to the gesture surface in CSS pixels. */
    point: Point;
  };
  /** The user starts interacting with the view. */
  interactionstart: {
    /** View that emitted this notification. */
    view: ZoomView;
  };
  /** Advisory. The active host decides whether to close. Geometry still settles. */
  closeintent: {
    /** Gesture that crossed the dismissal threshold. */
    reason: "vertical-drag" | "pinch";
    /** Normalized dismissal progress from zero to one. */
    progress: number;
  };
  /** The owning instance is being destroyed. */
  destroy: {
    /** View that emitted this notification. */
    view: ZoomView;
  };
}

/** Named sizing policy or a scale relative to native image dimensions. */
type ZoomMode = "fit" | "fill" | "original" | number;
/** Clockwise rotation in quarter turns. */
export type Rotation = 0 | 90 | 180 | 270;

/** Configure one content view. Set logical page direction on the enclosing PageView. */
export interface ZoomViewOptions {
  /** Media to mount and transform. */
  content: Content;
  /** Borrowed surface. Original position and attributes are restored on destroy. */
  viewportElement?: HTMLElement;
  /** Initial scale or a numeric ratio. Defaults to fit. */
  initialZoom?: ZoomMode;
  /** Target of toggle zoom. Defaults to original. */
  secondaryZoom?: ZoomMode;
  /** Clockwise rotation in degrees. Defaults to 0. */
  rotation?: Rotation;
  /**
   * Upper scale limit. Auto uses the larger of 1 and four times Fit. Defaults to max(1, fit ×
   * 4).
   */
  maxZoomLevel?: number;
  /** Lower scale limit. Omit for the computed minimum. Defaults to Fit or min(1, fit). */
  minZoomLevel?: number;
  /** Allow 1:1 below Fit on small originals. Defaults to false. Explicit minimum wins. */
  allowZoomOutToOriginal?: boolean;
  /** Choose how wheel input is interpreted. Defaults to auto. */
  wheelMode?: "auto" | "zoom" | "pan";
  /** Toggle zoom on double tap. Defaults to true. */
  doubleTapZoom?: boolean;
  /** Allow a vertical drag to request closing in a horizontal lightbox. Defaults to true. */
  closeOnVerticalDrag?: boolean;
  /** Allow a pinch below fit to request closing. Defaults to true. */
  pinchToClose?: boolean;
  /** Axis for passing gestures to PageView. Defaults to x. */
  navigationAxis?: "x" | "y";
  /**
   * Inline uses cooperative input for page scrolling. Choose a policy in the lightbox.
   * Uses the content policy when provided and otherwise allows all gestures.
   */
  gesturePolicy?: "all" | "cooperative" | "none";
  /** List of plugins installed during construction. Defaults to an empty list. */
  plugins?: Plugin<ZoomView>[];
}

function cloneState(state: ZoomState): ZoomState {
  return {
    ...state,
    pan: { ...state.pan },
    levels: { ...state.levels },
    bounds: { min: { ...state.bounds.min }, max: { ...state.bounds.max } },
  };
}

/** Owns the supplied content. Mount attaches the surface, and `ready` signals successful content loading. */
export class ZoomView extends TypedEventEmitter<ZoomViewEvents> implements View, ZoomControls {
  /** Root element used by ZoomView for layout and input. */
  readonly element: HTMLElement;
  /** Element containing the transformed media. */
  readonly contentElement: HTMLElement;
  /** Observe snapshots without publishing changes or clearing other subscriptions. */
  get state(): Pick<Store<Readonly<ZoomState>>, "value" | "subscribe"> {
    return this.#state;
  }
  readonly #state: Store<ZoomState>;
  /** Plugin host for this instance. */
  readonly plugins: PluginHost<ZoomView>;
  readonly #scope = new ResourceScope();
  readonly #animations = new AnimationCoordinator();
  #viewport?: ViewportStore;
  #gestures: GestureController | undefined;
  #gestureScope = new ResourceScope();
  #contentSize: Size = { width: 1, height: 1 };
  #lastViewportSize: Size = { width: 1, height: 1 };
  #pinchStartZoom = 1;
  #pinchStartCenter: Point = { x: 0, y: 0 };
  #panStart: Point = { x: 0, y: 0 };
  #navigationGesture = false;
  #pageAxis?: "x" | "y";
  #userZoomed = false;
  // Mounting the surface and completing content loading are separate milestones.
  #contentState: "idle" | "loading" | "ready" | { error: unknown } = "idle";
  #destroyed = false;

  /**
   * Prepare a content surface and install plugins. A DOM is required and plugin errors
   * propagate.
   */
  constructor(
    /** Construction settings retained by ZoomView. Treat them as immutable. */
    readonly options: ZoomViewOptions,
  ) {
    super();
    if (typeof document === "undefined")
      throw new Error("ZoomView can be imported during SSR but must be constructed in a browser");
    this.element = options.viewportElement ?? document.createElement("div");
    if (options.viewportElement) this.#borrowViewport(options.viewportElement);
    this.element.classList.add("pl-zoom-view");
    if (!this.element.hasAttribute("tabindex")) this.element.tabIndex = 0;
    this.contentElement = document.createElement("div");
    this.contentElement.className = "pl-zoom-view__content";
    this.element.append(this.contentElement);
    const levels = { fit: 1, fill: 1, original: 1 };
    const bounds = calculatePanBounds(this.#contentSize, { width: 1, height: 1 }, 1);
    this.#state = new Store<ZoomState>({
      zoom: 1,
      pan: { x: 0, y: 0 },
      rotation: options.rotation ?? 0,
      levels,
      bounds,
      interacting: false,
    });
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
  }

  #borrowViewport(element: HTMLElement): void {
    const parent = element.parentNode;
    const next = element.nextSibling;
    const hadClass = element.classList.contains("pl-zoom-view");
    const hadTabIndex = element.hasAttribute("tabindex");
    const ready = element.dataset.ready;
    this.#scope.add(() => {
      this.contentElement.remove();
      if (!hadClass) element.classList.remove("pl-zoom-view");
      if (!hadTabIndex) element.removeAttribute("tabindex");
      if (ready === undefined) delete element.dataset.ready;
      else element.dataset.ready = ready;
      if (element.parentNode === parent) return;
      if (parent) parent.insertBefore(element, next?.parentNode === parent ? next : null);
      else element.remove();
    });
  }

  /** Data associated with this content. */
  get data(): unknown {
    return slideData(this.options.content);
  }
  /** Effective bounds in intrinsic image units, recomputed on resize. */
  get zoomRange(): {
    /** Smallest selectable scale after resolving the fit policy. */
    min: number;
    /** Largest selectable scale after applying configured limits. */
    max: number;
  } {
    return zoomLimits(this.state.value.levels, this.options);
  }
  /** Initial scale after resolving the configured mode. */
  get initialZoom(): number {
    const { levels } = this.state.value;
    return resolveZoom(this.options.initialZoom, levels.fit, levels, this.options);
  }
  /** Target scale for toggle zoom. */
  get secondaryZoom(): number {
    const { levels } = this.state.value;
    return resolveZoom(this.options.secondaryZoom, levels.original, levels, this.options);
  }
  /** Active pan, zoom or reset motion on this surface. */
  get isAnimating(): boolean {
    return this.#animations.isRunning;
  }
  /** Current scale relative to intrinsic dimensions. */
  get zoom(): number {
    return this.state.value.zoom;
  }
  /** Offset from the centered position. */
  get pan(): Point {
    return { ...this.state.value.pan };
  }
  /** Clockwise rotation in degrees. */
  get rotation(): Rotation {
    return this.state.value.rotation;
  }
  /** Current viewport dimensions. */
  get viewportSize(): Size {
    return (
      this.#viewport?.value ?? {
        width: this.element.clientWidth,
        height: this.element.clientHeight,
      }
    );
  }

  /**
   * Attach the surface and start content loading. Observe ready or error for asynchronous
   * completion.
   */
  mount(container: HTMLElement = this.element.parentElement ?? this.element): void {
    if (this.#destroyed) throw new Error("Cannot mount a destroyed ZoomView");
    if (container !== this.element && !this.element.isConnected) container.append(this.element);
    if (typeof this.#contentState === "object") {
      this.emit("error", this.#contentState);
      return;
    }
    if (!this.#gestures) this.#mountGestures(container);
    if (this.#contentState !== "idle") {
      this.#viewport?.measure();
      this.#recalculate(false);
      return;
    }
    this.#contentState = "loading";
    this.#viewport = new ViewportStore(this.element);
    this.#lastViewportSize = this.#viewport.value;
    this.#scope.add(this.#viewport.subscribe(() => this.#handleResize()));
    this.#scope.add(() => this.#viewport?.destroy());
    this.#mountContent().catch((error: unknown) => {
      console.error("ZoomView content listener failed", error);
    });
  }

  async #mountContent(): Promise<void> {
    try {
      const element = await this.options.content.mount({
        container: this.contentElement,
        signal: this.#scope.signal,
        viewportSize: this.viewportSize,
      });
      if (this.#scope.signal.aborted) return;
      this.contentElement.replaceChildren(element);
      const size = this.options.content.intrinsicSize;
      this.#contentSize = size ?? {
        width: Math.max(
          element.scrollWidth,
          element.getBoundingClientRect().width,
          this.viewportSize.width,
        ),
        height: Math.max(
          element.scrollHeight,
          element.getBoundingClientRect().height,
          this.viewportSize.height,
        ),
      };
      element.style.width = `${this.#contentSize.width}px`;
      element.style.height = `${this.#contentSize.height}px`;
      this.#recalculate(true);
      if (this.#destroyed) return;
      this.#contentState = "ready";
      this.element.dataset.ready = "true";
    } catch (error) {
      if (this.#scope.signal.aborted) return;
      this.#contentState = { error };
      this.emit("error", { error });
      return;
    }
    this.emit("ready", { view: this });
  }

  #mountGestures(container: HTMLElement): void {
    const { content, gesturePolicy } = this.options;
    // A native player may occupy only part of its slide. Listen on the whole
    // slide for paging, without enabling zoom gestures on the content itself.
    const navigationOnly =
      this.#pageAxis === "x" &&
      gesturePolicy === undefined &&
      (content instanceof VideoContent ||
        (content instanceof HtmlContent && content.options.gesturePolicy === undefined));
    this.contentElement.classList.toggle("pl-zoom-view__content--paging", navigationOnly);
    const gestures = navigationOnly
      ? new GestureController(container, {
          policy: "cooperative",
          shouldHandle: (event) =>
            event instanceof PointerEvent &&
            event.pointerType === "touch" &&
            !event.defaultPrevented,
        })
      : new GestureController(this.element, {
          policy: gesturePolicy ?? content.gesturePolicy ?? "all",
          wheelMode: this.options.wheelMode ?? "auto",
        });
    this.#gestures = gestures;
    const scope = this.#gestureScope;
    scope.add(() => gestures.destroy());
    this.#bindGestures(gestures, scope, navigationOnly);
  }

  #bindGestures(gestures: GestureController, scope: ResourceScope, navigationOnly: boolean): void {
    scope.add(
      gestures.on("pointerdown", () => {
        this.#setState({ interacting: true });
        this.emit("interactionstart", { view: this });
      }),
    );
    scope.add(
      gestures.on("interactionend", () => {
        this.#navigationGesture = false;
        this.#setState({ interacting: false });
      }),
    );
    scope.add(
      gestures.on("panstart", ({ axis }) => {
        this.#animations.stopAll();
        this.#panStart = this.pan;
        const state = this.state.value;
        this.#navigationGesture =
          axis === (this.#pageAxis ?? this.options.navigationAxis ?? "x") &&
          state.zoom <= state.levels.fit * 1.01;
        if (this.#navigationGesture) this.emit("navigationstart", { axis });
      }),
    );
    scope.add(
      gestures.on("pan", ({ total, axis, velocity }) => {
        const state = this.state.value;
        if (this.#navigationGesture) {
          this.emit("navigationmove", {
            axis,
            offset: axis === "x" ? total.x : total.y,
            velocity: axis === "x" ? velocity.x : velocity.y,
          });
          return;
        }
        if (navigationOnly) return;
        const next = { x: this.#panStart.x + total.x, y: this.#panStart.y + total.y };
        this.#applyPan({
          x: rubberBand(next.x, state.bounds.min.x, state.bounds.max.x),
          y: rubberBand(next.y, state.bounds.min.y, state.bounds.max.y),
        });
      }),
    );
    scope.add(gestures.on("panend", (event) => this.#endPan(event, navigationOnly)));
    if (navigationOnly) return;
    this.#bindPinch(gestures, scope);
    scope.add(
      gestures.on("doubletap", ({ point }) => {
        if (this.options.doubleTapZoom === false) return;
        const target =
          Math.abs(this.zoom - this.initialZoom) < 0.01 ? this.secondaryZoom : this.initialZoom;
        this.zoomTo(target, point, { animate: true });
      }),
    );
    scope.add(gestures.on("tap", ({ point }) => this.emit("tap", { point })));
    scope.add(
      gestures.on("wheel", ({ point, delta, zoomDelta }) => {
        if (zoomDelta !== 1) this.zoomTo(this.zoom * zoomDelta, point);
        else this.panTo({ x: this.pan.x - delta.x, y: this.pan.y - delta.y });
      }),
    );
  }

  #endPan(
    { total, velocity, axis, cancelled }: GestureEvents["panend"],
    navigationOnly: boolean,
  ): void {
    const initial = this.state.value.levels.fit;
    if (this.#navigationGesture) {
      const offset = axis === "x" ? total.x : total.y;
      const releaseVelocity = axis === "x" ? velocity.x : velocity.y;
      this.emit("navigationend", { axis, offset, velocity: releaseVelocity, cancelled });
      this.#navigationGesture = false;
      return;
    }
    if (navigationOnly) return;
    if (
      !cancelled &&
      this.options.closeOnVerticalDrag !== false &&
      axis === "y" &&
      this.zoom <= initial * 1.01 &&
      (Math.abs(total.y) > this.viewportSize.height * 0.3 || Math.abs(velocity.y) > 0.5)
    ) {
      this.#requestClose({
        reason: "vertical-drag",
        progress: clamp(Math.abs(total.y) / this.viewportSize.height, 0, 1),
      });
      if (!this.#destroyed) this.#finishPan({ x: 0, y: 0 });
    } else {
      this.#finishPan(cancelled ? { x: 0, y: 0 } : velocity);
    }
  }
  #bindPinch(gestures: GestureController, scope: ResourceScope): void {
    scope.add(
      gestures.on("pinchstart", ({ center }) => {
        this.#animations.stopAll();
        this.#navigationGesture = false;
        this.#pinchStartZoom = this.zoom;
        this.#pinchStartCenter = center;
        this.#panStart = this.pan;
      }),
    );
    scope.add(
      gestures.on("pinch", ({ center, scale }) => {
        const target = this.#pinchStartZoom * scale;
        const limits = zoomLimits(this.state.value.levels, this.options);
        const min = this.options.pinchToClose === false ? limits.min : limits.min * 0.6;
        const max = limits.max * 1.15;
        const zoom = rubberBand(target, min, max, 0.2);
        const ratio = zoom / this.#pinchStartZoom;
        const viewportCenter = { x: this.viewportSize.width / 2, y: this.viewportSize.height / 2 };
        const bounds = calculatePanBounds(
          rotatedSize(this.#contentSize, this.rotation),
          this.viewportSize,
          zoom,
        );
        const pan = {
          x:
            center.x -
            viewportCenter.x -
            (this.#pinchStartCenter.x - viewportCenter.x - this.#panStart.x) * ratio,
          y:
            center.y -
            viewportCenter.y -
            (this.#pinchStartCenter.y - viewportCenter.y - this.#panStart.y) * ratio,
        };
        this.#setState({ zoom, pan, bounds });
        this.#render();
      }),
    );
    scope.add(
      gestures.on("pinchend", ({ scale, cancelled }) => {
        if (
          !cancelled &&
          this.options.pinchToClose !== false &&
          this.zoom < this.state.value.levels.fit * 0.75 &&
          scale < 1
        ) {
          this.#requestClose({
            reason: "pinch",
            progress: clamp(1 - this.zoom / this.state.value.levels.fit, 0, 1),
          });
        }
        this.zoomTo(this.zoom, undefined, { animate: true });
      }),
    );
  }
  #requestClose(intent: ZoomViewEvents["closeintent"]): void {
    try {
      this.emit("closeintent", intent);
    } catch (error) {
      console.error("ZoomView closeintent listener failed", error);
    }
  }

  #handleResize(): void {
    if (this.viewportSize.width > 0 && this.viewportSize.height > 0) {
      this.#animations.stopAll();
      this.#recalculate(false);
    }
  }
  #recalculate(
    reset: boolean,
    options: {
      previousContentSize?: Size;
      rotation?: Rotation;
      preserveAbsoluteZoom?: boolean;
    } = {},
  ): void {
    const viewport = this.viewportSize;
    if (viewport.width <= 0 || viewport.height <= 0) return;
    const next = recalculateGeometry({
      previous: this.state.value,
      previousViewport: this.#lastViewportSize,
      previousContentSize: options.previousContentSize ?? this.#contentSize,
      contentSize: this.#contentSize,
      viewport,
      rotation: options.rotation ?? this.rotation,
      preserveUserView: !reset && this.#userZoomed,
      preserveAbsoluteZoom: options.preserveAbsoluteZoom ?? false,
      options: this.options,
    });
    this.#lastViewportSize = { ...viewport };
    if (!reset) {
      this.#publish(next, true);
      return;
    }
    // Initial geometry is already valid. A subscriber failure is not a content failure.
    try {
      this.#publish(next, true);
    } catch (error) {
      this.#render();
      console.error("ZoomView initial state listener failed", error);
    }
  }

  #setState(patch: Partial<ZoomState>): void {
    this.#publish({ ...this.state.value, ...patch }, false);
  }

  #publish(next: ZoomState, renderBeforeChange: boolean): void {
    if (this.#destroyed) return;
    this.#state.set(next);
    // eslint-disable-next-line @typescript-eslint/no-unnecessary-condition -- A subscriber can destroy the view without replacing its snapshot.
    if (this.#destroyed || this.state.value !== next) return;
    if (renderBeforeChange) this.#render();
    this.emit("change", cloneState(next));
  }

  readonly #animationFailed = (error: unknown): void => {
    // A listener can throw after state changes and before the transform is written.
    this.#render();
    console.error("ZoomView animation failed", error);
  };

  #applyPan(pan: Point): void {
    this.#setState({ pan });
    this.#render();
  }

  #render(): void {
    if (this.#destroyed) return;
    const { pan, rotation, zoom } = this.state.value;
    this.contentElement.style.transform = `translate3d(calc(-50% + ${pan.x}px), calc(-50% + ${pan.y}px), 0) scale(${zoom}) rotate(${rotation}deg)`;
  }

  /** Scale around the specified viewport point or the center. */
  zoomTo(
    zoom: number,
    point?: Point,
    options: {
      /** Use spring motion instead of applying the change immediately. Defaults to false. */
      animate?: boolean;
      /** Keep the target in range unless explicitly false. */
      clamp?: boolean;
    } = {},
  ): void {
    if (this.#destroyed) return;
    const { min, max } = zoomLimits(this.state.value.levels, this.options);
    const target = options.clamp === false ? zoom : clamp(zoom, min, max);
    this.#userZoomed = Math.abs(target - this.initialZoom) > 0.01;
    const startZoom = this.zoom;
    const focus = point ?? { x: this.viewportSize.width / 2, y: this.viewportSize.height / 2 };
    const startPan = this.pan;
    const targetPan = zoomPointPan(startPan, startZoom, target, focus, this.viewportSize);
    const apply = (value: number): void => {
      const progress = startZoom === target ? 1 : (value - startZoom) / (target - startZoom);
      const bounds = calculatePanBounds(
        rotatedSize(this.#contentSize, this.rotation),
        this.viewportSize,
        value,
      );
      const pan = {
        x: clamp(startPan.x + (targetPan.x - startPan.x) * progress, bounds.min.x, bounds.max.x),
        y: clamp(startPan.y + (targetPan.y - startPan.y) * progress, bounds.min.y, bounds.max.y),
      };
      this.#setState({ zoom: value, pan, bounds });
      this.#render();
    };
    this.#animations.stopAll();
    if (options.animate)
      this.#animations
        .spring({
          from: startZoom,
          to: target,
          ...ZOOM_SPRING,
          onUpdate: apply,
        })
        .catch(this.#animationFailed);
    else apply(target);
  }

  /** Move to a bounded offset from the center. */
  panTo(
    pan: Point,
    options: {
      /** Use spring motion instead of applying the change immediately. Defaults to false. */
      animate?: boolean;
      /** Initial pan speed in CSS pixels per millisecond on each axis. */
      velocity?: Point;
    } = {},
  ): void {
    if (this.#destroyed) return;
    const bounds = this.state.value.bounds;
    const target = {
      x: clamp(pan.x, bounds.min.x, bounds.max.x),
      y: clamp(pan.y, bounds.min.y, bounds.max.y),
    };
    this.#animations.stopAll();
    if (!options.animate) {
      this.#applyPan(target);
      return;
    }
    const start = this.pan;
    this.#animations
      .springPoint({
        from: start,
        to: target,
        ...(options.velocity ? { velocity: options.velocity } : {}),
        positionTolerance: 0.5,
        velocityTolerance: 0.02,
        onUpdate: (value) => this.#applyPan(value),
      })
      .catch(this.#animationFailed);
  }

  #finishPan(velocity: Point): void {
    const bounds = this.state.value.bounds;
    this.panTo(
      {
        x: clamp(this.pan.x + project(velocity.x), bounds.min.x, bounds.max.x),
        y: clamp(this.pan.y + project(velocity.y), bounds.min.y, bounds.max.y),
      },
      { animate: true, velocity },
    );
  }

  /** Return to the initial transform. */
  reset(
    options: {
      /** Use spring motion instead of applying the change immediately. Defaults to false. */
      animate?: boolean;
    } = {},
  ): void {
    if (this.#destroyed) return;
    this.#userZoomed = false;
    const targetZoom = this.initialZoom;
    const startZoom = this.zoom;
    const startPan = this.pan;
    const apply = (progress: number): void => {
      const zoom = progress === 1 ? targetZoom : startZoom + (targetZoom - startZoom) * progress;
      const bounds = calculatePanBounds(
        rotatedSize(this.#contentSize, this.rotation),
        this.viewportSize,
        zoom,
      );
      this.#setState({
        zoom,
        pan: { x: startPan.x * (1 - progress), y: startPan.y * (1 - progress) },
        bounds,
      });
      this.#render();
    };
    this.#animations.stopAll();
    if (options.animate)
      this.#animations
        .spring({
          from: 0,
          to: 1,
          ...ZOOM_SPRING,
          onUpdate: apply,
        })
        .catch(this.#animationFailed);
    else apply(1);
  }

  /** Choose the axis used for slide navigation. */
  setNavigationAxis(axis: "x" | "y"): void {
    this.#pageAxis = axis;
  }

  /** Rotate by a supported quarter-turn orientation. */
  setRotation(rotation: Rotation): void {
    if (this.#destroyed) return;
    if (rotation === this.state.value.rotation) return;
    this.#animations.stopAll();
    this.#recalculate(false, { rotation, preserveAbsoluteZoom: true });
  }

  /** Set positive finite intrinsic dimensions. */
  setContentSize(size: Size): void {
    if (this.#destroyed) return;
    if (
      !Number.isFinite(size.width) ||
      !Number.isFinite(size.height) ||
      size.width <= 0 ||
      size.height <= 0
    ) {
      throw new RangeError("Content dimensions must be positive and finite");
    }
    if (size.width === this.#contentSize.width && size.height === this.#contentSize.height) return;
    const previousSize = this.#contentSize;
    this.#contentSize = { ...size };
    const content = this.contentElement.firstElementChild;
    if (content instanceof HTMLElement) {
      content.style.width = `${size.width}px`;
      content.style.height = `${size.height}px`;
    }
    this.#animations.stopAll();
    this.#recalculate(false, { previousContentSize: previousSize });
  }

  /** Convert content coordinates to viewport coordinates. */
  contentToViewport(point: Point): Point {
    return contentToViewport(point, this.state.value, this.#contentSize, this.viewportSize);
  }

  /** Convert viewport coordinates to content coordinates. */
  viewportToContent(point: Point): Point {
    return viewportToContent(point, this.state.value, this.#contentSize, this.viewportSize);
  }

  /** Detach from the host for possible reuse. */
  unmount(): void {
    if (this.#destroyed) return;
    this.#gestures?.cancel();
    this.#gestureScope.dispose();
    this.#gestures = undefined;
    this.#gestureScope = new ResourceScope();
    this.#animations.stopAll();
    this.element.remove();
  }

  /** Stop input and animation, destroy content and release the borrowed surface. */
  destroy(): void {
    if (this.#destroyed) return;
    this.#destroyed = true;
    this.#gestureScope.dispose();
    this.#scope.dispose();
    this.#animations.destroy();
    this.plugins.destroy();
    this.#contentState = "idle";
    this.#state.clear();
    if (!this.options.viewportElement) this.element.remove();
    let failure: { error: unknown } | undefined;
    try {
      this.options.content.destroy();
    } catch (error) {
      failure = { error };
    }
    this.emitFinal("destroy", { view: this }, failure);
  }
}
