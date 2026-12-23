import type { ImageData, ResourceScope, Plugin } from "@pixeleafjs/core";
import type { GalleryDialog } from "@pixeleafjs/dialog";
import type { PageView } from "@pixeleafjs/page-view";
import type { Autoplay } from "@pixeleafjs/autoplay";
import type { IconName } from "@pixeleafjs/ui";
import type { PresetControls } from "./controls.js";

/** One original photograph and optional descriptive data. */
export interface PresetPhoto extends ImageData {
  /** Stable slide identifier. */
  id: string;
  /** Positive original image width in pixels. */
  width: number;
  /** Positive original image height in pixels. */
  height: number;
  /** Photo title. */
  title?: string;
  /** Article paragraphs or information panel text. */
  description?: string;
  /** Information panel category. */
  category?: string;
  /** Location or secondary title. */
  place?: string;
  /** Additional labels and values. */
  metadata?: Readonly<Record<string, string>>;
  /** Caption for the photo essay. */
  caption?: string;
  /** Photographer and attribution text. */
  credit?: string;
}
/** Common inputs for a photographic preset. */
export interface PresetSettings {
  /** Host for the rendered content. */
  container: string | HTMLElement;
  /**
   * Ordered photos with stable IDs, sources and original dimensions. Omit to read links. With
   * supplied items, match links by data-photo or data-id, then by a unique URL only when no ID
   * is present.
   */
  items?: readonly PresetPhoto[];
  /** Use inline, lightbox or both. The default synchronizes both views. */
  mode?: "inline" | "lightbox" | "both";
  /** Zero-based start. Defaults to a matched current link or the first photo. */
  initialIndex?: number;
  /** Gallery and dialog name. Defaults to Photo gallery unless the preset supplies one. */
  ariaLabel?: string;
  /** Wrap around collection ends. Defaults to true except in Product. */
  loop?: boolean;
  /** Positive slideshow interval in milliseconds. Defaults to 5000. */
  interval?: number;
  /** Enable gallery arrow keys. Defaults to true. */
  keyboard?: boolean;
  /** Enable touch gestures. Defaults to true. */
  gestures?: boolean;
  /** Offer native fullscreen when available. Defaults to true. */
  fullscreen?: boolean;
  /** Show the share action. Defaults to true. */
  share?: boolean;
  /** Override SVG paths by name in a 24 × 24 viewBox. */
  icons?: Partial<Record<IconName, string>>;
  /** Use right-to-left layout. Defaults to the computed host direction. */
  rtl?: boolean;
}
/**
 * One controller across collection changes. setItems preserves the selected ID where
 * possible. All destroy listeners run once before the first teardown failure is rethrown.
 */
export interface PresetGallery {
  /** Selected zero-based position or minus one for an empty collection. */
  readonly index: number;
  /** Whether the dialog is open or opening. */
  readonly isOpen: boolean;
  /**
   * Request the zero-based destination. Return whether navigation was accepted, before visual
   * settlement.
   */
  goTo(index: number): boolean;
  /**
   * Request the following slide. Return whether navigation was accepted, before visual
   * settlement.
   */
  next(): boolean;
  /**
   * Request the preceding slide. Return whether navigation was accepted, before visual
   * settlement.
   */
  prev(): boolean;
  /** Open or retarget the modal. Inline-only and empty galleries ignore this request. */
  open(index?: number, trigger?: HTMLElement): Promise<void>;
  /** Close the current session. */
  close(): Promise<void>;
  /** Start playback. */
  play(): void;
  /** Pause playback and retain elapsed time. */
  pause(): void;
  /**
   * Validate before replacing sessions. Preserve the selected ID where possible. A newer valid
   * nested call wins.
   * @throws TypeError for invalid dimensions, sources or duplicate IDs.
   */
  setItems(items: readonly PresetPhoto[]): void;
  /**
   * Subscribe synchronously and return a disposer. A destroyed gallery accepts no new
   * listeners.
   */
  on(
    event: "change" | "open" | "close" | "destroy",
    listener: (event: {
      /** Zero-based position in the current collection. */
      index: number;
    }) => void,
  ): () => void;
  /** Destroy both sessions, release link handlers and restore original inline children. */
  destroy(): void;
}
/** Resources for one inline or modal layout. Register teardown with scope during build. */
export interface PresetSession {
  /** Register cleanup for this session. */
  scope: ResourceScope;
  /** Root for the controls and viewport of this specific session. */
  host: HTMLElement;
  /** Mount this PageView viewport in the photo area. */
  frame: HTMLDivElement;
  /** Preview image references by stable photo ID for dialog transitions. */
  previews?: Map<string, HTMLImageElement>;
  /** Opener used to restore focus on a history visit. */
  openButton?: HTMLButtonElement;
  /** Thumbnail controls managed by ThumbnailPlugin. */
  strip: HTMLDivElement;
  /** Autoplay plugin for this view. */
  player: Autoplay;
  /** PageView owns slide navigation, rendering and caching. */
  gallery: PageView;
  /** Native dialog integration. */
  dialog: GalleryDialog | undefined;
  /** Validated collection for this session. Replacement creates a new session. */
  items: readonly PresetPhoto[];
  /** Read the photo at a valid zero-based index. */
  photo(index: number): PresetPhoto;
  /** Session-local control factories and bindings that share the selected icon set. */
  ui: PresetControls;
  /** Open the corresponding dialog with this focus return target. */
  launch: ((trigger: HTMLElement) => void) | undefined;
}
/** History ownership for a single modal opening. */
export interface Visit {
  /** Plugin installed on this visit's PageView. */
  plugin: Plugin<PageView>;
  /** End this visit once after close, destruction or setup failure. */
  finish(reason: string): void;
  /** Build the share URL for a zero-based photo index. */
  link(index: number): URL;
}
/** Mount the provided frame and controls for each inline or dialog session. */
export interface PresetLayout {
  /** Enhance the first figure in an article, preserving the surrounding story. */
  figure?: boolean;
  /** Use cover geometry for the inline preview and enable tap to open. */
  crop?: boolean;
  /** Use the mouse wheel to zoom directly inside the lightbox. */
  wheelZoom?: boolean;
  /** Connect the frame and install controls before the first measurement. */
  build(session: PresetSession, visit?: Visit): void;
  /** Attach a visit-specific plugin and supply link and cleanup functions. */
  visit?(items: readonly PresetPhoto[], index: number, restore: boolean): Visit;
  /** Bind the visit lifecycle to the current collection and release it through the scope. */
  restore?(
    items: readonly PresetPhoto[],
    scope: ResourceScope,
    select: (index: number) => void,
  ): void;
}
