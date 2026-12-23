import type { ResourceScope, SlideId } from "@pixeleafjs/core";
import type { PageView } from "@pixeleafjs/page-view";
import { icon } from "./icons.js";

/** Describe the selected slide for the information panel. */
export interface SlideDetails {
  /** Short category above the title. */
  category?: string;
  /** Defaults to the text of the rendered caption. */
  title?: string;
  /** Label/value pairs, rendered as plain text in insertion order. */
  metadata?: Readonly<Record<string, string>>;
  /** Full text with paragraph breaks. */
  description?: string;
  /** Only explicitly supplied HTTP(S) links can be shared. */
  shareUrl?: URL;
  /** Set false for native media wrapped by a zoom-capable surface. */
  zoom?: boolean;
}

/** A persistent, non-modal region. Paging changes the body without moving focus. */
export class InformationPanel {
  /** Root element used by InformationPanel for layout and input. */
  readonly element = document.createElement("div");
  readonly #body = document.createElement("div");
  readonly #close = document.createElement("button");
  readonly #expand = document.createElement("button");
  readonly #trigger: HTMLButtonElement | null;
  readonly #gallery: PageView;
  #slideId: SlideId | undefined;
  #scrollTop = 0;
  #opener: HTMLButtonElement | undefined;

  /** Pass null for a contextual action. Call toggle with the persistent button that should regain focus. */
  constructor(
    scope: ResourceScope,
    root: HTMLElement,
    trigger: HTMLButtonElement | null,
    gallery: PageView,
    renderIcon: typeof icon = icon,
  ) {
    this.#trigger = trigger;
    this.#gallery = gallery;
    trigger?.setAttribute("aria-expanded", "false");
    const panel = this.element;
    scope.add(() => {
      this.hide(false);
      panel.remove();
    });
    panel.className = "pl-ui__information";
    panel.dataset.pixeleafGesture = "none";
    panel.setAttribute("role", "group");
    panel.setAttribute("aria-label", "Information");
    panel.hidden = true;
    const head = document.createElement("div");
    head.className = "pl-ui__handle";
    const label = document.createElement("span");
    label.textContent = "Information";
    this.#close.type = this.#expand.type = "button";
    this.#close.setAttribute("aria-label", "Close information");
    this.#close.append(renderIcon("close"));
    this.#expand.className = "pl-ui__expand";
    this.#expand.append(renderIcon("previous"));
    this.#resize(false);
    this.#body.className = "pl-ui__description";
    this.#body.tabIndex = 0;
    this.#body.setAttribute("aria-live", "polite");
    head.append(label, this.#expand, this.#close);
    panel.append(head, this.#body);
    if (trigger) scope.listen(trigger, "click", () => this.toggle(trigger));
    scope.listen(this.#close, "click", () => this.hide());
    scope.listen(this.#expand, "click", () => this.#resize(panel.dataset.expanded !== "true"));
    scope.listen(root, "focusin", (event) => {
      if (panel.hidden || !(event.target instanceof HTMLElement) || panel.contains(event.target))
        return;
      // A bottom sheet must not cover the next keyboard target.
      if (
        this.#expand.offsetWidth &&
        event.target.getBoundingClientRect().top >= panel.getBoundingClientRect().top
      )
        this.hide(false);
    });
    this.#bindKeys(scope, root);
    this.#bindDrag(scope, head);
  }

  #bindKeys(scope: ResourceScope, root: HTMLElement) {
    const panel = this.element;
    scope.listen(root, "keydown", (event) => {
      if (panel.hidden || !(event instanceof KeyboardEvent) || event.defaultPrevented) return;
      if (event.key === "Escape") {
        event.preventDefault();
        this.hide();
      } else if (
        (event.target === this.#close ||
          event.target === this.#expand ||
          event.target === this.#body) &&
        !event.isComposing &&
        (event.key === "ArrowLeft" || event.key === "ArrowRight") &&
        !event.altKey &&
        !event.ctrlKey &&
        !event.metaKey &&
        !event.shiftKey
      ) {
        if (
          !this.#gallery.element.dispatchEvent(
            new KeyboardEvent("keydown", { key: event.key, cancelable: true, bubbles: true }),
          )
        )
          event.preventDefault();
      }
    });
  }
  #bindDrag(scope: ResourceScope, head: HTMLElement) {
    const panel = this.element;
    // Signed displacement from pointerdown in CSS pixels. Positive is downward.
    const dismissDistance = 48;
    const expandDistance = -32;
    const upperTravelLimit = -12;
    let drag: PointerEvent | undefined;
    scope.listen(head, "pointerdown", (event) => {
      if (
        !(event instanceof PointerEvent) ||
        !event.isPrimary ||
        event.button !== 0 ||
        this.#expand.offsetWidth === 0 ||
        (event.target instanceof Element && event.target.closest("button"))
      )
        return;
      event.preventDefault();
      head.setPointerCapture(event.pointerId);
      drag = event;
    });
    scope.listen(head, "pointermove", (event) => {
      if (!(event instanceof PointerEvent) || drag?.pointerId !== event.pointerId) return;
      panel.style.translate = `0 ${Math.max(upperTravelLimit, event.clientY - drag.clientY)}px`;
    });
    scope.listen(head, "pointerup", (event) => {
      if (!(event instanceof PointerEvent) || drag?.pointerId !== event.pointerId) return;
      const distance = event.clientY - drag.clientY;
      if (distance > dismissDistance) this.hide();
      if (distance < expandDistance) this.#resize(true);
    });
    scope.listen(head, "lostpointercapture", () => {
      drag = undefined;
      panel.style.removeProperty("translate");
    });
  }
  /** Whether compact bottom-sheet presentation is active. */
  get isSheet(): boolean {
    return !this.element.hidden && this.#expand.offsetWidth > 0;
  }

  /** Move keyboard focus to the close control. */
  focusClose(): void {
    this.#close.focus({ preventScroll: true });
  }

  /** Show or dismiss the panel using the supplied trigger. */
  toggle(opener: HTMLButtonElement): void {
    if (!this.element.hidden) {
      this.hide();
      return;
    }
    this.#opener = opener;
    this.element.hidden = false;
    this.#trigger?.setAttribute("aria-expanded", "true");
    this.focusClose();
  }

  /** Render optional rich rows before plain user metadata. Supplied nodes are moved into the panel. */
  update(
    details: SlideDetails,
    caption: string,
    rows: readonly {
      /** Plain text heading for this technical detail. */
      label: string;
      /** Plain text or a node moved into the panel on update. */
      value: string | HTMLElement;
    }[] = [],
  ): void {
    const body = this.#body;
    // Resizing can republish the same selection, first with empty slots and then with text.
    const id = this.#gallery.currSlide?.id;
    if (this.#slideId !== id || this.element.hidden) this.#scrollTop = 0;
    else if (body.childElementCount) this.#scrollTop = body.scrollTop;
    this.#slideId = id;
    body.replaceChildren();
    const add = (name: string, text?: string): void => {
      if (!text?.trim()) return;
      const part = document.createElement("div");
      part.className = "pl-ui__" + name;
      part.dir = "auto";
      part.textContent = text;
      body.append(part);
    };
    add("category", details.category);
    add("heading", details.title ?? caption);
    add("prose", details.description);
    const list = document.createElement("dl");
    const row = (name: string, value: string | HTMLElement) => {
      if (!name.trim() || (typeof value === "string" && !value.trim())) return;
      const key = document.createElement("dt");
      key.textContent = name;
      const text = document.createElement("dd");
      key.dir = text.dir = "auto";
      text.append(value);
      list.append(key, text);
    };
    for (const entry of rows) row(entry.label, entry.value);
    for (const [name, value] of Object.entries(details.metadata ?? {})) row(name, value);
    if (list.childElementCount) body.append(list);
    if (this.#trigger) this.#trigger.hidden = !body.childElementCount;
    if (body.childElementCount) body.scrollTop = this.#scrollTop;
  }

  /** Dismiss and optionally return focus to the opener. */
  hide(restore = true): void {
    if (this.element.hidden) return;
    this.element.hidden = true;
    this.#resize(false);
    this.#trigger?.setAttribute("aria-expanded", "false");
    const target = this.#opener?.isConnected ? this.#opener : this.#trigger;
    this.#opener = undefined;
    if (restore) target?.focus({ preventScroll: true });
  }
  #resize(expand: boolean): void {
    this.element.dataset.expanded = String(expand);
    this.#expand.setAttribute("aria-label", expand ? "Collapse information" : "Expand information");
  }
}
