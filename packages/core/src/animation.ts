import { ResourceScope } from "./resources.js";
import type { Point } from "./types.js";

/** Animate a single numeric value. */
export interface SpringOptions {
  /** Starting value. */
  from: number;
  /** Destination value. */
  to: number;
  /** Initial velocity in units per millisecond. */
  velocity?: number;
  /** Controls spring damping. Defaults to 0.75. */
  dampingRatio?: number;
  /** Angular frequency in radians per second. Defaults to 12. */
  naturalFrequency?: number;
  /** Settle within this distance. Defaults to 0.001. */
  positionTolerance?: number;
  /** Settle below this speed per millisecond. Defaults to 0.01. */
  velocityTolerance?: number;
  /** Complete without animated motion. Uses the system preference when omitted. */
  reducedMotion?: boolean;
  /** Receive every calculated position. */
  onUpdate(value: number): void;
}

/** Animate a point on both axes. */
export interface PointSpringOptions {
  /** Starting coordinates. */
  from: Point;
  /** Destination coordinates. */
  to: Point;
  /** Initial velocity in pixels per millisecond. */
  velocity?: Point;
  /** Controls spring damping. Defaults to 0.75. */
  dampingRatio?: number;
  /** Angular frequency in radians per second. Defaults to 12. */
  naturalFrequency?: number;
  /** Settle within this distance. Defaults to 0.5. */
  positionTolerance?: number;
  /** Settle below this speed per millisecond. Defaults to 0.05. */
  velocityTolerance?: number;
  /** Complete without animated motion. Uses the system preference when omitted. */
  reducedMotion?: boolean;
  /** Receive every calculated position. */
  onUpdate(value: Point): void;
}

interface FrameTask {
  frame: number;
  settled: boolean;
  resolve(): void;
}

const DEFAULT_FREQUENCY = 12;
const DEFAULT_DAMPING = 0.75;

/** Owns and cleanly settles every animation started by one component. */
export class AnimationCoordinator {
  readonly #scope = new ResourceScope();
  readonly #animations = new Set<Animation>();
  readonly #tasks = new Set<FrameTask>();

  /** Whether any owned motion is active. */
  get isRunning(): boolean {
    return this.#tasks.size > 0 || this.#animations.size > 0;
  }

  /**
   * Run a Web Animation and resolve on completion or cancellation. A live instant fallback
   * applies the last array frame.
   */
  animate(
    element: Element,
    keyframes: Keyframe[] | PropertyIndexedKeyframes,
    options: KeyframeAnimationOptions,
  ): Promise<void> {
    if (this.#scope.disposed) return Promise.resolve();
    if (typeof element.animate !== "function" || options.duration === 0) {
      const final = Array.isArray(keyframes) ? keyframes.at(-1) : undefined;
      if (final && element instanceof HTMLElement) Object.assign(element.style, final);
      return Promise.resolve();
    }
    const animation = element.animate(keyframes, options);
    this.#animations.add(animation);
    return animation.finished
      .then(
        () => undefined,
        (error: unknown) => {
          if (!(error instanceof DOMException && error.name === "AbortError")) throw error;
        },
      )
      .finally(() => this.#animations.delete(animation));
  }

  /** Animate a scalar until settled or cancelled. Rejection reports update failures. */
  spring(options: SpringOptions): Promise<void> {
    return this.#runSpring({
      position: [options.from],
      target: [options.to],
      velocity: [options.velocity ?? 0],
      settings: {
        dampingRatio: options.dampingRatio,
        naturalFrequency: options.naturalFrequency,
        positionTolerance: options.positionTolerance ?? 0.001,
        velocityTolerance: options.velocityTolerance ?? 0.01,
        reducedMotion: options.reducedMotion,
      },
      update: ([value]) => options.onUpdate(value ?? options.to),
    });
  }

  /** Animate both coordinates in one frame callback and resolve on settlement or cancellation. */
  springPoint(options: PointSpringOptions): Promise<void> {
    return this.#runSpring({
      position: [options.from.x, options.from.y],
      target: [options.to.x, options.to.y],
      velocity: [options.velocity?.x ?? 0, options.velocity?.y ?? 0],
      settings: {
        dampingRatio: options.dampingRatio,
        naturalFrequency: options.naturalFrequency,
        positionTolerance: options.positionTolerance ?? 0.5,
        velocityTolerance: options.velocityTolerance ?? 0.05,
        reducedMotion: options.reducedMotion,
      },
      update: ([x, y]) => options.onUpdate({ x: x ?? options.to.x, y: y ?? options.to.y }),
    });
  }

  #runSpring({
    position,
    target,
    velocity,
    settings,
    update,
  }: {
    position: number[];
    target: number[];
    velocity: number[];
    settings: {
      dampingRatio: number | undefined;
      naturalFrequency: number | undefined;
      positionTolerance: number;
      velocityTolerance: number;
      reducedMotion: boolean | undefined;
    };
    update: (value: number[]) => void;
  }): Promise<void> {
    if (this.#scope.disposed) return Promise.resolve();
    if (
      settings.reducedMotion ||
      (typeof matchMedia === "function" && matchMedia("(prefers-reduced-motion: reduce)").matches)
    ) {
      return new Promise<void>((resolve) => {
        update([...target]);
        resolve();
      });
    }

    const frequency = settings.naturalFrequency ?? DEFAULT_FREQUENCY;
    const damping = settings.dampingRatio ?? DEFAULT_DAMPING;

    return new Promise<void>((resolve, reject) => {
      const task: FrameTask = { frame: 0, settled: false, resolve };
      let previousTime = performance.now();

      const settle = (): void => {
        if (task.settled) return;
        task.settled = true;
        if (task.frame) cancelAnimationFrame(task.frame);
        this.#tasks.delete(task);
        resolve();
      };

      const advance = (now: number): void => {
        task.frame = 0;
        if (task.settled || this.#scope.disposed) {
          settle();
          return;
        }

        // Bounded substeps keep motion stable after slow frames and make it
        // independent from the display refresh rate.
        let remaining = Math.min(Math.max(now - previousTime, 0), 64) / 1000;
        previousTime = now;
        while (remaining > 0) {
          const dt = Math.min(remaining, 1 / 120);
          remaining -= dt;
          for (let index = 0; index < position.length; index += 1) {
            const displacement = (position[index] ?? 0) - (target[index] ?? 0);
            const acceleration =
              -frequency * frequency * displacement -
              2 * damping * frequency * (velocity[index] ?? 0) * 1000;
            velocity[index] = (velocity[index] ?? 0) + (acceleration * dt) / 1000;
            position[index] = (position[index] ?? 0) + (velocity[index] ?? 0) * dt * 1000;
          }
        }

        update([...position]);
        // eslint-disable-next-line @typescript-eslint/no-unnecessary-condition -- onUpdate can synchronously cancel the spring.
        if (task.settled) return;
        const complete = position.every(
          (value, index) =>
            Math.abs(value - (target[index] ?? 0)) <= settings.positionTolerance &&
            Math.abs(velocity[index] ?? 0) <= settings.velocityTolerance,
        );
        if (complete) {
          update([...target]);
          settle();
          return;
        }
        task.frame = requestAnimationFrame(frame);
      };

      // Frame callbacks run outside the Promise executor. Reject and release a failed task.
      const frame = (now: number): void => {
        try {
          advance(now);
        } catch (error) {
          if (task.settled) {
            // onUpdate cancelled this spring before throwing.
            console.error("Cancelled spring update failed", error);
            return;
          }
          task.settled = true;
          this.#tasks.delete(task);
          reject(
            error instanceof Error ? error : new Error("Spring update failed", { cause: error }),
          );
        }
      };

      task.frame = requestAnimationFrame(frame);
      this.#tasks.add(task);
    });
  }

  /** Stop all motion owned by the coordinator. */
  stopAll(): void {
    for (const animation of this.#animations) animation.cancel();
    this.#animations.clear();
    for (const task of [...this.#tasks]) {
      if (task.frame) cancelAnimationFrame(task.frame);
      task.frame = 0;
      task.settled = true;
      task.resolve();
      this.#tasks.delete(task);
    }
  }

  /** Cancel active effects and ignore subsequent animation requests. */
  destroy(): void {
    this.stopAll();
    this.#scope.dispose();
  }
}
