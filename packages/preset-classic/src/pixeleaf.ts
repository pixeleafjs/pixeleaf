import defaults from "./defaults.json";
import { GalleryDialog } from "@pixeleafjs/dialog";
import { PageView } from "@pixeleafjs/page-view";
import { ClassicUI } from "./classic-ui.js";
import { ZoomView } from "@pixeleafjs/zoom-view";
import {
  createContent,
  slideDetails,
  type ClassicItemData,
  type ClassicOptions,
} from "./item-data.js";

/** One Classic dialog session. Closing the dialog destroys its view and controls. */
export class Pixeleaf {
  /** Gallery root element. */
  readonly root: HTMLElement;
  /** Underlying navigation instance. */
  readonly pageView: PageView;
  /** Native dialog integration. */
  readonly dialog: GalleryDialog;
  #opening: Promise<void> | undefined;
  #destroyed = false;

  /** Create a single-use viewer and its page controller. Call open to present it. */
  constructor(
    /** Construction settings retained by Pixeleaf. Treat them as immutable. */
    readonly options: ClassicOptions,
  ) {
    const data = options.items;
    this.root = document.createElement("div");
    this.root.style.cssText = "width:100%;height:100%";
    this.pageView = new PageView({
      viewportElement: this.root,
      slideCount: data.length,
      initialIndex: options.initialIndex ?? defaults.initialIndex,
      loop: options.loop ?? defaults.loop,
      getSlideId: (index) => data[index]?.id ?? index,
      slideRenderer: ({ index }) => this.#renderItem(data[index] ?? {}),
    });
    this.dialog = new GalleryDialog({
      view: this.pageView,
      getTransitionImage: () => {
        const item = data[this.pageView.currIndex];
        if (!item?.src || this.pageView.isMoving) return;
        const content = this.pageView.currSlide?.content;
        return {
          thumbnail: item.element?.querySelector("img") ?? undefined,
          width: item.width,
          height: item.height,
          image:
            content instanceof ZoomView
              ? (content.contentElement.querySelector("img") ?? undefined)
              : undefined,
        };
      },
    });
    this.dialog.once("close", () => this.destroy());
    this.dialog.once("destroy", () => {
      this.#destroyed = true;
    });
  }

  /** Open once. Pass the invoking element for focus restoration. */
  open(triggerElement?: HTMLElement): Promise<void> {
    if (this.#destroyed) return Promise.resolve();
    if (this.#opening) return this.#opening;
    // Reserve the session before synchronous beforeopen callbacks can reenter.
    this.#opening = Promise.resolve();
    this.#opening = this.#open(triggerElement);
    return this.#opening;
  }

  async #open(triggerElement?: HTMLElement): Promise<void> {
    try {
      await this.dialog.open(
        triggerElement ? { triggerElement, thumbnailElement: triggerElement } : {},
      );
      if (!this.dialog.isOpen) return;
      new ClassicUI({
        ...this.options.controls,
        gallery: this.pageView,
        dialog: this.dialog,
        caption: (slide) =>
          this.options.items[slide.index]?.details?.title ??
          this.options.items[slide.index]?.caption ??
          "",
        details: (slide) => ({
          ...slideDetails(this.options.items[slide.index]),
          zoom: slide.content instanceof ZoomView && slide.content.options.content.type === "image",
        }),
      });
    } catch (error) {
      this.destroy();
      throw error;
    }
  }

  #renderItem(item: ClassicItemData): ZoomView {
    const content = createContent(item);
    const view = new ZoomView({
      content,
      allowZoomOutToOriginal: true,
      wheelMode: this.options.wheelMode ?? "auto",
      ...(this.options.closeOnVerticalDrag === undefined
        ? {}
        : { closeOnVerticalDrag: this.options.closeOnVerticalDrag }),
      ...(this.options.pinchToClose === undefined
        ? {}
        : { pinchToClose: this.options.pinchToClose }),
    });
    view.on("closeintent", ({ reason }) => {
      if (this.dialog.isOpen && this.pageView.currSlide?.content === view) {
        this.dialog
          .close(reason)
          .catch((error: unknown) => console.error("Pixeleaf close failed", error));
      }
    });
    return view;
  }

  /** End the current viewer and release the dialog and page controller. */
  destroy(): void {
    this.dialog.destroy();
  }
}
