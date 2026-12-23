import type { Point, Size } from "@pixeleafjs/core";
import {
  calculatePanBounds,
  calculateZoomLevels,
  clamp,
  type ZoomLevels,
} from "@pixeleafjs/gestures";
import type { Rotation, ZoomState, ZoomViewOptions } from "./zoom-view.js";

type Limits = Pick<ZoomViewOptions, "minZoomLevel" | "maxZoomLevel" | "allowZoomOutToOriginal">;

export function zoomLimits(levels: ZoomLevels, options: Limits): { min: number; max: number } {
  const min =
    options.minZoomLevel ?? (options.allowZoomOutToOriginal ? Math.min(1, levels.fit) : levels.fit);
  const max = options.maxZoomLevel ?? Math.max(1, levels.fit * 4);
  return { min, max: Math.max(min, max) };
}

export function resolveZoom(
  mode: ZoomViewOptions["initialZoom"],
  fallback: number,
  levels: ZoomLevels,
  options: Limits,
): number {
  const { min, max } = zoomLimits(levels, options);
  const value = typeof mode === "number" ? mode : mode ? levels[mode] : fallback;
  return clamp(value, min, max);
}

export function rotatedSize(size: Size, rotation: Rotation): Size {
  return rotation === 90 || rotation === 270
    ? { width: size.height, height: size.width }
    : { ...size };
}

function rotatePoint(point: Point, rotation: Rotation): Point {
  if (rotation === 90) return { x: -point.y, y: point.x };
  if (rotation === 180) return { x: -point.x, y: -point.y };
  if (rotation === 270) return { x: point.y, y: -point.x };
  return { ...point };
}

function inverseRotation(rotation: Rotation): Rotation {
  if (rotation === 90) return 270;
  if (rotation === 270) return 90;
  return rotation;
}

export function contentToViewport(
  point: Point,
  state: ZoomState,
  contentSize: Size,
  viewport: Size,
): Point {
  const center = { x: contentSize.width / 2, y: contentSize.height / 2 };
  const offset = rotatePoint(
    {
      x: (point.x - center.x) * state.zoom,
      y: (point.y - center.y) * state.zoom,
    },
    state.rotation,
  );
  return {
    x: viewport.width / 2 + state.pan.x + offset.x,
    y: viewport.height / 2 + state.pan.y + offset.y,
  };
}

export function viewportToContent(
  point: Point,
  state: ZoomState,
  contentSize: Size,
  viewport: Size,
): Point {
  const offset = rotatePoint(
    {
      x: (point.x - viewport.width / 2 - state.pan.x) / state.zoom,
      y: (point.y - viewport.height / 2 - state.pan.y) / state.zoom,
    },
    inverseRotation(state.rotation),
  );
  return { x: contentSize.width / 2 + offset.x, y: contentSize.height / 2 + offset.y };
}

interface GeometryInput {
  previous: ZoomState;
  previousViewport: Size;
  previousContentSize: Size;
  contentSize: Size;
  viewport: Size;
  rotation: Rotation;
  preserveUserView: boolean;
  preserveAbsoluteZoom: boolean;
  options: Limits & Pick<ZoomViewOptions, "initialZoom">;
}

/** Preserve a relative focal point through changes in content and viewport geometry. */
export function recalculateGeometry(input: GeometryInput): ZoomState {
  const {
    previous,
    previousViewport,
    previousContentSize,
    contentSize,
    viewport,
    rotation,
    preserveUserView,
    preserveAbsoluteZoom,
    options,
  } = input;
  const previousFocalPoint = preserveUserView
    ? viewportToContent(
        { x: previousViewport.width / 2, y: previousViewport.height / 2 },
        previous,
        previousContentSize,
        previousViewport,
      )
    : undefined;
  const focalRatio = previousFocalPoint
    ? {
        x: previousFocalPoint.x / previousContentSize.width,
        y: previousFocalPoint.y / previousContentSize.height,
      }
    : undefined;
  const geometrySize = rotatedSize(contentSize, rotation);
  const levels = calculateZoomLevels(geometrySize, viewport);
  const relativeZoom = previous.levels.fit > 0 ? previous.zoom / previous.levels.fit : 1;
  const { min, max } = zoomLimits(levels, options);
  const zoom = preserveUserView
    ? clamp(preserveAbsoluteZoom ? previous.zoom : levels.fit * relativeZoom, min, max)
    : resolveZoom(options.initialZoom, levels.fit, levels, options);
  const bounds = calculatePanBounds(geometrySize, viewport, zoom);
  let pan = { x: 0, y: 0 };
  if (focalRatio) {
    const focalPoint = {
      x: focalRatio.x * contentSize.width,
      y: focalRatio.y * contentSize.height,
    };
    const contentCenter = { x: contentSize.width / 2, y: contentSize.height / 2 };
    const offset = rotatePoint(
      {
        x: (focalPoint.x - contentCenter.x) * zoom,
        y: (focalPoint.y - contentCenter.y) * zoom,
      },
      rotation,
    );
    pan = {
      x: clamp(-offset.x, bounds.min.x, bounds.max.x),
      y: clamp(-offset.y, bounds.min.y, bounds.max.y),
    };
  }
  return { zoom, pan, rotation, levels, bounds, interacting: previous.interacting };
}
