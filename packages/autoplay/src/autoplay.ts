import {
  ResourceScope,
  Store,
  TypedEventEmitter,
  hasZoomState,
  slideData,
  type Disposer,
  type Plugin,
  type PluginContext,
} from "@pixeleafjs/core";
import type { PageSlide, PageView } from "@pixeleafjs/page-view";

/** Decides what happens at the final slide when looping is disabled. */
export type AutoplayEndAction = "stop" | "rewind" | "close";

/** Configure timing independently of the UI. */
export interface AutoplayOptions {
  /** Positive duration in milliseconds. Per-slide overrides take precedence. Defaults to 5000. */
  interval?: number;
  /** Return a positive duration per slide or fall back to interval. */
  getInterval?: (itemData: unknown, index: number) => number | undefined;
  /** Provide the item passed to getInterval. Defaults to slide data or an ID object. */
  getItemData?: (slide: PageSlide) => unknown;
  /**
   * Start playback when the gallery mounts. Reduced motion can suspend playback. Defaults to
   * false.
   */
  autoStart?: boolean;
  /** Rewind at the last slide before considering endAction. Defaults to true. */
  loop?: boolean;
  /** Action when looping is off. Close requires a dialog callback. Defaults to stop. */
  endAction?: AutoplayEndAction;
  /** Pause playback on slide interaction. Defaults to true. */
  pauseOnInteraction?: boolean;
  /** Suspend timing while the selected video plays. Defaults to true. */
  pauseOnVideo?: boolean;
  /** Respect the system motion preference. Defaults to true. */
  respectReducedMotion?: boolean;
  /** Close the dialog when the end action requests it. */
  close?: () => void;
  /** Positive time between progress updates in milliseconds. Defaults to 100. */
  updateInterval?: number;
}

/** Read playback, suspension reasons and timing without running a second timer. */
export interface AutoplayState {
  /** Playback is requested and not paused. Suspension is tracked independently. */
  playing: boolean;
  /** Whether playback is paused. */
  paused: boolean;
  /** Whether playback is temporarily suspended. */
  suspended: boolean;
  /** Elapsed fraction from zero to one. */
  progress: number;
  /** Milliseconds left on the current slide. */
  remaining: number;
  /** Current slide interval in milliseconds. */
  duration: number;
  /** Active reasons for suspension. */
  reasons: readonly string[];
  /** True when the gallery has more than one slide. */
  available: boolean;
}

/** Settings accepted by configure during playback. Omitted values keep their current setting. */
export type AutoplayRuntimeOptions = Pick<
  AutoplayOptions,
  "interval" | "loop" | "endAction" | "pauseOnInteraction"
>;

/**
 * Timing notifications carry the current snapshot. The error notification carries the
 * failure.
 */
export interface AutoplayEvents {
  /** Snapshot after a successful start request. */
  start: AutoplayState;
  /** Snapshot after pausing, with the remaining interval retained. */
  pause: AutoplayState;
  /** Snapshot after restoring playback intent. */
  resume: AutoplayState;
  /** Snapshot after stopping and clearing the interval. */
  stop: AutoplayState;
  /** Playback or timer state changes. */
  statechange: AutoplayState;
  /** Reports a failure. The payload retains the original error. */
  error: {
    /** Original failure reported by the operation. */
    error: unknown;
  };
}

const DEFAULT_INTERVAL = 5_000;

function validInterval(value: unknown): value is number {
  return typeof value === "number" && Number.isFinite(value) && value > 0;
}

function initialState(): AutoplayState {
  return {
    playing: false,
    paused: false,
    suspended: false,
    progress: 0,
    remaining: 0,
    duration: 0,
    reasons: [],
    available: false,
  };
}

/** Schedules playback for one gallery. Suspension preserves play intent until the blocking reasons clear. */
export class Autoplay extends TypedEventEmitter<AutoplayEvents> implements Plugin<PageView> {
  /** Construct a slideshow controller for PageView. */
  static create(options: AutoplayOptions = {}): Autoplay {
    return new Autoplay(options);
  }

  /** Plugin identifier. */
  readonly name = "autoplay";
  /** Plugin API version. */
  readonly apiVersion = "1.0";
  /** Features advertised to the host. */
  readonly capabilities = ["autoplay", "progress", "countdown"] as const;
  /** Observe snapshots without publishing changes or clearing other subscriptions. */
  get state(): Pick<Store<Readonly<AutoplayState>>, "value" | "subscribe"> {
    return this.#state;
  }
  readonly #state = new Store<AutoplayState>(initialState());
  readonly #options: Required<
    Pick<
      AutoplayOptions,
      | "interval"
      | "autoStart"
      | "loop"
      | "endAction"
      | "pauseOnInteraction"
      | "pauseOnVideo"
      | "respectReducedMotion"
      | "updateInterval"
    >
  > &
    AutoplayOptions;
  readonly #reasons = new Set<string>();
  readonly #scope = new ResourceScope();
  #activeSlide: PageSlide | undefined;
  #playingVideo: EventTarget | undefined;
  #gallery: PageView | undefined;
  #timer: ReturnType<typeof setTimeout> | undefined;
  #deadline = 0;
  #remaining = 0;
  #duration = 0;
  #wanted = false;
  #paused = false;
  #destroyed = false;
  #zoomCleanup: Disposer | undefined;

  /**
   * Validate playback policy without installing it. A nonpositive or nonfinite interval raises
   * RangeError.
   * @throws RangeError for an invalid interval or update interval.
   */
  constructor(options: AutoplayOptions = {}) {
    super();
    const interval = options.interval ?? DEFAULT_INTERVAL;
    if (!validInterval(interval))
      throw new RangeError("Autoplay interval must be a positive finite number");
    const updateInterval = options.updateInterval ?? 100;
    if (!validInterval(updateInterval))
      throw new RangeError("Autoplay updateInterval must be a positive finite number");
    this.#options = {
      ...options,
      interval,
      autoStart: options.autoStart ?? false,
      loop: options.loop ?? true,
      endAction: options.endAction ?? "stop",
      pauseOnInteraction: options.pauseOnInteraction ?? true,
      pauseOnVideo: options.pauseOnVideo ?? true,
      respectReducedMotion: options.respectReducedMotion ?? true,
      updateInterval,
    };
  }

  /** Install in one host. The host calls any returned cleanup on teardown. */
  setup(context: PluginContext<PageView>): () => void {
    if (this.#gallery) throw new Error("Autoplay is already attached to a gallery");
    if (this.#destroyed) throw new Error("A destroyed Autoplay instance cannot be reused");
    this.#gallery = context.host;
    this.#scope.listen(
      context.signal,
      "abort",
      () => {
        try {
          this.destroy();
        } catch (error) {
          console.error("Autoplay abort cleanup failed", error);
        }
      },
      { once: true },
    );
    this.#bindGallery(context.host);
    if (typeof document !== "undefined") this.#bindEnvironment(context.host);
    if (context.host.currSlide) this.#onChange(context.host.currSlide);
    this.#syncAvailability();
    if (this.#options.autoStart) {
      this.#wanted = true;
      this.#publish();
      if (context.host.currSlide) this.#restart();
    }
    return () => this.destroy();
  }

  #bindGallery(gallery: PageView): void {
    this.#scope.add(gallery.on("change", ({ slide }) => this.#onChange(slide)));
    this.#scope.add(gallery.on("collectionchange", () => this.#onCollectionChange()));
    this.#scope.add(
      gallery.on("motionchange", ({ active }) => {
        if (active) {
          if (this.#options.pauseOnInteraction) this.suspend("motion");
        } else if (this.#reasons.delete("motion")) {
          // Programmatic motion ends before change. A gesture or snap can end after it.
          if (gallery.currSlide === this.#activeSlide) this.#restart();
          else this.#publish();
        }
      }),
    );
    this.#scope.add(gallery.on("destroy", () => this.destroy()));
  }
  #bindEnvironment(gallery: PageView): void {
    const onVisibility = (): void => {
      if (document.hidden) this.suspend("visibility");
      else this.unsuspend("visibility");
    };
    this.#scope.listen(document, "visibilitychange", onVisibility);
    if (this.#options.pauseOnVideo) {
      this.#bindVideo(gallery.element);
    }
    if (document.hidden) this.#reasons.add("visibility");
    if (this.#options.respectReducedMotion && typeof matchMedia === "function") {
      const media = matchMedia("(prefers-reduced-motion: reduce)");
      const onReducedMotion = (): void => {
        if (media.matches) this.suspend("reduced-motion");
        else this.unsuspend("reduced-motion");
      };
      this.#scope.listen(media, "change", onReducedMotion);
      if (media.matches) this.#reasons.add("reduced-motion");
    }
  }
  #bindVideo(root: HTMLElement): void {
    this.#scope.listen(
      root,
      "play",
      ({ target }) => {
        if (
          target !== root &&
          !(target instanceof HTMLVideoElement && this.#activeSlide?.element.contains(target))
        )
          return;
        this.#playingVideo = target;
        this.suspend("video");
      },
      { capture: true },
    );
    const release = ({ target }: Event): void => {
      if (target !== this.#playingVideo) return;
      this.#playingVideo = undefined;
      this.unsuspend("video");
    };
    this.#scope.listen(root, "pause", release, { capture: true });
    this.#scope.listen(root, "ended", release, { capture: true });
  }
  /**
   * True when playback is requested and not explicitly paused. Suspension can still block
   * timing.
   */
  get isPlaying(): boolean {
    return this.#wanted && !this.#paused;
  }
  /** Resolved policy including runtime updates made through configure. */
  get options(): Readonly<AutoplayOptions> {
    return this.#options;
  }

  /** Observe changes. Call the returned disposer to stop receiving updates. */
  subscribe(
    subscriber: (state: AutoplayState, previous: AutoplayState) => void,
    options: {
      /** Deliver the current value during registration. Defaults to false. */
      immediate?: boolean;
    } = {},
  ): Disposer {
    return this.state.subscribe(subscriber, options);
  }

  /** Apply runtime options to the active player. An invalid interval raises RangeError. */
  configure(options: AutoplayRuntimeOptions): void {
    if (this.#destroyed) return;
    if (options.interval !== undefined && !validInterval(options.interval)) {
      throw new RangeError("Autoplay interval must be a positive finite number");
    }
    Object.assign(this.#options, options);
    if (options.pauseOnInteraction === false) {
      this.#reasons.delete("motion");
      this.#reasons.delete("zoom");
      this.#releaseZoom();
    } else if (options.pauseOnInteraction === true && this.#gallery?.currSlide) {
      this.#bindZoom(this.#gallery.currSlide);
      if (this.#gallery.isMoving) this.#reasons.add("motion");
    }
    this.#restart();
  }

  /** Request playback and start a fresh interval when scheduling is possible. */
  play(): void {
    if (this.#destroyed) return;
    const alreadyPlaying = this.isPlaying;
    this.#wanted = true;
    this.#paused = false;
    this.#syncAvailability();
    if (!this.state.value.available) {
      this.#publish();
      return;
    }
    try {
      this.#startFresh();
    } catch (error) {
      this.stop();
      throw error;
    }
    if (!alreadyPlaying) this.#emitPlaybackEvent("start");
  }

  /** Start the slideshow. */
  start(): void {
    this.play();
  }

  /** Pause playback and retain elapsed time. */
  pause(): void {
    if (!this.#wanted || this.#paused) return;
    this.#captureRemaining();
    this.#paused = true;
    this.#clearTimer();
    this.#publish();
    this.#emitPlaybackEvent("pause");
  }

  /** Continue a paused slideshow. */
  resume(): void {
    if (!this.#wanted) {
      this.play();
      return;
    }
    if (!this.#paused) return;
    this.#paused = false;
    if (!this.#reasons.size && this.state.value.available && this.#duration) {
      this.#schedule(this.#remaining || this.#duration);
    } else {
      this.#restart();
    }
    this.#emitPlaybackEvent("resume");
  }

  /** Stop playback and clear timing state. */
  stop(): void {
    if (!this.#wanted && !this.#paused && !this.#timer) return;
    this.#wanted = false;
    this.#paused = false;
    this.#clearTimer();
    this.#remaining = 0;
    this.#duration = 0;
    this.#publish();
    this.#emitPlaybackEvent("stop");
  }

  /** Switch between playback and pause. */
  toggle(): void {
    if (this.isPlaying) this.pause();
    else this.resume();
  }

  /** Suspend the timer for a named reason. */
  suspend(reason = "external"): void {
    if (this.#destroyed || this.#reasons.has(reason)) return;
    this.#reasons.add(reason);
    this.#captureRemaining();
    this.#clearTimer();
    this.#publish();
  }

  /** Remove the corresponding suspension reason. */
  unsuspend(reason = "external"): void {
    if (!this.#reasons.delete(reason)) return;
    this.#restart();
  }

  /** Report whether the gallery is active. */
  setActive(active: boolean): void {
    if (active) this.unsuspend("offscreen");
    else this.suspend("offscreen");
  }

  #onChange(slide: PageSlide): void {
    if (this.#destroyed) return;
    if (slide !== this.#activeSlide) {
      this.#clearTimer();
      this.#activeSlide = slide;
      this.#playingVideo = undefined;
      this.#reasons.delete("video");
      if (this.#options.pauseOnVideo) {
        const video =
          slide.element instanceof HTMLVideoElement
            ? slide.element
            : slide.element.querySelector("video");
        if (video && !video.paused && !video.ended) {
          this.#playingVideo = video;
          this.#reasons.add("video");
        }
      }
      this.#bindZoom(slide);
    }
    this.#syncAvailability();
    this.#restart();
  }

  #onCollectionChange(): void {
    this.#clearTimer();
    if (!this.#gallery?.slideCount) {
      this.#releaseZoom();
      this.#activeSlide = undefined;
      this.#playingVideo = undefined;
      this.#reasons.delete("zoom");
      this.#reasons.delete("video");
      this.#reasons.delete("motion");
    }
    this.#publish();
  }

  /** Automatic scheduling reports failures. Direct play() retains its throwing contract. */
  #restart(): void {
    try {
      this.#startFresh();
    } catch (error) {
      this.#fail(error);
    }
  }

  #releaseZoom(): void {
    const cleanup = this.#zoomCleanup;
    this.#zoomCleanup = undefined;
    cleanup?.();
  }

  #bindZoom(slide: PageSlide): void {
    this.#reasons.delete("zoom");
    this.#releaseZoom();
    const { content } = slide;
    if (!this.#options.pauseOnInteraction || !hasZoomState(content)) return;
    const off = content.state.subscribe(
      (value) => {
        const blocked = value.interacting || value.zoom > value.levels.fit * 1.01;
        if (blocked) this.suspend("zoom");
        else this.unsuspend("zoom");
      },
      { immediate: true },
    );
    if (this.#destroyed || this.#activeSlide !== slide) off();
    else this.#zoomCleanup = off;
  }

  #syncAvailability(): void {
    const available = Boolean(this.#gallery && this.#gallery.slideCount > 1);
    if (this.state.value.available !== available)
      this.#commitState({ ...this.state.value, available });
  }

  #startFresh(): void {
    if (
      !this.#gallery?.currSlide ||
      this.#gallery.slideCount < 2 ||
      this.#reasons.size ||
      this.#paused ||
      !this.#wanted
    ) {
      this.#clearTimer();
      this.#publish();
      return;
    }
    const duration = this.#resolveDuration();
    if (this.#destroyed || !this.#canAdvance()) return;
    this.#duration = duration;
    this.#remaining = duration;
    this.#schedule(duration);
  }

  #resolveDuration(): number {
    const gallery = this.#gallery;
    const slide = gallery?.currSlide;
    if (!gallery || !slide) return this.#options.interval;
    let resolved: unknown;
    if (this.#options.getInterval) {
      const data = this.#options.getItemData?.(slide) ??
        slideData(slide.content) ?? { id: slide.id };
      resolved = this.#options.getInterval(data, gallery.currIndex);
    }
    return validInterval(resolved) ? resolved : this.#options.interval;
  }

  #schedule(delay: number): void {
    this.#clearTimer();
    this.#remaining = Math.max(0, delay);
    this.#deadline = performance.now() + this.#remaining;
    this.#publish();
    this.#arm();
  }

  #canAdvance(): boolean {
    return this.isPlaying && !this.#reasons.size && this.state.value.available;
  }

  #arm(): void {
    if (this.#timer !== undefined || !this.#canAdvance()) return;
    const remaining = Math.max(0, this.#deadline - performance.now());
    const wait = Math.min(remaining, this.#options.updateInterval);
    this.#timer = setTimeout(() => this.#tick(), wait);
  }

  #tick(): void {
    this.#timer = undefined;
    if (!this.#wanted || this.#paused || this.#reasons.size) {
      this.#publish();
      return;
    }
    this.#remaining = Math.max(0, this.#deadline - performance.now());
    this.#publish();
    // eslint-disable-next-line @typescript-eslint/no-unnecessary-condition -- A state subscriber can schedule a replacement timer during publish.
    if (!this.#canAdvance() || this.#timer !== undefined) return;
    if (this.#remaining > 0) {
      this.#arm();
      return;
    }
    try {
      this.#advance();
    } catch (error) {
      this.#fail(error);
    }
  }

  #advance(): void {
    const gallery = this.#gallery;
    if (!gallery?.currSlide || gallery.currSlide.index !== gallery.currIndex) return;
    if (gallery.isMoving) {
      this.suspend("motion");
      return;
    }
    const action = this.#nextAction(gallery);
    if (action === "stop" || action === "close") {
      this.stop();
      if (action === "close") this.#options.close?.();
      return;
    }
    const accepted = action === "rewind" ? gallery.goTo(0) : gallery.next();
    if (!accepted && this.#wanted) this.#restart();
  }

  #nextAction(gallery: PageView): "next" | AutoplayEndAction {
    if (gallery.currIndex < gallery.slideCount - 1) return "next";
    return this.#options.loop ? "rewind" : this.#options.endAction;
  }
  #captureRemaining(): void {
    if (this.#timer) this.#remaining = Math.max(0, this.#deadline - performance.now());
  }

  #clearTimer(): void {
    if (this.#timer !== undefined) clearTimeout(this.#timer);
    this.#timer = undefined;
  }

  // A state subscriber can change playback intent before the corresponding event.
  #emitPlaybackEvent(event: "start" | "resume" | "pause" | "stop"): void {
    if ((event === "start" || event === "resume") && !this.isPlaying) return;
    if (event === "pause" && !this.#paused) return;
    if (event === "stop" && (this.#destroyed || this.#wanted)) return;
    this.emit(event, this.state.value);
  }

  #commitState(state: AutoplayState): void {
    try {
      this.#state.set(state);
    } catch (error) {
      console.error("Autoplay state subscriber failed", error);
    }
  }

  #publish(): void {
    if (this.#destroyed) return;
    const duration = this.#duration;
    const remaining = this.#timer
      ? Math.max(0, this.#deadline - performance.now())
      : this.#remaining;
    const state: AutoplayState = {
      playing: this.#wanted && !this.#paused,
      paused: this.#paused,
      suspended: this.#reasons.size > 0,
      progress: duration > 0 ? Math.max(0, Math.min(1, 1 - remaining / duration)) : 0,
      remaining,
      duration,
      reasons: [...this.#reasons],
      available: Boolean(this.#gallery && this.#gallery.slideCount > 1),
    };
    this.#commitState(state);
    // eslint-disable-next-line @typescript-eslint/no-unnecessary-condition -- Store subscribers can destroy the plugin synchronously.
    if (this.#destroyed || this.state.value !== state) return;
    try {
      this.emit("statechange", state);
    } catch (error) {
      console.error("Autoplay statechange listener failed", error);
    }
  }

  #fail(error: unknown): void {
    this.stop();
    this.emit("error", { error });
  }

  /**
   * Stop the timer, release subscriptions and reset the snapshot even if a zoom disposer
   * throws.
   */
  destroy(): void {
    if (this.#destroyed) return;
    this.#destroyed = true;
    this.#clearTimer();
    try {
      this.#releaseZoom();
    } finally {
      this.#scope.dispose();
      this.#activeSlide = undefined;
      this.#playingVideo = undefined;
      this.#gallery = undefined;
      this.#reasons.clear();
      this.#wanted = false;
      this.#paused = false;
      this.#remaining = 0;
      this.#duration = 0;
      this.#commitState(initialState());
      this.#state.clear();
      this.removeAllListeners();
    }
  }
}
