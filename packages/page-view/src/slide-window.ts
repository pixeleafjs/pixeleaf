import {
  LruCache,
  ResourceScope,
  type SlideEvents,
  type SlideEventSource,
  type SlideId,
  type View,
  type Size,
} from "@pixeleafjs/core";
import type { PageSlide, PageView, PageViewEvents, SlideRenderable } from "./page-view.js";
import type { CollectionEdit, SlideCollection } from "./slide-collection.js";

export interface MountedRecord extends PageSlide {
  host: HTMLElement;
  cleanup: () => void;
  failed?: boolean;
}

export function pauseSlideMedia(host: HTMLElement): void {
  for (const media of host.querySelectorAll<HTMLMediaElement>("video,audio")) {
    if (!media.paused) media.pause();
  }
}

interface CachedRecord {
  index: number;
  content: SlideRenderable;
  scope: ResourceScope;
}

function acceptsNavigationAxis(
  content: View,
): content is View & { setNavigationAxis(axis: "x" | "y"): void } {
  return "setNavigationAxis" in content && typeof content.setNavigationAxis === "function";
}

function emitsSlideEvents(content: SlideRenderable): content is SlideRenderable & SlideEventSource {
  return "on" in content && typeof content.on === "function";
}

function listenToSlide<K extends keyof SlideEvents>(
  content: SlideRenderable,
  name: K,
  handler: (event: SlideEvents[K]) => void,
): (() => void) | undefined {
  if (!emitsSlideEvents(content)) return;
  // External event emitters can omit the disposer at runtime.
  const off = content.on(name, handler);
  return typeof off === "function" ? off : undefined;
}

function isView(value: SlideRenderable): value is View {
  return (
    !(value instanceof HTMLElement) && "element" in value && "mount" in value && "destroy" in value
  );
}

interface WindowHost {
  page: Pick<PageView, "element" | "options" | "retry" | "slideStates" | "diagnostics">;
  notify<K extends keyof PageViewEvents>(name: K, event: PageViewEvents[K]): void;
  collection: SlideCollection;
  viewportSize(): Size;
  generation(): number;
  bindNavigation(
    listen: <K extends keyof SlideEvents>(
      name: K,
      handler: (event: SlideEvents[K]) => void,
    ) => void,
  ): void;
  failed(record: MountedRecord): void;
  layout(errorIndex?: number): void;
}

/** Owns pending requests, attached records and detached content. Never moves the track. */
export class SlideWindow {
  readonly #host: WindowHost;
  readonly #cache: LruCache<SlideId, CachedRecord>;
  readonly #mounted = new Map<SlideId, MountedRecord>();
  readonly #pending = new Map<SlideId, AbortController>();
  #destroyed = false;

  constructor(host: WindowHost) {
    this.#host = host;
    this.#cache = new LruCache({
      maxItems: host.page.options.cache?.maxItems ?? 10,
      dispose: ({ content, scope }) => {
        scope.dispose();
        this.#destroyContent(content);
      },
    });
  }

  get mounted(): ReadonlyMap<SlideId, MountedRecord> {
    return this.#mounted;
  }
  get cacheSize(): number {
    return this.#cache.size;
  }
  get pendingCount(): number {
    return this.#pending.size;
  }

  remap(edit: CollectionEdit, release: ResourceScope): void {
    for (const [id, record] of this.#mounted) {
      const index = edit.relocate(record.index, id);
      if (index !== undefined) {
        record.index = index;
        continue;
      }
      this.#mounted.delete(id);
      edit.removed.add(id);
      release.add(() => {
        record.cleanup();
        record.host.remove();
        this.#destroyContent(record.content);
      });
    }
    for (const id of this.#cache.keys) {
      const entry = this.#cache.peek(id);
      if (!entry) continue;
      const index = edit.relocate(entry.index, id);
      if (index !== undefined) {
        entry.index = index;
        continue;
      }
      this.#cache.take(id);
      edit.removed.add(id);
      release.add(() => {
        entry.scope.dispose();
        this.#destroyContent(entry.content);
      });
    }
  }

  removeFailure(id: SlideId): boolean {
    const record = this.#mounted.get(id);
    if (!record?.failed) return false;
    this.#mounted.delete(id);
    record.cleanup();
    record.host.remove();
    return true;
  }

  invalidate(id: SlideId, generation: number): void {
    this.#cache.delete(id);
    if (this.#isCurrent(generation)) this.#abort(id);
  }

  async ensure(
    index: number,
    priority: "current" | "preload",
    generation: number,
  ): Promise<MountedRecord | undefined> {
    if (!this.#isCurrent(generation)) return;
    const id = this.#host.collection.idAt(index);
    if (!this.#isCurrent(generation)) return;
    const mounted = this.#mounted.get(id);
    if (mounted) {
      mounted.index = index;
      return mounted;
    }
    const cached = this.#cache.take(id);
    if (cached) {
      cached.scope.dispose();
      if (!this.#isCurrent(generation)) {
        this.#destroyContent(cached.content);
        return;
      }
      return this.#mountRecord(index, id, cached.content, generation);
    }

    this.#abort(id);
    if (!this.#isCurrent(generation)) return;
    const controller = new AbortController();
    this.#pending.set(id, controller);
    let content: SlideRenderable;
    const ownsRequest = (): boolean =>
      this.#isCurrent(generation) && this.#pending.get(id) === controller;
    try {
      this.#host.notify("renderstart", { index, id, priority });
      if (!ownsRequest()) return;
      this.#emitDiagnostics();
      if (!ownsRequest()) return;
      content = await this.#host.page.options.slideRenderer({
        index,
        id,
        signal: controller.signal,
        viewportSize: this.#host.viewportSize(),
        priority,
        state: this.#host.page.slideStates,
      });
      if (!ownsRequest()) {
        this.#destroyContent(content);
        return;
      }
    } catch (error) {
      if (ownsRequest()) {
        this.#pending.delete(id);
        this.#showError(index, id, error);
      }
      return;
    } finally {
      if (this.#pending.get(id) === controller) this.#pending.delete(id);
    }

    const record = this.#mountRecord(index, id, content, generation);
    if (!record) return;
    this.#host.notify("renderend", { index, id, slide: record });
    if (this.#isCurrent(generation, record)) this.#emitDiagnostics();
    return record;
  }

  #mountRecord(
    index: number,
    id: SlideId,
    content: SlideRenderable,
    generation: number,
  ): MountedRecord | undefined {
    const host = document.createElement("section");
    host.className = "pl-page-view__slide";
    host.dataset.slideId = String(id);
    host.setAttribute("role", "group");
    host.setAttribute("aria-roledescription", "slide");
    const scope = new ResourceScope();
    const listen = <K extends keyof SlideEvents>(
      name: K,
      handler: (event: SlideEvents[K]) => void,
    ): void => {
      const off = listenToSlide(content, name, handler);
      if (off) scope.add(off);
    };

    let record: MountedRecord | undefined;
    let failure: { error: unknown } | undefined;
    const canMount = (): boolean => !failure && this.#isCurrent(generation);
    try {
      // ZoomView may report a synchronous content failure from inside mount().
      listen("error", (event) => {
        if (record) this.#handleMountedError(record, event.error);
        else failure = event;
      });
      if (!this.#isCurrent(generation)) return;
      this.#host.page.element.append(host);
      if (isView(content)) {
        if (acceptsNavigationAxis(content)) {
          content.setNavigationAxis(this.#host.page.options.direction === "vertical" ? "y" : "x");
        }
        if (!this.#isCurrent(generation)) return;
        content.mount(host);
      } else {
        host.append(content);
      }
      if (!canMount()) return;

      scope.add(() => pauseSlideMedia(host));
      // Media can finish loading and autoplay after the slide has become inactive.
      scope.listen(
        host,
        "play",
        ({ target }) => {
          if (target instanceof HTMLMediaElement && host.getAttribute("aria-hidden") === "true")
            target.pause();
        },
        { capture: true },
      );
      this.#host.bindNavigation(listen);
      if (!canMount()) return;
      record = {
        index,
        id,
        content,
        host,
        element: isView(content) ? content.element : content,
        cleanup: () => scope.dispose(),
      };
      this.#mounted.set(id, record);
    } catch (error) {
      failure = { error };
    } finally {
      if (!record) {
        scope.dispose();
        host.remove();
        this.#destroyContent(content);
        if (failure && this.#isCurrent(generation)) this.#showError(index, id, failure.error);
      }
    }
    if (record) this.#host.layout();
    return record;
  }

  #handleMountedError(record: MountedRecord, error: unknown): void {
    const generation = this.#host.generation();
    if (!this.#isCurrent(generation, record)) return;
    this.#mounted.delete(record.id);
    this.#host.failed(record);
    record.cleanup();
    record.host.remove();
    this.#destroyContent(record.content);
    if (this.#isCurrent(generation)) this.#showError(record.index, record.id, error);
  }

  #showError(index: number, id: SlideId, error: unknown): void {
    const host = document.createElement("section");
    host.className = "pl-page-view__slide";
    host.dataset.slideId = String(id);
    const status = document.createElement("div");
    status.className = "pl-page-view__status";
    status.setAttribute("role", "alert");
    const button = document.createElement("button");
    button.type = "button";
    button.textContent = "Unable to load slide. Retry";
    const retry = (): void => {
      if (this.#mounted.get(id) === record) this.#host.page.retry(record.index);
    };
    button.addEventListener("click", retry, { once: true });
    status.append(button);
    host.append(status);
    this.#host.page.element.append(host);
    const record: MountedRecord = {
      index,
      id,
      content: status,
      element: status,
      host,
      failed: true,
      cleanup: () => button.removeEventListener("click", retry),
    };
    this.#mounted.set(id, record);
    status.title = error instanceof Error ? error.message : String(error);
    this.#host.layout(index);
    const generation = this.#host.generation();
    this.#host.notify("error", { index, id, error, retry });
    if (this.#isCurrent(generation, record)) this.#emitDiagnostics();
  }

  releaseOutside(wanted: Set<SlideId>, generation: number): void {
    for (const [id, record] of this.#mounted) {
      if (!this.#isCurrent(generation)) return;
      if (wanted.has(id)) continue;
      this.#mounted.delete(id);
      record.cleanup();
      if (record.failed) {
        record.host.remove();
        continue;
      }

      // A detached ZoomView can still finish loading. Only its error binding survives.
      const entry: CachedRecord = {
        index: record.index,
        content: record.content,
        scope: new ResourceScope(),
      };
      let failed = false;
      try {
        const off = listenToSlide(record.content, "error", () => {
          failed = true;
          if (!this.#destroyed && this.#cache.peek(id) === entry) this.#cache.delete(id);
        });
        if (off) entry.scope.add(off);
        if (isView(record.content)) record.content.unmount?.();
      } catch (error) {
        failed = true;
        console.error("Slide unmount failed", error);
      }
      record.host.remove();
      if (failed || !this.#isCurrent(generation)) {
        entry.scope.dispose();
        this.#destroyContent(entry.content);
      } else {
        this.#cache.set(id, entry);
      }
    }

    for (const id of this.#pending.keys()) {
      if (!this.#isCurrent(generation)) return;
      if (!wanted.has(id)) this.#abort(id);
    }
  }

  #abort(id: SlideId): void {
    const pending = this.#pending.get(id);
    this.#pending.delete(id);
    pending?.abort(new DOMException("Slide no longer requested", "AbortError"));
  }

  #isCurrent(generation: number, record?: MountedRecord): boolean {
    return (
      !this.#destroyed &&
      generation === this.#host.generation() &&
      (!record || this.#mounted.get(record.id) === record)
    );
  }

  #emitDiagnostics(): void {
    const { page } = this.#host;
    this.#host.notify("diagnostics", page.diagnostics);
  }

  #destroyContent(content: SlideRenderable): void {
    try {
      if (isView(content)) content.destroy();
      else content.remove();
    } catch (error) {
      console.error("Slide destruction failed", error);
    }
  }

  destroy(): void {
    if (this.#destroyed) return;
    this.#destroyed = true;
    for (const id of [...this.#pending.keys()]) this.#abort(id);
    for (const record of this.#mounted.values()) {
      record.cleanup();
      this.#destroyContent(record.content);
      record.host.remove();
    }
    this.#mounted.clear();
    this.#cache.clear();
  }
}
