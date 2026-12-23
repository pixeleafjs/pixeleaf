import { ResourceScope, type Disposer } from "@pixeleafjs/core";
import { PageView } from "@pixeleafjs/page-view";
import { ClassicUI } from "./classic-ui.js";
import { ZoomView } from "@pixeleafjs/zoom-view";
import { isPlainClick, readPhotoLink, isPhotoLink } from "@pixeleafjs/preset-core";
import { createContent, slideDetails } from "./item-data.js";
import { Pixeleaf } from "./pixeleaf.js";

const initialized = new WeakSet<HTMLElement>();
const SELECTOR = "[data-pixeleaf-gallery]";

function enhanceInline(
  root: HTMLElement,
  links: HTMLAnchorElement[],
  initialIndex: number,
  scope: ResourceScope,
): void {
  const items = links.map(readPhotoLink);
  const viewportElement = document.createElement("div");
  viewportElement.className = "pl-html__viewport";
  root.append(viewportElement);
  scope.add(() => viewportElement.remove());
  const gallery = new PageView({
    viewportElement,
    slideCount: items.length,
    loop: root.dataset.pixeleafLoop === "true",
    initialIndex,
    slideRenderer: ({ index }) =>
      new ZoomView({
        content: createContent(items[index] ?? {}),
        allowZoomOutToOriginal: true,
        gesturePolicy: "cooperative",
        closeOnVerticalDrag: false,
        pinchToClose: false,
      }),
  });
  scope.add(() => gallery.destroy());
  new ClassicUI({
    gallery,
    details: (slide) => slideDetails(items[slide.index]),
    caption: (slide) => items[slide.index]?.caption ?? "",
  });
  for (const [index, link] of links.entries()) {
    scope.listen(link, "click", (event) => {
      if (!isPlainClick(event)) return;
      event.preventDefault();
      gallery.goTo(index);
    });
  }
}

/** Configure a collection of photo links. */
export interface LightboxOptions {
  /** Wrap navigation at collection boundaries. Defaults to false. */
  loop?: boolean;
  /** Choose how wheel input is interpreted. Defaults to auto. */
  wheelMode?: "auto" | "zoom" | "pan";
  /** Receives failures from link clicks. Direct open calls reject instead. */
  onError?: (error: unknown) => void;
}

/** Bind a list of photo links. Each opening reads the current link metadata. */
export class PixeleafLightbox {
  readonly #scope = new ResourceScope();
  #generation = 0;
  #session: Pixeleaf | undefined;

  /** Bind eligible anchors to the controller until destroy releases the listeners. */
  constructor(
    /** Bound photo links in display order. */
    readonly links: readonly HTMLAnchorElement[],
    /** Construction settings retained by PixeleafLightbox. Treat them as immutable. */
    readonly options: LightboxOptions = {},
  ) {
    for (const [index, link] of links.entries()) {
      this.#scope.listen(link, "click", (event) => {
        if (
          !isPlainClick(event) ||
          !isPhotoLink(link) ||
          typeof HTMLDialogElement === "undefined" ||
          typeof HTMLDialogElement.prototype.showModal !== "function"
        )
          return;
        event.preventDefault();
        this.open(index, link).catch((error: unknown) => {
          try {
            if (this.options.onError) this.options.onError(error);
            else console.error("Pixeleaf open failed", error);
          } catch (observerError) {
            console.error("Pixeleaf open and error handler failed", error, observerError);
          }
        });
      });
    }
  }

  /** Current session until the dialog closes or is destroyed. */
  get session(): Pixeleaf | undefined {
    return this.#session;
  }

  /** Replace the current session and open a zero-based link position. */
  async open(index: number, trigger?: HTMLElement): Promise<void> {
    if (this.#scope.disposed) return;
    if (!Number.isSafeInteger(index) || !this.links[index])
      throw new RangeError("Invalid link index");
    const generation = ++this.#generation;
    this.#session?.destroy();
    if (generation !== this.#generation) return;
    const viewer = new Pixeleaf({
      items: this.links.map(readPhotoLink),
      initialIndex: index,
      loop: this.options.loop ?? false,
      wheelMode: this.options.wheelMode ?? "auto",
    });
    this.#session = viewer;
    viewer.dialog.once("destroy", () => {
      if (this.#session === viewer) this.#session = undefined;
    });
    await viewer.open(trigger ?? this.links[index]);
  }

  /** Detach link listeners and destroy the active Classic session. */
  destroy(): void {
    if (this.#scope.disposed) return;
    this.#generation++;
    this.#scope.dispose();
    this.#session?.destroy();
  }
}

/**
 * Enhance descendant image galleries marked data-pixeleaf-gallery="inline" or "lightbox".
 * Links remain usable without scripting. Returns a disposer for newly enhanced roots only.
 * Inline items are a snapshot. Dispose before replacing server-rendered markup.
 */
export function enhanceGalleries(parent: ParentNode = document): Disposer {
  const scope = new ResourceScope();
  try {
    for (const root of parent.querySelectorAll<HTMLElement>(SELECTOR)) {
      if (initialized.has(root)) continue;
      const mode = root.dataset.pixeleafGallery;
      if (mode !== "inline" && mode !== "lightbox") continue;
      const links = [...root.querySelectorAll<HTMLAnchorElement>("a[href]")].filter(
        (link) => link.closest(SELECTOR) === root && isPhotoLink(link),
      );
      if (!links.length) continue;
      const start = Number(root.dataset.pixeleafIndex ?? 0);
      if (mode === "inline" && (!Number.isSafeInteger(start) || start < 0 || start >= links.length))
        continue;

      const owner = new ResourceScope();
      scope.add(() => owner.dispose());
      initialized.add(root);
      owner.add(() => initialized.delete(root));
      if (mode === "lightbox") {
        const lightbox = new PixeleafLightbox(links, {
          loop: root.dataset.pixeleafLoop === "true",
        });
        owner.add(() => lightbox.destroy());
      } else if (typeof IntersectionObserver !== "function") {
        enhanceInline(root, links, start, owner);
      } else {
        let pending = true;
        const observer = new IntersectionObserver((entries) => {
          if (!pending || owner.disposed || !entries.some((entry) => entry.isIntersecting)) return;
          pending = false;
          observer.disconnect();
          try {
            enhanceInline(root, links, start, owner);
          } catch (error) {
            // Lazy initialization runs outside the synchronous rollback below.
            owner.dispose();
            throw error;
          }
        });
        owner.add(() => {
          if (pending) observer.disconnect();
        });
        observer.observe(root);
      }
    }
    return () => scope.dispose();
  } catch (error) {
    scope.dispose();
    throw error;
  }
}
