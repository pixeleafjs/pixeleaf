/** Feature flags for the current environment. */
export interface Capabilities {
  /** Native dialog support. */
  dialog: boolean;
  /** Pointer event support. */
  pointerEvents: boolean;
  /** Element resize observation support. */
  resizeObserver: boolean;
  /** Web Animations support. */
  webAnimations: boolean;
  /** Native fullscreen support. */
  fullscreen: boolean;
  /** View Transition support. */
  viewTransitions: boolean;
  /** Current reduced motion preference. */
  reducedMotion: boolean;
}

/** Reads available browser features and reduced motion preference. */
export function detectCapabilities(): Capabilities {
  const hasDocument = typeof document !== "undefined";
  const hasWindow = typeof window !== "undefined";
  return {
    dialog: typeof HTMLDialogElement !== "undefined" && "showModal" in HTMLDialogElement.prototype,
    pointerEvents: typeof PointerEvent !== "undefined",
    resizeObserver: typeof ResizeObserver !== "undefined",
    webAnimations: typeof Element !== "undefined" && "animate" in Element.prototype,
    fullscreen: hasDocument && "fullscreenEnabled" in document && document.fullscreenEnabled,
    viewTransitions: hasDocument && "startViewTransition" in document,
    reducedMotion:
      hasWindow &&
      typeof window.matchMedia === "function" &&
      window.matchMedia("(prefers-reduced-motion: reduce)").matches,
  };
}
