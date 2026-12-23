import { ResourceScope, type Plugin } from "@pixeleafjs/core";
import type { PageView } from "@pixeleafjs/page-view";

/** Render a window around the current slide. */
export interface ThumbnailPluginOptions {
  /** Borrowed container. Existing children remain in place. */
  container: HTMLElement;
  /** Create the content of each thumbnail button. */
  render: (context: {
    /** Zero-based position in the current collection. */
    index: number;
    /** Whether this thumbnail represents the selected slide. */
    active: boolean;
  }) => Node;
  /** Radius on each side of the current slide. Defaults to 12, minimum 1. */
  windowSize?: number;
}

/** Renders a bounded window around the active slide in a borrowed container. */
export class ThumbnailPlugin {
  /** Create a plugin for the host’s plugins list. */
  static create(options: ThumbnailPluginOptions): Plugin<PageView> {
    const radius = Math.max(1, options.windowSize ?? 12);
    if (!Number.isSafeInteger(radius)) throw new RangeError("Invalid thumbnail radius");
    return {
      name: "thumbnails",
      apiVersion: "1.0",
      capabilities: ["thumbnail-navigation"],
      setup: ({ host, signal }) => {
        const scope = new ResourceScope();
        const { container } = options;
        const buttons = new Map<number, HTMLButtonElement>();
        let revision = 0;
        scope.listen(signal, "abort", () => scope.dispose(), { once: true });
        scope.add(() => {
          for (const button of buttons.values()) button.remove();
          buttons.clear();
        });
        scope.listen(container, "click", (event) => {
          const button = event.target instanceof Element ? event.target.closest("button") : null;
          if (!button) return;
          const index = Number(button.dataset.index);
          if (buttons.get(index) === button) host.goTo(index);
        });

        const isCurrent = (current: number): boolean => !scope.disposed && revision === current;
        const render = (refresh: boolean): void => {
          if (scope.disposed) return;
          const current = ++revision;
          const start = Math.max(0, host.currIndex - radius);
          const end = Math.min(host.slideCount, host.currIndex + radius + 1);
          let first = end;
          for (const [index, button] of buttons) {
            if (index >= start && index < end) {
              first = Math.min(first, index);
              continue;
            }
            button.remove();
            buttons.delete(index);
          }
          // Reuse focused controls. Only entering and changed thumbnails need new content.
          let before: ChildNode | null = buttons.get(first) ?? null;
          for (let index = start; index < end; index++) {
            const active = index === host.currIndex;
            let button = buttons.get(index);
            if (!button) {
              button = document.createElement("button");
              button.type = "button";
              button.dataset.index = String(index);
              button.setAttribute("aria-label", `Go to slide ${index + 1}`);
              container.insertBefore(button, before);
              buttons.set(index, button);
            }
            before = button.nextSibling;
            if (!refresh && button.getAttribute("aria-current") === String(active)) continue;
            const node = options.render({ index, active });
            if (!isCurrent(current)) return;
            button.setAttribute("aria-current", String(active));
            button.replaceChildren(node);
          }
        };
        // Initial setup must throw for rollback. Later failures must leave the
        // gallery event intact and allow another render on the next change.
        const update = (refresh: boolean): void => {
          try {
            render(refresh);
          } catch (error) {
            console.error("Thumbnail renderer failed", error);
          }
        };
        scope.add(host.on("change", () => update(false)));
        scope.add(host.on("collectionchange", () => update(true)));
        render(true);
        return () => scope.dispose();
      },
    };
  }
}
