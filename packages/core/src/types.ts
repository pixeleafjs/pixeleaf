/** Coordinates in two dimensions. */
export interface Point {
  /** Horizontal coordinate. */
  x: number;
  /** Vertical coordinate. */
  y: number;
}

/** Width and height in the same coordinate system. */
export interface Size {
  /** Horizontal extent. */
  width: number;
  /** Vertical extent. */
  height: number;
}

/** Stable identity independent of collection order. */
export type SlideId = string | number;
/** Call the returned function when leaving the owning scope. */
export type Disposer = () => void;

/** Supplies a host, current size and cancellation signal for a media mount. */
export interface MountContext {
  /** Host for the rendered content. */
  container: HTMLElement;
  /** Abort signal for the current lifetime. */
  signal: AbortSignal;
  /** Current viewport dimensions. */
  viewportSize: Size;
}

/**
 * Media lifecycle consumed by ZoomView. Mount into the provided container and release
 * resources on destroy.
 */
export interface Content {
  /** Content identifier. */
  readonly type: string;
  /** How gestures are routed for this content. */
  readonly gesturePolicy?: "all" | "cooperative" | "none";
  /** Unscaled dimensions when known. */
  readonly intrinsicSize?: Size | undefined;
  /**
   * Return a renderable element now or after loading. Honor cancellation through the supplied
   * signal.
   */
  mount(context: MountContext): HTMLElement | Promise<HTMLElement>;
  /** Detach from the host for possible reuse. */
  unmount?(): void;
  /** Release owned nodes and pending work when the host discards this content. */
  destroy(): void;
}

/** Mountable visual element. Release permanent resources on destroy. */
export interface View {
  /** Root element used by View for layout and input. */
  readonly element: HTMLElement;
  /** Attach the view to the supplied container and measure its current geometry. */
  mount(container: HTMLElement): void;
  /** Detach from the host for possible reuse. */
  unmount?(): void;
  /** Permanently release mounted resources and subscriptions. */
  destroy(): void;
}

/**
 * Pairs a detail object with a synchronous veto.
 * @typeParam T - Detail exposed to listeners before the commit.
 */
export interface CancellableAction<T> {
  /** Data attached to the action. */
  readonly detail: T;
  /** Whether preventDefault was called. */
  readonly defaultPrevented: boolean;
  /** Mark the current action as prevented. */
  preventDefault(): void;
}

/**
 * Creates an action whose listener can call preventDefault before the operation proceeds.
 * @typeParam T - Detail shared by all listeners.
 */
export function createCancellableAction<T>(detail: T): CancellableAction<T> {
  let prevented = false;
  return {
    detail,
    get defaultPrevented() {
      return prevented;
    },
    preventDefault() {
      prevented = true;
    },
  };
}
