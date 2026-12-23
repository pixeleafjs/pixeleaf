import type { Disposer } from "@pixeleafjs/core";
import type { Autoplay, AutoplayState } from "./autoplay.js";

/** Render a standalone player with independent indicators. */
export interface AutoplayUIOptions {
  /** Slideshow controller to observe. */
  autoplay: Autoplay;
  /** Host for playback controls. */
  container: HTMLElement;
  /** Display elapsed time as a progress bar during playback. Defaults to false. */
  progressBar?: boolean;
  /** Show a circular time indicator. Defaults to false. */
  circularCountdown?: boolean;
  /** Display remaining whole seconds during playback. Defaults to false. */
  numericCountdown?: boolean;
  /** Start button name. Defaults to Play slideshow. */
  playLabel?: string;
  /** Pause button name. Defaults to Pause slideshow. */
  pauseLabel?: string;
  /** CSS order of the playback controls. */
  order?: number;
  /** Update button contents from playback state. */
  renderButton?: (button: HTMLButtonElement, state: AutoplayState) => void;
}

/**
 * Mounts optional slideshow controls in a supplied container. Destroy this UI separately
 * from the player.
 */
export class AutoplayUI {
  /** Root element used by AutoplayUI for layout and input. */
  readonly element: HTMLElement;
  /** Playback toggle element. */
  readonly button: HTMLButtonElement;
  readonly #progress: HTMLProgressElement | undefined;
  readonly #circle: SVGCircleElement | undefined;
  readonly #countdown: HTMLOutputElement | undefined;
  readonly #unsubscribe: Disposer;
  #destroyed = false;
  readonly #toggle = (): void => this.options.autoplay.toggle();

  /** Attach controls to the supplied container and subscribe to the borrowed player. */
  constructor(
    /** Construction settings retained by AutoplayUI. Treat them as immutable. */
    readonly options: AutoplayUIOptions,
  ) {
    this.element = document.createElement("div");
    this.element.className = "pl-autoplay";
    if (options.order !== undefined) this.element.style.order = String(options.order);
    this.button = document.createElement("button");
    this.button.type = "button";
    this.button.className = "pl-autoplay__button";
    this.button.addEventListener("click", this.#toggle);
    this.element.append(this.button);
    if (options.progressBar) {
      this.#progress = document.createElement("progress");
      this.#progress.className = "pl-autoplay__progress";
      this.#progress.max = 1;
      this.#progress.setAttribute("aria-label", "Time until next slide");
      this.element.append(this.#progress);
    }
    if (options.circularCountdown) {
      const svg = document.createElementNS("http://www.w3.org/2000/svg", "svg");
      svg.classList.add("pl-autoplay__circle");
      svg.setAttribute("viewBox", "0 0 32 32");
      svg.setAttribute("aria-hidden", "true");
      const background = document.createElementNS(svg.namespaceURI, "circle");
      background.setAttribute("cx", "16");
      background.setAttribute("cy", "16");
      background.setAttribute("r", "14");
      const circle = background.cloneNode() as SVGCircleElement;
      circle.classList.add("pl-autoplay__circle-value");
      svg.append(background, circle);
      this.#circle = circle;
      this.element.append(svg);
    }
    if (options.numericCountdown) {
      this.#countdown = document.createElement("output");
      this.#countdown.className = "pl-autoplay__countdown";
      this.#countdown.setAttribute("aria-live", "off");
      this.element.append(this.#countdown);
    }
    options.container.append(this.element);
    try {
      this.#unsubscribe = options.autoplay.subscribe((state) => this.#render(state), {
        immediate: true,
      });
    } catch (error) {
      this.button.removeEventListener("click", this.#toggle);
      this.element.remove();
      throw error;
    }
  }

  #render(state: AutoplayState): void {
    // A prior subscriber can pause, replace the state or detach this UI mid-delivery.
    if (this.#destroyed || state !== this.options.autoplay.state.value) return;
    const running = state.playing && !state.suspended;
    this.button.disabled = !state.available;
    this.button.setAttribute("aria-pressed", String(state.playing));
    this.button.setAttribute(
      "aria-label",
      state.playing
        ? (this.options.pauseLabel ?? "Pause slideshow")
        : (this.options.playLabel ?? "Play slideshow"),
    );
    this.button.textContent = state.playing ? "❚❚ Pause" : "▶ Play";
    this.element.dataset.playing = String(running);
    this.element.hidden = !state.available;
    if (this.#progress) this.#progress.value = state.progress;
    if (this.#circle) this.#circle.style.strokeDashoffset = String(88 * (1 - state.progress));
    if (this.#countdown)
      this.#countdown.value = state.duration
        ? `${Math.max(0, Math.ceil(state.remaining / 1000))} s`
        : "—";
    this.options.renderButton?.(this.button, state);
  }

  /** Remove owned controls and detach from the player without destroying it. */
  destroy(): void {
    if (this.#destroyed) return;
    this.#destroyed = true;
    this.button.removeEventListener("click", this.#toggle);
    this.#unsubscribe();
    this.element.remove();
  }
}
