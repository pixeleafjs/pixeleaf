import type { Disposer, Point, View } from "./types.js";

/** Optional notifications consumed by the slide host. Plain views need no emitter. */
export interface SlideEvents {
  /** Reports a failure. The payload retains the original error. */
  error: {
    /** Original failure reported by the operation. */
    error: unknown;
  };
  /** The user starts interacting with the view. */
  interactionstart: {
    /** View that emitted this notification. */
    view: View;
  };
  /** Reserved for discrete navigation. Built-in gestures emit navigationstart/move/end. */
  navigate: {
    /** Logical step, negative for the preceding slide. */
    direction: -1 | 1;
    /** Release or movement velocity in CSS pixels per millisecond. */
    velocity: number;
  };
  /** Navigation begins. */
  navigationstart: {
    /** Locked navigation axis, horizontal x or vertical y. */
    axis: "x" | "y";
  };
  /** The navigation offset or velocity changes. */
  navigationmove: {
    /** Locked navigation axis, horizontal x or vertical y. */
    axis: "x" | "y";
    /** Signed displacement along the navigation axis in CSS pixels. */
    offset: number;
    /** Release or movement velocity in CSS pixels per millisecond. */
    velocity: number;
  };
  /** The gesture ends or is cancelled. */
  navigationend: {
    /** Locked navigation axis, horizontal x or vertical y. */
    axis: "x" | "y";
    /** Signed displacement along the navigation axis in CSS pixels. */
    offset: number;
    /** Release or movement velocity in CSS pixels per millisecond. */
    velocity: number;
    /** True if the contact ended without a normal release. */
    cancelled: boolean;
  };
}

/** Contract for views that emit slide interaction events. */
export interface SlideEventSource {
  /**
   * Register a listener for the named event.
   * @typeParam K - Event name that selects the payload type.
   */
  on<K extends keyof SlideEvents>(name: K, handler: (event: SlideEvents[K]) => void): Disposer;
}

/** Current zoom, fit scale and optional interaction state. */
export interface ZoomSnapshot {
  /** Current scale relative to intrinsic dimensions. */
  readonly zoom: number;
  /** Calculated zoom levels. */
  readonly levels: {
    /** Scale at which the entire image fits the viewport. */
    readonly fit: number;
  };
  /** Whether an interaction is underway. */
  readonly interacting?: boolean;
}

/** Read-only subscription surface for zoom state. */
export interface ZoomSource {
  /** Observable state for this instance. */
  readonly state: {
    /** Latest scale and fit threshold, readable before subscribing. */
    readonly value: ZoomSnapshot;
    /** Observe changes until the returned disposer runs. */
    subscribe(
      listener: (state: ZoomSnapshot) => void,
      options?: {
        /** Deliver the current value during registration. Defaults to false. */
        immediate?: boolean;
      },
    ): Disposer;
  };
}

/** Writable zoom capability for content supporting zoom and reset. */
export interface ZoomControls extends ZoomSource {
  /** Current scale relative to intrinsic dimensions. */
  readonly zoom: number;
  /** Initial scale after resolving the configured mode. */
  readonly initialZoom?: number;
  /** Target scale for toggle zoom. */
  readonly secondaryZoom?: number;
  /** Scale around the specified viewport point or the center. */
  zoomTo(
    zoom: number,
    point?: Point,
    options?: {
      /** Use spring motion instead of applying the change immediately. Defaults to false. */
      animate?: boolean;
    },
  ): void;
  /** Return to the initial transform. */
  reset(options?: {
    /** Use spring motion instead of applying the change immediately. Defaults to false. */
    animate?: boolean;
  }): void;
}

function isObject(value: unknown): value is object {
  return typeof value === "object" && value !== null;
}

/** Checks whether an object exposes readable zoom state. */
export function hasZoomState(content: unknown): content is ZoomSource {
  if (!isObject(content) || !("state" in content)) return false;
  const { state } = content;
  if (
    !isObject(state) ||
    !("subscribe" in state) ||
    typeof state.subscribe !== "function" ||
    !("value" in state) ||
    !isObject(state.value)
  )
    return false;
  const { value } = state;
  return (
    "zoom" in value &&
    typeof value.zoom === "number" &&
    Number.isFinite(value.zoom) &&
    "levels" in value &&
    isObject(value.levels) &&
    "fit" in value.levels &&
    typeof value.levels.fit === "number" &&
    Number.isFinite(value.levels.fit) &&
    (!("interacting" in value) || typeof value.interacting === "boolean")
  );
}

/** Narrows unknown content to a controllable zoom view. */
export function hasZoomControls(content: unknown): content is ZoomControls {
  return (
    hasZoomState(content) &&
    "zoom" in content &&
    typeof content.zoom === "number" &&
    "zoomTo" in content &&
    typeof content.zoomTo === "function" &&
    "reset" in content &&
    typeof content.reset === "function" &&
    (!("initialZoom" in content) || typeof content.initialZoom === "number") &&
    (!("secondaryZoom" in content) || typeof content.secondaryZoom === "number")
  );
}

/** Public metadata only. A host-specific mapping belongs in the consumer. */
export function slideData(content: object): unknown {
  return "data" in content ? content.data : undefined;
}

// A borrowed viewport can dispatch events from another window. Its nodes
// have different prototypes even when both documents are same-origin.
function isElement(node: EventTarget | null): node is Element {
  return (
    node instanceof Element ||
    (node !== null &&
      "nodeType" in node &&
      node.nodeType === 1 &&
      "matches" in node &&
      typeof node.matches === "function")
  );
}

// A nested scroll surface keeps keys along the axis it can scroll.
// Stop at the listener so document scrolling never disables gallery navigation.
function scrollsWithKey(event: Event, path: EventTarget[]): boolean {
  if (event.type !== "keydown" || !("key" in event) || typeof event.key !== "string") return false;
  const horizontal = event.key === "ArrowLeft" || event.key === "ArrowRight";
  if (
    !horizontal &&
    !["ArrowUp", "ArrowDown", "PageUp", "PageDown", "Home", "End"].includes(event.key)
  )
    return false;
  for (const node of path) {
    if (node === event.currentTarget) break;
    if (!isElement(node)) continue;
    const realm = node.ownerDocument.defaultView ?? window;
    if (!(node instanceof realm.HTMLElement)) continue;
    if (node instanceof realm.HTMLFormElement) return true;
    if (horizontal ? node.scrollWidth <= node.clientWidth : node.scrollHeight <= node.clientHeight)
      continue;
    const style = realm.getComputedStyle(node);
    if (["auto", "scroll", "overlay"].includes(horizontal ? style.overflowX : style.overflowY))
      return true;
  }
  return false;
}

/** Pass the event to include interactive targets inside open shadow trees. */
export function isInteractiveTarget(target: EventTarget | Event | null): boolean {
  if (typeof Element === "undefined") return false;
  const selector =
    "button,a,input,select,textarea,video,audio,summary,[contenteditable],[data-pixeleaf-gesture=none],[role=button],[role=link],[role=slider],[role=spinbutton],[role=textbox],[role=combobox],[role=listbox],[role=menuitem],[role=tab],[role=checkbox],[role=radio],[role=switch],[role=scrollbar],[role=tree],[role=grid]";
  if (target && "composedPath" in target) {
    const path = target.composedPath();
    if (path.length)
      return (
        path.some((node) => isElement(node) && node.matches(selector)) ||
        scrollsWithKey(target, path)
      );
    target = target.target;
  }
  return isElement(target) && target.closest(selector) !== null;
}
