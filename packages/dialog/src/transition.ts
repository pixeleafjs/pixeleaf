import type { ResourceScope } from "@pixeleafjs/core";

/** A centered, cover-cropped thumbnail and the active photograph, in CSS pixels. */
export interface TransitionImage {
  /** Preview image for the selected slide. */
  thumbnail?: HTMLImageElement | undefined;
  /** Rendered photograph, including any current zoom and pan. */
  image?: HTMLImageElement | undefined;
  /** Intrinsic size for a Fit opening before the original has mounted. */
  width?: number | undefined;
  /** Intrinsic height in pixels. Omit to use the natural height. */
  height?: number | undefined;
}

function projection(
  viewport: DOMRect,
  media: TransitionImage,
  opening: boolean,
  override?: DOMRect,
) {
  const { thumbnail, image } = media;
  if (!thumbnail?.isConnected || !thumbnail.naturalWidth) return;
  const target = override ?? thumbnail.getBoundingClientRect();
  if (
    !target.width ||
    !target.height ||
    target.right <= 0 ||
    target.bottom <= 0 ||
    target.left >= viewport.width ||
    target.top >= viewport.height
  )
    return;
  const intrinsicWidth = media.width ?? thumbnail.naturalWidth;
  const intrinsicHeight = media.height ?? thumbnail.naturalHeight;
  if (!intrinsicWidth || !intrinsicHeight) return;
  const fit = Math.min(viewport.width / intrinsicWidth, viewport.height / intrinsicHeight);
  const photo = opening
    ? new DOMRect(
        (viewport.width - intrinsicWidth * fit) / 2,
        (viewport.height - intrinsicHeight * fit) / 2,
        intrinsicWidth * fit,
        intrinsicHeight * fit,
      )
    : image?.getBoundingClientRect();
  if (!photo?.width || !photo.height) return;
  const frames = coverFrames(photo, target);
  const layer = document.createElement("img");
  layer.alt = "";
  layer.className = "pl-dialog__transition";
  layer.src = (!opening && image?.currentSrc) || thumbnail.currentSrc || thumbnail.src;
  Object.assign(layer.style, {
    left: `${photo.left}px`,
    top: `${photo.top}px`,
    width: `${photo.width}px`,
    height: `${photo.height}px`,
  });
  return {
    layer,
    frames,
  };
}

function coverFrames(photo: DOMRect, target: DOMRect): Keyframe[] {
  const scale = Math.max(target.width / photo.width, target.height / photo.height);
  const x = target.left + target.width / 2 - photo.left - photo.width / 2;
  const y = target.top + target.height / 2 - photo.top - photo.height / 2;
  const cropX = Math.max(0, (photo.width - target.width / scale) / 2);
  const cropY = Math.max(0, (photo.height - target.height / scale) / 2);
  return [
    {
      transform: `translate(${x}px,${y}px) scale(${scale})`,
      clipPath: `inset(${cropY}px ${cropX}px)`,
    },
    { transform: "none", clipPath: "inset(0px 0px)" },
  ];
}
/** Animate a temporary image without touching the gallery track or the ZoomView transform. */
export async function transition({
  scope,
  viewport,
  duration,
  opening,
  media,
  override,
}: {
  scope: ResourceScope;
  viewport: HTMLElement;
  duration: number;
  opening: boolean;
  media: TransitionImage | undefined;
  override: DOMRect | undefined;
}): Promise<void> {
  const dialog = viewport.parentElement;
  if (!dialog || typeof dialog.animate !== "function" || scope.disposed) return;
  const motion =
    duration && media && !document.fullscreenElement
      ? projection(viewport.getBoundingClientRect(), media, opening, override)
      : undefined;
  const run = async (target: HTMLElement, frames: Keyframe[]): Promise<void> => {
    const animation = target.animate(frames, {
      duration,
      fill: "both",
      direction: opening ? "normal" : "reverse",
      easing: "cubic-bezier(.22,.72,.24,1)",
    });
    scope.add(() => animation.cancel());
    try {
      await animation.finished;
    } catch (error) {
      if (!scope.disposed) throw error;
    }
  };
  if (!motion) return run(dialog, [{ opacity: 0 }, { opacity: 1 }]);
  dialog.append(motion.layer);
  scope.add(() => motion.layer.remove());
  await Promise.all([
    run(motion.layer, motion.frames),
    run(viewport, [{ opacity: 0 }, { opacity: 0, offset: 0.86 }, { opacity: 1 }]),
    run(dialog, [
      { backgroundColor: "transparent" },
      { backgroundColor: getComputedStyle(dialog).backgroundColor },
    ]),
  ]);
}
