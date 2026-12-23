import type { SlideDetails } from "@pixeleafjs/ui";
import type { ClassicUIOptions } from "./classic-ui.js";
import { HtmlContent, ImageContent, VideoContent, type Content } from "@pixeleafjs/core";

/**
 * One Classic slide. A video type or nonempty video URL wins, using video then src.
 * Otherwise an HTML type or defined html value selects plain text or a supplied node.
 * Remaining items use src as an image. An explicit image type does not override other sources.
 */
export interface ClassicItemData {
  /** Stable item identity. Defaults to the zero-based index. */
  id?: string | number;
  /** URL of the original media file. */
  src?: string;
  /** Responsive source candidates with descriptors. */
  srcset?: string;
  /** Expected image width for source selection. */
  sizes?: string;
  /** Preview URL. */
  placeholderSrc?: string;
  /** Intrinsic width in pixels. Supply with height. */
  width?: number;
  /** Intrinsic height in pixels. Supply with width. */
  height?: number;
  /** Text alternative describing the media. */
  alt?: string;
  /** Plain text or a DOM node for an HTML slide. */
  html?: string | Node;
  /** Video source URL. */
  video?: string;
  /** Hint for choosing content. A nonempty video URL wins, followed by HTML when defined. */
  type?: "image" | "html" | "video";
  /** Caption for the UI. */
  caption?: string;
  /** Additional information and an optional share URL. */
  details?: SlideDetails;
  /** Thumbnail wrapper for the transition. */
  element?: HTMLElement;
}

/** Open a collection with the built-in controls. */
export interface ClassicOptions {
  /** Slides in display order. */
  items: readonly ClassicItemData[];
  /** Zero-based opening position. Defaults to 0. */
  initialIndex?: number;
  /** Wrap navigation at collection boundaries. Defaults to true. */
  loop?: boolean;
  /** Configure built-in UI actions and borrowed controls. */
  controls?: Pick<
    ClassicUIOptions,
    | "information"
    | "icons"
    | "fullscreen"
    | "labels"
    | "actions"
    | "autoplay"
    | "thumbnails"
    | "numericCountdown"
    | "progressBar"
  >;
  /** Choose how wheel input is interpreted. Defaults to auto. */
  wheelMode?: "auto" | "zoom" | "pan";
  /** Allow a vertical drag to request closing in a horizontal lightbox. Defaults to true. */
  closeOnVerticalDrag?: boolean;
  /** Allow a pinch below fit to request closing. Defaults to true. */
  pinchToClose?: boolean;
}

export function createContent(item: ClassicItemData): Content {
  const { width, height } = item;
  const media = {
    ...(width === undefined ? {} : { width }),
    ...(height === undefined ? {} : { height }),
    ...(item.alt === undefined ? {} : { alt: item.alt }),
  };
  if (item.type === "video" || item.video) {
    return new VideoContent({ ...media, src: item.video ?? item.src ?? "" });
  }
  if (item.type === "html" || item.html !== undefined) {
    return new HtmlContent(item.html ?? "");
  }
  return new ImageContent({
    ...media,
    src: item.src ?? "",
    ...(item.srcset === undefined ? {} : { srcset: item.srcset }),
    ...(item.sizes === undefined ? {} : { sizes: item.sizes }),
    ...(item.placeholderSrc === undefined ? {} : { placeholderSrc: item.placeholderSrc }),
  });
}

export function slideDetails(item: ClassicItemData | undefined): SlideDetails {
  const details = item?.details ?? {};
  if (!item?.width || !item.height) return details;
  return {
    ...details,
    metadata: {
      Dimensions: String(item.width) + " × " + String(item.height) + " px",
      ...details.metadata,
    },
  };
}
