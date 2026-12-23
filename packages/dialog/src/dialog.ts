import {
  ResourceScope,
  isInteractiveTarget,
  TypedEventEmitter,
  detectCapabilities,
  type View,
} from "@pixeleafjs/core";

import { transition, type TransitionImage } from "./transition.js";

function reportFullscreenFailure(error: unknown): void {
  console.error("GalleryDialog fullscreen cleanup failed", error);
}

const FOCUSABLE_SELECTOR = "button,[href],input,select,textarea,[tabindex]:not([tabindex='-1'])";
const NAVIGATION_KEYS = new Set([
  "ArrowLeft",
  "ArrowRight",
  "ArrowUp",
  "ArrowDown",
  "PageUp",
  "PageDown",
  "Home",
  "End",
]);

const scrollLocks = new WeakMap<Document, { owners: number; inherited: boolean }>();

function lockScroll(doc: Document): () => void {
  const classes = doc.body.classList;
  const lock = scrollLocks.get(doc) ?? {
    owners: 0,
    inherited: classes.contains("pl-scroll-locked"),
  };
  lock.owners++;
  scrollLocks.set(doc, lock);
  classes.add("pl-scroll-locked");
  return () => {
    if (--lock.owners > 0) return;
    if (!lock.inherited) classes.remove("pl-scroll-locked");
    scrollLocks.delete(doc);
  };
}

/** Reports the opening and closing sequence and actual fullscreen changes. */
export interface DialogEvents {
  /** The dialog is about to open. */
  beforeopen: {
    /** Dialog that owns this lifecycle event. */
    dialog: GalleryDialog;
  };
  /** The opening transition completes. */
  open: {
    /** Dialog that owns this lifecycle event. */
    dialog: GalleryDialog;
  };
  /** The closing sequence starts. */
  beforeclose: {
    /** Dialog that owns this lifecycle event. */
    dialog: GalleryDialog;
    /** Reason supplied by the code requesting dismissal. */
    reason: string;
  };
  /** The dialog closes. */
  close: {
    /** Dialog that owns this lifecycle event. */
    dialog: GalleryDialog;
    /** Reason supplied by the code requesting dismissal. */
    reason: string;
  };
  /** Browser fullscreen state changes. */
  fullscreenchange: {
    /** Whether the gallery owns native fullscreen. */
    active: boolean;
  };
  /** The owning instance is being destroyed. */
  destroy: {
    /** Dialog that owns this lifecycle event. */
    dialog: GalleryDialog;
  };
}

/** Configure modal presentation and focus restoration. */
export interface DialogOptions {
  /** The dialog owns the view and destroys it at final teardown. */
  view: View;
  /** Borrowed closed dialog. Existing children and attributes survive teardown. */
  dialogElement?: HTMLDialogElement;
  /** Close when activating the backdrop. Defaults to true. */
  closeOnBackdrop?: boolean;
  /** Allow Escape to close the dialog. Defaults to true. */
  closeOnEscape?: boolean;
  /** Prevent background scrolling while open. Defaults to true. */
  lockScroll?: boolean;
  /** Accessible name of the dialog. Defaults to Image gallery. */
  ariaLabel?: string;
  /** Return focus to the original trigger. Defaults to true. */
  restoreFocus?: boolean;
  /**
   * Use one duration in milliseconds for opening and closing. Defaults to 260 open / 220
   * close.
   */
  transitionDuration?: number;
  /** Resolve the active image on demand for backdrop hits and transitions. Missing targets fade. */
  getTransitionImage?: () => TransitionImage | undefined;
}

/** Identify the trigger and initial transition geometry. */
export interface OpenDialogOptions {
  /** Restore focus to this element on close. Omit to use the active element. */
  triggerElement?: HTMLElement;
  /** Starting preview for the open transition. */
  thumbnailElement?: HTMLElement;
  /** Measured preview rectangle. Measured on demand when omitted. */
  thumbnailBounds?: DOMRect;
}

/** Owns its view across open sessions. Closing releases session resources, while destroy also releases the view. */
export class GalleryDialog extends TypedEventEmitter<DialogEvents> {
  /** Root element used by GalleryDialog for layout and input. */
  readonly element: HTMLDialogElement;
  /** Viewport containing the view. */
  readonly viewportElement: HTMLElement;
  readonly #scope = new ResourceScope();
  #openScope: ResourceScope | undefined;
  #restoreElement: HTMLElement | undefined;
  #restoreFallbacks: HTMLElement[] = [];
  #state: "closed" | "opening" | "open" | "closing" | "destroyed" = "closed";
  #motion = new ResourceScope();
  #unlock: (() => void) | undefined;
  #lifecycleGeneration = 0;

  /** Attach a dialog and its view. Construction requires a DOM and leaves the dialog closed. */
  constructor(
    /** Construction settings retained by GalleryDialog. Treat them as immutable. */
    readonly options: DialogOptions,
  ) {
    super();
    if (typeof document === "undefined")
      throw new Error(
        "GalleryDialog can be imported during SSR but must be constructed in a browser",
      );
    this.element = options.dialogElement ?? document.createElement("dialog");
    const hadClass = this.element.classList.contains("pl-dialog");
    const label = this.element.getAttribute("aria-label");
    const parent = this.element.parentNode;
    const next = this.element.nextSibling;
    this.#scope.add(() => {
      this.viewportElement.remove();
      if (!options.dialogElement) {
        this.element.remove();
        return;
      }
      if (!hadClass) this.element.classList.remove("pl-dialog");
      if (label === null) this.element.removeAttribute("aria-label");
      else this.element.setAttribute("aria-label", label);
      if (parent !== this.element.parentNode) {
        if (parent) parent.insertBefore(this.element, next?.parentNode === parent ? next : null);
        else this.element.remove();
      }
    });
    this.element.classList.add("pl-dialog");
    this.element.setAttribute("aria-label", options.ariaLabel ?? "Image gallery");
    this.viewportElement = document.createElement("div");
    this.viewportElement.className = "pl-dialog__viewport";
    if (!this.viewportElement.contains(options.view.element))
      this.viewportElement.append(options.view.element);
    if (!this.element.contains(this.viewportElement)) this.element.append(this.viewportElement);
    if (!this.element.isConnected) document.body.append(this.element);
    this.#scope.listen(this.element, "cancel", (event) => {
      event.preventDefault();
      if (this.options.closeOnEscape !== false) this.#requestClose("escape");
    });
    this.#scope.listen(this.element, "click", (event) => {
      if (event.target === this.element && this.options.closeOnBackdrop !== false)
        this.#requestClose("backdrop");
    });
    this.#scope.listen(
      this.viewportElement,
      "play",
      ({ target }) => {
        if (!this.isOpen && target instanceof HTMLMediaElement) target.pause();
      },
      { capture: true },
    );
    this.#scope.listen(document, "fullscreenchange", () =>
      this.emit("fullscreenchange", { active: this.#ownsFullscreenElement() }),
    );
  }

  /** Whether the dialog is open or opening. */
  get isOpen(): boolean {
    return this.#state === "open" || this.#state === "opening";
  }

  /**
   * Open the modal. Await completion before relying on settled geometry.
   * @returns A promise for the opening attempt. A destroyed dialog rejects.
   */
  async open(options: OpenDialogOptions = {}): Promise<void> {
    if (this.#state === "destroyed") throw new Error("Cannot open a destroyed dialog");
    if (this.isOpen) return;

    const reopening = this.#state === "closing";
    const generation = ++this.#lifecycleGeneration;
    this.#state = "opening";
    this.#motion.dispose();
    const scope = new ResourceScope();
    this.#openScope = scope;
    // Each event, mount or focus call may synchronously close this session.
    const isActive = (): boolean => !scope.disposed;
    try {
      this.emit("beforeopen", { dialog: this });
      if (!isActive()) return;
      if (!reopening || options.triggerElement) {
        this.#restoreElement =
          options.triggerElement ??
          (document.activeElement instanceof HTMLElement ? document.activeElement : undefined);
        this.#restoreFallbacks = this.#findRestoreFallbacks();
      }
      if (this.options.lockScroll !== false) this.#unlock ??= lockScroll(document);
      if (!this.element.open) {
        if (typeof this.element.showModal === "function") this.element.showModal();
        else this.element.setAttribute("open", "");
      }
      if (!isActive()) return;
      this.options.view.mount(this.viewportElement);
      if (!isActive()) return;
      this.#bindFocusTrap(scope);
      this.#bindBackdrop(scope);
      this.element.focus({ preventScroll: true });
      if (!isActive()) return;
      await this.#animate(options);
      if (!isActive()) return;
      this.#state = "open";
      if (isActive()) this.emit("open", { dialog: this });
    } catch (error) {
      if (generation === this.#lifecycleGeneration) this.#finishClose(generation);
      throw error;
    }
  }

  #requestClose(reason: "escape" | "backdrop"): void {
    this.close(reason).catch((error: unknown) => {
      console.error(`GalleryDialog close failed (${reason})`, error);
    });
  }

  /**
   * Request dismissal and await the transition. A beforeclose listener can prevent the
   * request.
   */
  async close(reason = "api"): Promise<void> {
    if (!this.isOpen) return;
    const generation = ++this.#lifecycleGeneration;
    this.#state = "closing";
    this.#openScope?.dispose();
    this.#openScope = undefined;
    this.#motion.dispose();
    let failure: { error: unknown } | undefined;
    try {
      this.emit("beforeclose", { dialog: this, reason });
      if (generation === this.#lifecycleGeneration) await this.#animate();
    } catch (error) {
      failure = { error };
    }

    // A failed beforeclose is not a veto. Session owners still need the close notification.
    if (generation === this.#lifecycleGeneration && this.#ownsFullscreenElement()) {
      await this.#exitFullscreen().catch(reportFullscreenFailure);
    }
    if (generation === this.#lifecycleGeneration) this.#finishClose(generation);
    if (generation === this.#lifecycleGeneration) {
      try {
        this.emit("close", { dialog: this, reason });
      } catch (error) {
        if (!failure) throw error;
        console.error("GalleryDialog close listener failed", error);
      }
    }
    if (failure) throw failure.error;
  }

  async #exitFullscreen(): Promise<void> {
    // Normalize synchronous browser failures so destroy can always finish releasing resources.
    await document.exitFullscreen();
  }

  #finishClose(generation: number): void {
    this.#openScope?.dispose();
    this.#openScope = undefined;
    this.#unlock?.();
    this.#unlock = undefined;
    if (this.#state !== "destroyed") this.#state = "closed";
    for (const media of this.viewportElement.querySelectorAll<HTMLMediaElement>("video,audio")) {
      if (!media.paused) media.pause();
    }
    if (this.element.open && typeof this.element.close === "function") this.element.close();
    else this.element.removeAttribute("open");
    if (generation !== this.#lifecycleGeneration) return;
    const target = this.#restoreElement?.isConnected
      ? this.#restoreElement
      : this.#restoreFallbacks.find((element) => element.isConnected);
    this.#restoreElement = undefined;
    this.#restoreFallbacks = [];
    if (this.options.restoreFocus !== false) target?.focus({ preventScroll: true });
  }

  /** Request or exit native fullscreen. Handle rejection and retain modal controls. */
  async toggleFullscreen(): Promise<void> {
    if (this.#state === "destroyed") return;
    if (this.#ownsFullscreenElement()) {
      await document.exitFullscreen();
      return;
    }
    // Browsers explicitly reject requestFullscreen() on a <dialog> element.
    // Its viewport is a regular element and produces the intended result.
    if (typeof this.viewportElement.requestFullscreen === "function")
      await this.viewportElement.requestFullscreen();
  }

  #ownsFullscreenElement(): boolean {
    const fullscreen = document.fullscreenElement;
    return (
      fullscreen !== null &&
      (fullscreen === this.viewportElement || this.viewportElement.contains(fullscreen))
    );
  }

  #bindFocusTrap(scope: ResourceScope): void {
    scope.listen(this.element, "keydown", (event) => {
      if (
        !(event instanceof KeyboardEvent) ||
        event.defaultPrevented ||
        event.isComposing ||
        event.altKey ||
        event.ctrlKey ||
        event.metaKey
      )
        return;
      const keyboard = event;
      if (
        !keyboard.shiftKey &&
        event.target === this.element &&
        NAVIGATION_KEYS.has(keyboard.key)
      ) {
        this.#forwardNavigation(keyboard);
      }
      if (keyboard.key !== "Tab") return;
      this.#wrapFocus(keyboard);
    });
  }

  #forwardNavigation(keyboard: KeyboardEvent): void {
    const forwarded = new KeyboardEvent("keydown", {
      key: keyboard.key,
      code: keyboard.code,
      location: keyboard.location,
      ctrlKey: keyboard.ctrlKey,
      shiftKey: keyboard.shiftKey,
      altKey: keyboard.altKey,
      metaKey: keyboard.metaKey,
      repeat: keyboard.repeat,
      bubbles: true,
      cancelable: true,
    });
    if (!this.options.view.element.dispatchEvent(forwarded)) keyboard.preventDefault();
  }
  #wrapFocus(keyboard: KeyboardEvent): void {
    const focusable = [...this.element.querySelectorAll<HTMLElement>(FOCUSABLE_SELECTOR)].filter(
      (element) =>
        !element.closest("[hidden],[inert]") &&
        !element.hasAttribute("disabled") &&
        element.getClientRects().length > 0,
    );
    if (focusable.length === 0) {
      keyboard.preventDefault();
      this.element.focus();
      return;
    }
    const first = focusable[0];
    const last = focusable.at(-1);
    if (keyboard.shiftKey && document.activeElement === first) {
      keyboard.preventDefault();
      last?.focus();
    } else if (!keyboard.shiftKey && document.activeElement === last) {
      keyboard.preventDefault();
      first?.focus();
    }
  }
  #findRestoreFallbacks(): HTMLElement[] {
    if (!this.#restoreElement?.isConnected || this.options.restoreFocus === false) return [];
    const walker = document.createTreeWalker(document.body, NodeFilter.SHOW_ELEMENT, {
      acceptNode: (node) => {
        if (!(node instanceof HTMLElement)) return NodeFilter.FILTER_SKIP;
        if (node.hidden || node.inert || node === this.element) return NodeFilter.FILTER_REJECT;
        return node.matches(FOCUSABLE_SELECTOR) && !node.hasAttribute("disabled")
          ? NodeFilter.FILTER_ACCEPT
          : NodeFilter.FILTER_SKIP;
      },
    });
    walker.currentNode = this.#restoreElement;
    const next = walker.nextNode();
    walker.currentNode = this.#restoreElement;
    const previous = walker.previousNode();
    return [next, previous].filter((node): node is HTMLElement => node instanceof HTMLElement);
  }

  #bindBackdrop(scope: ResourceScope): void {
    if (this.options.closeOnBackdrop === false || !this.options.getTransitionImage) return;
    let down: PointerEvent | undefined;
    const outside = (event: PointerEvent): boolean => {
      if (isInteractiveTarget(event)) return false;
      const rect = this.options.getTransitionImage?.()?.image?.getBoundingClientRect();
      return (
        !!rect &&
        (event.clientX < rect.left ||
          event.clientX > rect.right ||
          event.clientY < rect.top ||
          event.clientY > rect.bottom)
      );
    };
    scope.listen(this.options.view.element, "pointerdown", (event) => {
      down =
        event instanceof PointerEvent && event.isPrimary && event.button === 0 && outside(event)
          ? event
          : undefined;
    });
    scope.listen(this.options.view.element, "pointercancel", () => {
      down = undefined;
    });
    scope.listen(this.options.view.element, "pointerup", (event) => {
      const start = down;
      down = undefined;
      if (
        start &&
        event instanceof PointerEvent &&
        event.pointerId === start.pointerId &&
        Math.hypot(event.clientX - start.clientX, event.clientY - start.clientY) < 5 &&
        outside(event)
      )
        this.#requestClose("backdrop");
    });
  }

  async #animate(open?: OpenDialogOptions): Promise<void> {
    const scope = new ResourceScope();
    this.#motion = scope;
    const duration = detectCapabilities().reducedMotion
      ? 0
      : (this.options.transitionDuration ?? (open ? 260 : 220));
    try {
      const thumbnail = open?.thumbnailElement;
      const media = this.options.getTransitionImage
        ? this.options.getTransitionImage()
        : {
            thumbnail:
              thumbnail instanceof HTMLImageElement
                ? thumbnail
                : (thumbnail?.querySelector("img") ?? undefined),
          };
      if (open) {
        const interrupt = (): void => scope.dispose();
        scope.listen(this.element, "pointerdown", interrupt, { capture: true });
        scope.listen(this.element, "keydown", interrupt, { capture: true });
        scope.listen(this.element, "wheel", interrupt, { capture: true });
        scope.listen(window, "resize", interrupt);
      }
      await transition({
        scope,
        viewport: this.viewportElement,
        duration,
        opening: !!open,
        media,
        override: open?.thumbnailBounds,
      });
    } finally {
      scope.dispose();
    }
  }

  /** Invalidate motion, release scroll locks, restore borrowed DOM and destroy the view. */
  destroy(): void {
    if (this.#state === "destroyed") return;
    this.#state = "destroyed";
    const generation = ++this.#lifecycleGeneration;
    this.#motion.dispose();
    if (this.#ownsFullscreenElement()) this.#exitFullscreen().catch(reportFullscreenFailure);
    this.#finishClose(generation);
    this.#scope.dispose();
    let failure: { error: unknown } | undefined;
    try {
      this.options.view.destroy();
    } catch (error) {
      failure = { error };
    }
    this.emitFinal("destroy", { dialog: this }, failure);
  }
}
