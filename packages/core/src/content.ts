import { AnimationCoordinator } from "./animation.js";
import { ResourceScope, throwIfAborted } from "./resources.js";
import type { Content, MountContext, Size } from "./types.js";

/** Describe a responsive photograph. */
export interface ImageData {
  /** URL of the original media file. */
  src: string;
  /** Responsive source candidates with descriptors. */
  srcset?: string;
  /** Expected image width for source selection. */
  sizes?: string;
  /** Low-resolution preview while loading. */
  placeholderSrc?: string;
  /** Intrinsic width in pixels. Supply with height. */
  width?: number;
  /** Intrinsic height in pixels. Supply with width. */
  height?: number;
  /** Text alternative describing the media. */
  alt?: string;
  /** Set the browser credentials mode before loading. */
  crossOrigin?: "anonymous" | "use-credentials";
}

/** Control browser decoding and the reveal effect. */
export interface ImageContentOptions {
  /** Reveal after image loading. Defaults to none. */
  imageRevealMode?: "none" | "fade";
  /** Fade duration in milliseconds. Defaults to 250. */
  imageRevealDuration?: number;
  /** Browser decoding hint. Defaults to async. */
  decoding?: "async" | "sync" | "auto";
}

/** Loads one image and decodes it before reveal. Destroy or abort to release pending work. */
export class ImageContent implements Content {
  /** Media kind used by hosts to distinguish rendering strategies. */
  readonly type = "image";
  /** Input policy used when the host configures gesture handling. */
  readonly gesturePolicy = "all" as const;
  readonly #scope = new ResourceScope();
  #element: HTMLImageElement | undefined;
  #placeholderElement: HTMLImageElement | undefined;
  #mountContainer: HTMLElement | undefined;
  #previousLoading: string | undefined;
  #intrinsicSize: Size | undefined;

  /** Retain the source and optional dimensions. Network loading begins on mount. */
  constructor(
    /** Data associated with this content. */
    readonly data: ImageData,
    /** Construction settings retained by ImageContent. Treat them as immutable. */
    readonly options: ImageContentOptions = {},
  ) {
    if (data.width && data.height) this.#intrinsicSize = { width: data.width, height: data.height };
  }

  /** Unscaled dimensions when known. */
  get intrinsicSize(): Size | undefined {
    return this.#intrinsicSize;
  }
  /** Image being loaded or displayed, cleared on destroy. */
  get element(): HTMLImageElement | undefined {
    return this.#element;
  }

  /**
   * Load and decode the image. Reject on failure or cancellation and return the ready image on
   * success.
   */
  async mount(context: MountContext): Promise<HTMLElement> {
    throwIfAborted(context.signal);
    const { signal } = this.#scope;
    throwIfAborted(signal);
    this.#scope.listen(context.signal, "abort", () => this.#scope.dispose(), { once: true });
    if (this.data.placeholderSrc) {
      this.#mountContainer = context.container;
      this.#previousLoading = context.container.dataset.pixeleafImageLoading;
      this.#scope.add(() => this.#removePlaceholder());
      const placeholder = document.createElement("img");
      placeholder.className = "pl-content pl-content--image pl-content--image-preview";
      placeholder.alt = "";
      placeholder.decoding = "async";
      placeholder.draggable = false;
      if (this.data.width) placeholder.width = this.data.width;
      if (this.data.height) placeholder.height = this.data.height;
      placeholder.src = this.data.placeholderSrc;
      this.#placeholderElement = placeholder;
      context.container.dataset.pixeleafImageLoading = "true";
      context.container.append(placeholder);
    }
    const image = document.createElement("img");
    image.className = "pl-content pl-content--image";
    image.alt = this.data.alt ?? "";
    image.decoding = this.options.decoding ?? "async";
    image.draggable = false;
    if (this.data.width) image.width = this.data.width;
    if (this.data.height) image.height = this.data.height;
    if (this.data.srcset) image.srcset = this.data.srcset;
    if (this.data.sizes) image.sizes = this.data.sizes;
    if (this.data.crossOrigin) image.crossOrigin = this.data.crossOrigin;
    image.src = this.data.src;
    this.#element = image;

    this.#scope.add(() => {
      image.removeAttribute("srcset");
      image.removeAttribute("src");
    });

    if (!image.complete) {
      await this.#waitForLoad(image, signal);
    }
    throwIfAborted(signal);
    if (image.naturalWidth && image.naturalHeight) {
      this.#intrinsicSize = { width: image.naturalWidth, height: image.naturalHeight };
    }
    await this.#decode(image, signal);
    throwIfAborted(signal);
    this.#removePlaceholder();
    if (
      this.options.imageRevealMode === "fade" &&
      typeof image.animate === "function" &&
      (typeof matchMedia !== "function" || !matchMedia("(prefers-reduced-motion: reduce)").matches)
    ) {
      const reveal = new AnimationCoordinator();
      this.#scope.add(() => reveal.destroy());
      reveal
        .animate(image, [{ opacity: 0 }, { opacity: 1 }], {
          duration: this.options.imageRevealDuration ?? 250,
          easing: "ease-out",
        })
        .catch((error: unknown) => {
          console.error("Image reveal failed", error);
        });
    }
    return image;
  }

  #waitForLoad(image: HTMLImageElement, signal: AbortSignal): Promise<void> {
    return new Promise<void>((resolve, reject) => {
      let settled = false;
      const finish = (callback: () => void): void => {
        if (settled) return;
        settled = true;
        image.removeEventListener("load", load);
        image.removeEventListener("error", error);
        signal.removeEventListener("abort", aborted);
        callback();
      };
      const load = (): void => finish(resolve);
      const error = (): void =>
        finish(() => reject(new Error(`Unable to load image: ${this.data.src}`)));
      const aborted = (): void =>
        finish(() => reject(signal.reason ?? new DOMException("Aborted", "AbortError")));
      image.addEventListener("load", load, { once: true });
      image.addEventListener("error", error, { once: true });
      signal.addEventListener("abort", aborted, { once: true });
    });
  }
  async #decode(image: HTMLImageElement, signal: AbortSignal): Promise<void> {
    if (typeof image.decode !== "function") return;
    await new Promise<void>((resolve, reject) => {
      let settled = false;
      const finish = (callback: () => void): void => {
        if (settled) return;
        settled = true;
        signal.removeEventListener("abort", abort);
        callback();
      };
      const abort = (): void =>
        finish(() => reject(signal.reason ?? new DOMException("Aborted", "AbortError")));
      signal.addEventListener("abort", abort, { once: true });
      try {
        image.decode().then(
          () => finish(resolve),
          (error: unknown) => finish(() => reject(error)),
        );
      } catch (error) {
        finish(() => reject(error));
      }
    });
    throwIfAborted(signal);
  }

  #removePlaceholder(): void {
    this.#placeholderElement?.removeAttribute("src");
    this.#placeholderElement?.remove();
    this.#placeholderElement = undefined;
    if (this.#mountContainer) {
      const { dataset } = this.#mountContainer;
      if (this.#previousLoading === undefined) delete dataset.pixeleafImageLoading;
      else dataset.pixeleafImageLoading = this.#previousLoading;
      this.#mountContainer = undefined;
      this.#previousLoading = undefined;
    }
  }

  /** Detach from the host for possible reuse. */
  unmount(): void {
    this.#removePlaceholder();
    this.#element?.remove();
  }
  /** Abort pending work and remove owned sources and placeholders. */
  destroy(): void {
    this.#scope.dispose();
    this.unmount();
    this.#element = undefined;
  }
}

/** Decide how markup is handled. Never trust arbitrary input. */
export interface HtmlContentOptions {
  /** Choose which gestures reach the gallery. Defaults to none. */
  gesturePolicy?: "all" | "cooperative" | "none";
  /** Allow trusted strings as HTML. Leave off for plain text. Defaults to false. */
  trustedHtml?: boolean;
  /** Transform trusted markup before insertion. */
  sanitize?: (html: string) => string;
}

/** Mounts text or an application-owned node. Use trusted HTML only with content you control. */
export class HtmlContent implements Content {
  /** Media kind used by hosts to distinguish rendering strategies. */
  readonly type = "html";
  /** Input policy used when the host configures gesture handling. */
  readonly gesturePolicy: "all" | "cooperative" | "none";
  #element: HTMLElement | undefined;

  /**
   * Retain text, a node or a node factory. Strings remain plain text unless trustedHtml is
   * enabled.
   */
  constructor(
    /** Source text, existing node or factory evaluated at mount time. */
    readonly value: string | Node | (() => Node),
    /** Construction settings retained by HtmlContent. Treat them as immutable. */
    readonly options: HtmlContentOptions = {},
  ) {
    this.gesturePolicy = options.gesturePolicy ?? "none";
  }

  /** Create a wrapper and append the supplied node or render the string synchronously. */
  mount(): HTMLElement {
    const root = document.createElement("div");
    root.className = "pl-content pl-content--html";
    const value = typeof this.value === "function" ? this.value() : this.value;
    if (typeof value === "string") {
      if (this.options.trustedHtml) root.innerHTML = this.options.sanitize?.(value) ?? value;
      else root.textContent = value;
    } else {
      root.append(value);
    }
    this.#element = root;
    return root;
  }

  /** Detach from the host for possible reuse. */
  unmount(): void {
    this.#element?.remove();
  }
  /** Detach the generated wrapper and release the reference to it. */
  destroy(): void {
    this.unmount();
    this.#element = undefined;
  }
}

/** Native video URL with optional poster and dimensions in pixels. */
export interface VideoData {
  /** Video file URL. */
  src: string;
  /** Image displayed before playback. */
  poster?: string;
  /** Intrinsic width in pixels. Supply with height. */
  width?: number;
  /** Intrinsic height in pixels. Supply with width. */
  height?: number;
  /** Text alternative describing the media. */
  alt?: string;
}

/** Configure the native video player. */
export interface VideoContentOptions {
  /** Request video playback on mount. Browser policy applies. Defaults to false. */
  autoplay?: boolean;
  /** Display native media controls. Defaults to true. */
  controls?: boolean;
  /** Replay the video when it ends. Defaults to false. */
  loop?: boolean;
  /** Mute audio. Defaults to false. */
  muted?: boolean;
  /** Media loading hint. Defaults to metadata. */
  preload?: "none" | "metadata" | "auto";
}

/** Mounts a native video and pauses it on unmount. Browser playback policies still apply. */
export class VideoContent implements Content {
  /** Media kind used by hosts to distinguish rendering strategies. */
  readonly type = "video";
  /** Input policy used when the host configures gesture handling. */
  readonly gesturePolicy = "none" as const;
  /** Unscaled dimensions when known. */
  readonly intrinsicSize?: Size;
  #element: HTMLVideoElement | undefined;

  /** Capture the media source and playback policy without starting playback. */
  constructor(
    /** Data associated with this content. */
    readonly data: VideoData,
    /** Construction settings retained by VideoContent. Treat them as immutable. */
    readonly options: VideoContentOptions = {},
  ) {
    if (data.width && data.height) this.intrinsicSize = { width: data.width, height: data.height };
  }

  /** Create a native video element with the configured playback policy. */
  mount(): HTMLElement {
    const video = document.createElement("video");
    video.className = "pl-content pl-content--video";
    video.src = this.data.src;
    video.controls = this.options.controls ?? true;
    video.autoplay = this.options.autoplay ?? false;
    video.loop = this.options.loop ?? false;
    video.muted = this.options.muted ?? false;
    video.preload = this.options.preload ?? "metadata";
    video.playsInline = true;
    if (this.data.poster) video.poster = this.data.poster;
    if (this.data.width) video.width = this.data.width;
    if (this.data.height) video.height = this.data.height;
    if (this.data.alt) video.setAttribute("aria-label", this.data.alt);
    this.#element = video;
    return video;
  }

  /** Detach from the host for possible reuse. */
  unmount(): void {
    this.#element?.pause();
    this.#element?.remove();
  }
  /** Stop playback and release the native media source. */
  destroy(): void {
    this.unmount();
    if (this.#element) {
      this.#element.removeAttribute("src");
      this.#element.load();
    }
    this.#element = undefined;
  }
}
