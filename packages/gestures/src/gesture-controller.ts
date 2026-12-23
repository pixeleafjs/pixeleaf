import {
  isInteractiveTarget,
  ResourceScope,
  TypedEventEmitter,
  type Point,
} from "@pixeleafjs/core";
import { distance, midpoint } from "./math.js";
import {
  DOUBLE_TAP_DELAY,
  TAP_SLOP,
  canNestedScroll,
  isDoubleTap,
  panAxis,
  trimHistory,
  velocity,
  type PointerSample,
} from "./recognition.js";

/** Normalized pan, pinch, wheel and tap payloads. */
export interface GestureEvents {
  /** A pointer makes contact. */
  pointerdown: {
    /** Native input event that triggered this notification. */
    originalEvent: PointerEvent;
  };
  /** A pointer is released. */
  pointerup: {
    /** Native input event that triggered this notification. */
    originalEvent: PointerEvent;
  };
  /** Fires after the last contact ends, including cancellation and lost capture. */
  interactionend: undefined;
  /** Movement selects a pan axis. */
  panstart: {
    /** Contact coordinates relative to the gesture surface in CSS pixels. */
    point: Point;
    /** Locked navigation axis, horizontal x or vertical y. */
    axis: "x" | "y";
  };
  /** Pan coordinates and velocity change. */
  pan: {
    /** Contact coordinates relative to the gesture surface in CSS pixels. */
    point: Point;
    /** Change since the preceding sample in CSS pixels. */
    delta: Point;
    /** Displacement since the start of the pan in CSS pixels. */
    total: Point;
    /** Recent movement in CSS pixels per millisecond on both axes. */
    velocity: Point;
    /** Locked navigation axis, horizontal x or vertical y. */
    axis: "x" | "y";
  };
  /** A pan completes or is cancelled. */
  panend: {
    /** Contact coordinates relative to the gesture surface in CSS pixels. */
    point: Point;
    /** Displacement since the start of the pan in CSS pixels. */
    total: Point;
    /** Final sampled speed in CSS pixels per millisecond on each axis. */
    velocity: Point;
    /** Locked navigation axis, horizontal x or vertical y. */
    axis: "x" | "y";
    /** True if the contact ended without a normal release. */
    cancelled: boolean;
  };
  /** A pinch begins at the supplied center. */
  pinchstart: {
    /** Midpoint between contacts relative to the gesture surface. */
    center: Point;
    /** Separation between contacts in CSS pixels. */
    distance: number;
  };
  /** The distance between contacts changes. */
  pinch: {
    /** Midpoint between contacts relative to the gesture surface. */
    center: Point;
    /** Ratio of current separation to separation at pinch start. */
    scale: number;
    /** Separation between contacts in CSS pixels. */
    distance: number;
  };
  /** A pinch completes or is cancelled. */
  pinchend: {
    /** Last recorded pinch center in local CSS pixels. */
    center: Point;
    /** Ratio of current separation to separation at pinch start. */
    scale: number;
    /** True if the contact ended without a normal release. */
    cancelled: boolean;
  };
  /** A single tap is recognized. */
  tap: {
    /** Contact coordinates relative to the gesture surface in CSS pixels. */
    point: Point;
    /** Native input event that triggered this notification. */
    originalEvent: PointerEvent;
  };
  /** A second tap is recognized. */
  doubletap: {
    /** Contact coordinates relative to the gesture surface in CSS pixels. */
    point: Point;
    /** Native input event that triggered this notification. */
    originalEvent: PointerEvent;
  };
  /** Wheel deltas are available at the given point. */
  wheel: {
    /** Contact coordinates relative to the gesture surface in CSS pixels. */
    point: Point;
    /** Normalized wheel displacement in CSS pixels. */
    delta: Point;
    /** Multiplicative zoom factor. A value of one indicates pan. */
    zoomDelta: number;
    /** Native input event that triggered this notification. */
    originalEvent: WheelEvent;
  };
}

/** Choose native scrolling and gesture routing. */
export interface GestureControllerOptions {
  /** Cooperative handling allows document scrolling. Defaults to all. */
  policy?: "all" | "cooperative" | "none";
  /** Select wheel behavior. Defaults to auto. */
  wheelMode?: "auto" | "zoom" | "pan";
  /** Prevent default page scrolling during handled input. Defaults to true. */
  preventPageScroll?: boolean;
  /** Reject input before it starts a gesture. */
  shouldHandle?: (event: Event) => boolean;
}

interface ActivePointer {
  id: number;
  start: Point;
  current: Point;
  previous: Point;
  history: PointerSample[];
  canTap: boolean;
  scrollables: ScrollableAncestor[];
}

interface PendingPointer {
  point: Point;
  time: number;
  event: PointerEvent;
}

interface ScrollableAncestor {
  node: HTMLElement;
  x: boolean;
  y: boolean;
}

function scrollableAncestors(
  target: EventTarget | null,
  realm: Window & typeof globalThis,
): ScrollableAncestor[] {
  const ancestors: ScrollableAncestor[] = [];
  let node = target instanceof realm.Element ? target : null;
  while (node instanceof realm.HTMLElement) {
    const style = realm.getComputedStyle(node);
    const canY = /(auto|scroll)/.test(style.overflowY) && node.scrollHeight > node.clientHeight;
    const canX = /(auto|scroll)/.test(style.overflowX) && node.scrollWidth > node.clientWidth;
    if (canX || canY) ancestors.push({ node, x: canX, y: canY });
    node = node.parentElement;
  }
  return ancestors;
}

/** Borrows the input element. Destroy releases pointer capture, pending taps and DOM listeners. */
export class GestureController extends TypedEventEmitter<GestureEvents> {
  readonly #scope = new ResourceScope();
  readonly #pointers = new Map<number, ActivePointer>();
  readonly #pending = new Map<number, PendingPointer>();
  #rect: DOMRect | undefined;
  #primaryId: number | undefined;
  #axis: "x" | "y" | undefined;
  #pinchDistance = 0;
  #pinchScale = 1;
  #pinching = false;
  #raf = 0;
  readonly #tapTimers = new Set<ReturnType<typeof globalThis.setTimeout>>();
  #lastTap:
    { point: Point; time: number; timer: ReturnType<typeof globalThis.setTimeout> } | undefined;

  /** Bind input to the element and borrow its touch-action setting until destroy. */
  constructor(
    /** Root element used by GestureController for layout and input. */
    readonly element: HTMLElement,
    /** Construction settings retained by GestureController. Treat them as immutable. */
    readonly options: GestureControllerOptions = {},
  ) {
    super();
    const previousTouchAction = element.style.touchAction;
    this.#scope.add(() => {
      element.style.touchAction = previousTouchAction;
    });
    element.style.touchAction =
      options.policy === "cooperative" ? "pan-y" : options.policy === "none" ? "auto" : "none";
    const realm = element.ownerDocument.defaultView ?? window;
    const pointer = (type: keyof HTMLElementEventMap, handle: (event: PointerEvent) => void) => {
      this.#scope.listen(element, type, (event) => {
        if (event instanceof realm.PointerEvent) handle(event);
      });
    };
    pointer("pointerdown", (event) => this.#onDown(event));
    pointer("pointermove", (event) => this.#onMove(event));
    pointer("pointerup", (event) => this.#onUp(event, false));
    pointer("pointercancel", (event) => this.#onUp(event, true));
    pointer("lostpointercapture", (event) => this.#onLostCapture(event));
    this.#scope.listen(
      element,
      "wheel",
      (event) => {
        if (event instanceof realm.WheelEvent) this.#onWheel(event);
      },
      { passive: false },
    );
  }

  #accept(event: Event): boolean {
    if (this.options.policy === "none") return false;
    if (this.options.shouldHandle && !this.options.shouldHandle(event)) return false;
    return !this.#scope.disposed && !isInteractiveTarget(event);
  }

  #local(clientX: number, clientY: number): Point {
    const rect = this.#rect ?? this.element.getBoundingClientRect();
    return { x: clientX - rect.left, y: clientY - rect.top };
  }

  #onDown(event: PointerEvent): void {
    if (!this.#accept(event) || (event.pointerType === "mouse" && event.button !== 0)) return;
    if (this.#pointers.size === 0) this.#rect = this.element.getBoundingClientRect();
    const point = this.#local(event.clientX, event.clientY);
    const sample = { ...point, time: event.timeStamp || performance.now() };
    this.#pointers.set(event.pointerId, {
      id: event.pointerId,
      start: point,
      current: point,
      previous: point,
      history: [sample],
      canTap: true,
      scrollables: scrollableAncestors(
        event.target,
        this.element.ownerDocument.defaultView ?? window,
      ),
    });
    // Keep implicit touch capture on the original target so taps still activate labels.
    const nativeTouch = event.pointerType === "touch" && this.options.policy === "cooperative";
    if (!nativeTouch && typeof this.element.setPointerCapture === "function")
      this.element.setPointerCapture(event.pointerId);
    this.emit("pointerdown", { originalEvent: event });

    if (this.#pointers.size === 1) {
      this.#primaryId = event.pointerId;
      this.#axis = undefined;
      return;
    }

    if (this.#pointers.size === 2) {
      this.#finishPan(true);
      // A panend listener can cancel the session before pinchstart.
      const [a, b] = this.#pointers.values();
      if (!a || !b) return;
      a.canTap = false;
      b.canTap = false;
      this.#pinchDistance = distance(a.current, b.current);
      this.#pinchScale = 1;
      this.#pinching = true;
      this.emit("pinchstart", {
        center: midpoint(a.current, b.current),
        distance: this.#pinchDistance,
      });
    }
  }

  #onMove(event: PointerEvent): void {
    if (!this.#pointers.has(event.pointerId)) return;
    const events =
      typeof event.getCoalescedEvents === "function" ? event.getCoalescedEvents() : [event];
    const latest = events.at(-1) ?? event;
    this.#pending.set(event.pointerId, {
      point: this.#local(latest.clientX, latest.clientY),
      time: latest.timeStamp || performance.now(),
      event,
    });
    if ((this.options.preventPageScroll ?? true) && this.options.policy !== "cooperative")
      event.preventDefault();
    if (!this.#raf) this.#raf = requestAnimationFrame(() => this.#flushMove());
  }

  // Update every contact before deciding between pinch and single-pointer pan.
  #consumeSamples(): PointerEvent | undefined {
    let sourceEvent: PointerEvent | undefined;
    for (const [id, pending] of this.#pending) {
      const pointer = this.#pointers.get(id);
      if (!pointer) continue;
      pointer.previous = pointer.current;
      pointer.current = pending.point;
      pointer.history.push({ ...pending.point, time: pending.time });
      trimHistory(pointer.history, pending.time);
      sourceEvent = pending.event;
    }
    this.#pending.clear();

    return sourceEvent;
  }
  #flushMove(): void {
    if (this.#raf) cancelAnimationFrame(this.#raf);
    this.#raf = 0;
    if (this.#pending.size === 0) return;

    const sourceEvent = this.#consumeSamples();
    if (this.#pointers.size >= 2 && this.#pinching) {
      const [a, b] = this.#pointers.values();
      if (!a || !b) return;
      const currentDistance = distance(a.current, b.current);
      this.#pinchScale = this.#pinchDistance > 0 ? currentDistance / this.#pinchDistance : 1;
      this.emit("pinch", {
        center: midpoint(a.current, b.current),
        distance: currentDistance,
        scale: this.#pinchScale,
      });
      return;
    }

    const pointer = this.#primary();
    if (!pointer) return;
    const total = {
      x: pointer.current.x - pointer.start.x,
      y: pointer.current.y - pointer.start.y,
    };
    const delta = {
      x: pointer.current.x - pointer.previous.x,
      y: pointer.current.y - pointer.previous.y,
    };
    // A little vertical drift must not give a horizontal swipe to a vertical scroller.
    const axis = this.#axis ?? panAxis(total);
    if (sourceEvent && axis && canNestedScroll(pointer.scrollables, delta, axis)) {
      pointer.canTap = false;
      pointer.start = pointer.current;
      pointer.history = [{ ...pointer.current, time: sourceEvent.timeStamp || performance.now() }];
      return;
    }
    if (!this.#axis && axis) {
      this.#axis = axis;
      this.emit("panstart", { point: pointer.current, axis });
    }
    if (!this.#axis) return;

    this.emit("pan", {
      point: pointer.current,
      delta,
      total,
      velocity: velocity(pointer.history),
      axis: this.#axis,
    });
  }

  #onUp(event: PointerEvent, cancelled: boolean): void {
    const pointer = this.#pointers.get(event.pointerId);
    if (!pointer) return;

    // Pointerup often carries a final coordinate not delivered by pointermove.
    // Cancellation coordinates are not guaranteed to describe the last contact
    // position, so only flush movement that was observed before cancellation.
    if (!cancelled) {
      this.#pending.set(event.pointerId, {
        point: this.#local(event.clientX, event.clientY),
        time: event.timeStamp || performance.now(),
        event,
      });
    }
    this.#flushMove();
    if (!this.#pointers.has(event.pointerId)) return;

    const point = pointer.current;
    const wasPinching = this.#pinching;
    this.#pointers.delete(event.pointerId);
    this.#pending.delete(event.pointerId);
    this.#releaseCapture(event.pointerId);
    this.emit("pointerup", { originalEvent: event });
    if (this.#scope.disposed) return;

    if (wasPinching && this.#pointers.size < 2) {
      this.#pinching = false;
      this.emit("pinchend", { center: point, scale: this.#pinchScale, cancelled });
      this.#pinchDistance = 0;
      const remaining = this.#pointers.values().next().value;
      if (remaining) {
        remaining.canTap = false;
        remaining.start = remaining.current;
        remaining.previous = remaining.current;
        remaining.history = [{ ...remaining.current, time: event.timeStamp || performance.now() }];
        this.#primaryId = remaining.id;
        this.#axis = undefined;
      }
      return;
    }

    if (event.pointerId === this.#primaryId) {
      if (this.#axis) this.#finishPan(cancelled, pointer);
      else if (!cancelled && pointer.canTap && distance(point, pointer.start) < TAP_SLOP)
        this.#handleTap(point, event);
    }
    if (this.#pointers.size === 0) {
      this.#reset();
      this.emit("interactionend", undefined);
    }
  }

  #finishPan(cancelled: boolean, source = this.#primary()): void {
    if (!this.#axis || !source) return;
    this.emit("panend", {
      point: source.current,
      total: { x: source.current.x - source.start.x, y: source.current.y - source.start.y },
      velocity: velocity(source.history),
      axis: this.#axis,
      cancelled,
    });
    this.#axis = undefined;
  }

  #onLostCapture(event: PointerEvent): void {
    if (this.#pointers.has(event.pointerId)) this.#onUp(event, true);
  }

  #handleTap(point: Point, event: PointerEvent): void {
    const now = performance.now();
    if (this.#lastTap && isDoubleTap(this.#lastTap, point, now)) {
      clearTimeout(this.#lastTap.timer);
      this.#tapTimers.delete(this.#lastTap.timer);
      this.#lastTap = undefined;
      this.emit("doubletap", { point, originalEvent: event });
      return;
    }
    const timer = globalThis.setTimeout(() => {
      this.#tapTimers.delete(timer);
      if (this.#lastTap?.timer === timer) this.#lastTap = undefined;
      this.emit("tap", { point, originalEvent: event });
    }, DOUBLE_TAP_DELAY);
    this.#lastTap = { point, time: now, timer };
    this.#tapTimers.add(timer);
  }

  #onWheel(event: WheelEvent): void {
    if (event.defaultPrevented || !this.#accept(event)) return;
    const factor =
      event.deltaMode === WheelEvent.DOM_DELTA_LINE
        ? 16
        : event.deltaMode === WheelEvent.DOM_DELTA_PAGE
          ? this.element.clientHeight
          : 1;
    const delta = { x: event.deltaX * factor, y: event.deltaY * factor };
    const zooming =
      this.options.wheelMode === "zoom" ||
      (this.options.wheelMode !== "pan" && (event.ctrlKey || event.metaKey));
    if (zooming || this.options.wheelMode === "pan") event.preventDefault();
    const rect = this.element.getBoundingClientRect();
    this.emit("wheel", {
      point: { x: event.clientX - rect.left, y: event.clientY - rect.top },
      delta,
      zoomDelta: zooming ? Math.exp(-delta.y * 0.002) : 1,
      originalEvent: event,
    });
  }

  #releaseCapture(id: number): void {
    if (
      typeof this.element.hasPointerCapture === "function" &&
      this.element.hasPointerCapture(id)
    ) {
      this.element.releasePointerCapture(id);
    }
  }

  #primary(): ActivePointer | undefined {
    return this.#primaryId === undefined ? undefined : this.#pointers.get(this.#primaryId);
  }

  #reset(): void {
    this.#axis = undefined;
    this.#primaryId = undefined;
    this.#rect = undefined;
    this.#pinching = false;
    this.#pending.clear();
  }

  /** Drop input owned by a surface that is being detached for reuse. */
  cancel(): void {
    if (this.#raf) cancelAnimationFrame(this.#raf);
    this.#raf = 0;
    for (const timer of this.#tapTimers) clearTimeout(timer);
    this.#tapTimers.clear();
    this.#lastTap = undefined;
    const ids = [...this.#pointers.keys()];
    this.#pointers.clear();
    this.#reset();
    for (const id of ids) {
      this.#releaseCapture(id);
    }
    if (ids.length) this.emit("interactionend", undefined);
  }

  /** Cancel pending taps and frames, detach listeners and restore touch-action. */
  destroy(): void {
    this.#scope.dispose();
    this.removeAllListeners();
    this.cancel();
  }
}
