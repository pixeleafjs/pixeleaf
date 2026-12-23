import type { ImageData } from "@pixeleafjs/core";
function dimension(value: string | undefined): number | undefined {
  const size = Number(value);
  return Number.isSafeInteger(size) && size > 0 ? size : undefined;
}

/** Read the resolved image URL and optional dimensions without changing the source anchor. */
export function readPhotoLink(element: HTMLAnchorElement): Omit<ImageData, "crossOrigin"> & {
  /** Original anchor used as the focus and transition origin. */
  element: HTMLAnchorElement;
  /** Explicit caption, falling back to the thumbnail alternative text. */
  caption?: string;
} {
  const image = element.querySelector("img");
  const width = dimension(element.dataset.pixeleafWidth);
  const height = dimension(element.dataset.pixeleafHeight);
  const srcset = element.dataset.pixeleafSrcset;
  const sizes = element.dataset.pixeleafSizes;
  const placeholderSrc = image?.currentSrc || image?.src;
  const alt = image?.alt;
  const caption = element.dataset.pixeleafCaption ?? image?.alt;
  return {
    src: element.href,
    ...(srcset ? { srcset } : {}),
    ...(sizes ? { sizes } : {}),
    ...(width === undefined ? {} : { width }),
    ...(height === undefined ? {} : { height }),
    ...(placeholderSrc === undefined ? {} : { placeholderSrc }),
    ...(alt === undefined ? {} : { alt }),
    ...(caption === undefined ? {} : { caption }),
    element,
  };
}

/** Check for an unmodified primary activation that has not been canceled. */
export function isPlainClick(event: Event): boolean {
  return (
    event instanceof MouseEvent &&
    !event.defaultPrevented &&
    event.button === 0 &&
    !event.ctrlKey &&
    !event.metaKey &&
    !event.altKey &&
    !event.shiftKey
  );
}

/** Test a photo link for an eligible protocol, target and download behavior. */
export function isPhotoLink(link: HTMLAnchorElement): boolean {
  return (
    !link.target && !link.hasAttribute("download") && ["http:", "https:"].includes(link.protocol)
  );
}
