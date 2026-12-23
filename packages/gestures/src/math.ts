import type { Point, Size } from "@pixeleafjs/core";

/** Minimum and maximum legal pan coordinates. */
export interface PanBounds {
  /** Lower bounds. */
  min: Point;
  /** Upper bounds. */
  max: Point;
}

/** Scales for containing the entire image, filling the viewport and original resolution. */
export interface ZoomLevels {
  /** Scale showing the entire image. */
  fit: number;
  /** Scale covering the viewport. */
  fill: number;
  /** Scale at original resolution. */
  original: number;
}

/** Limits a number to a closed interval. */
export function clamp(value: number, min: number, max: number): number {
  return Math.min(max, Math.max(min, value));
}

/** Returns the Euclidean distance between two points. */
export function distance(a: Point, b: Point): number {
  return Math.hypot(a.x - b.x, a.y - b.y);
}

/** Returns the center of two points. */
export function midpoint(a: Point, b: Point): Point {
  return { x: (a.x + b.x) / 2, y: (a.y + b.y) / 2 };
}

/** Return fit, fill and native scales. Nonpositive dimensions produce unit scales. */
export function calculateZoomLevels(content: Size, viewport: Size): ZoomLevels {
  if (content.width <= 0 || content.height <= 0 || viewport.width <= 0 || viewport.height <= 0) {
    return { fit: 1, fill: 1, original: 1 };
  }
  return {
    fit: Math.min(viewport.width / content.width, viewport.height / content.height),
    fill: Math.max(viewport.width / content.width, viewport.height / content.height),
    original: 1,
  };
}

/** Computes the legal pan range for a given scale. */
export function calculatePanBounds(content: Size, viewport: Size, zoom: number): PanBounds {
  const x = Math.max(0, (content.width * zoom - viewport.width) / 2);
  const y = Math.max(0, (content.height * zoom - viewport.height) / 2);
  return { min: { x: -x, y: -y }, max: { x, y } };
}

/** Keep in-range values unchanged and scale overshoot by friction, which defaults to 0.35. */
export function rubberBand(value: number, min: number, max: number, friction = 0.35): number {
  if (value < min) return min + (value - min) * friction;
  if (value > max) return max + (value - max) * friction;
  return value;
}

/**
 * Project travel from velocity using exponential decay. The default deceleration rate is
 * 0.995 per millisecond.
 */
export function project(velocity: number, decelerationRate = 0.995): number {
  return (velocity * decelerationRate) / (1 - decelerationRate);
}

/** Calculates the pan needed to keep the focus point steady through a zoom. */
export function zoomPointPan(
  pan: Point,
  oldZoom: number,
  newZoom: number,
  point: Point,
  viewport: Size,
): Point {
  const center = { x: viewport.width / 2, y: viewport.height / 2 };
  const ratio = newZoom / oldZoom;
  return {
    x: point.x - center.x - (point.x - center.x - pan.x) * ratio,
    y: point.y - center.y - (point.y - center.y - pan.y) * ratio,
  };
}
