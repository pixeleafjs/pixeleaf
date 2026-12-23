import type { ResourceScope } from "@pixeleafjs/core";
import { icon } from "./icons.js";

/** One transient panel per UI. Content and listeners survive repeated openings. */
export class Panels {
  /** Movable panel root. Append it to the layout before toggling. */
  readonly element = document.createElement("div");
  readonly #body = document.createElement("div");
  readonly #close = document.createElement("button");
  #trigger: HTMLButtonElement | undefined;

  /** Bind dismissal, focus and keyboard handling until the supplied scope ends. */
  constructor(scope: ResourceScope, root: HTMLElement, renderIcon: typeof icon = icon) {
    this.element.hidden = true;
    this.element.className = "pl-ui__panel";
    this.element.dataset.pixeleafGesture = "none";
    const close = this.#close;
    close.type = "button";
    close.setAttribute("aria-label", "Dismiss panel");
    close.append(renderIcon("close"));
    this.element.append(close, this.#body);
    scope.listen(close, "click", () => this.hide());
    scope.listen(root, "keydown", (event) => {
      if (event instanceof KeyboardEvent && event.key === "Escape" && this.#trigger) {
        event.preventDefault();
        event.stopPropagation();
        this.hide();
      }
    });
    scope.listen(this.element, "keydown", (event) => this.#navigate(event));
    scope.listen(root.ownerDocument, "focusin", (event) => {
      if (
        this.#trigger &&
        event.target instanceof Node &&
        !this.element.contains(event.target) &&
        !this.#trigger.contains(event.target)
      )
        this.hide(false);
    });
    scope.listen(
      root.ownerDocument,
      "pointerdown",
      (event) => {
        const target = event.target;
        if (
          target instanceof Node &&
          !this.element.contains(target) &&
          !this.#trigger?.contains(target)
        ) {
          this.hide(false);
        }
      },
      { capture: true },
    );
    scope.add(() => {
      this.hide(false);
      this.element.remove();
    });
  }

  #navigate(event: Event) {
    if (!(event instanceof KeyboardEvent) || this.element.dataset.panel !== "more") return;
    const actions = [
      ...this.#body.querySelectorAll<HTMLButtonElement>("button:enabled:not([hidden])"),
    ];
    if (!actions.length || event.defaultPrevented || event.isComposing) return;
    const at = actions.findIndex((button) => button === event.target);
    if (at < 0 && event.target !== this.#close) return;
    let index;
    switch (event.key) {
      case "ArrowUp":
        index = (at + actions.length - 1) % actions.length;
        break;
      case "ArrowDown":
        index = (at + 1) % actions.length;
        break;
      case "Home":
        index = 0;
        break;
      case "End":
        index = actions.length - 1;
        break;
      default:
        return;
    }
    event.preventDefault();
    actions[index]?.focus();
  }
  /**
   * Move content into the panel and focus the selected control. Reusing the active trigger
   * closes it.
   */
  toggle(trigger: HTMLButtonElement, name: string, content: HTMLElement): void {
    const active = this.#trigger === trigger;
    this.hide(false);
    if (active) return;
    this.#trigger = trigger;
    trigger.setAttribute("aria-expanded", "true");
    this.element.dataset.panel = name;
    this.#body.replaceChildren(content);
    this.element.hidden = false;
    const selected = content.querySelector<HTMLElement>('[aria-current="true"]');
    const target =
      selected ??
      content.querySelector<HTMLButtonElement>("button:enabled:not([hidden])") ??
      this.#close;
    target.focus({ preventScroll: true });
    if (selected)
      content.scrollLeft = selected.offsetLeft - (content.clientWidth - selected.clientWidth) / 2;
  }

  /** Dismiss active content and return focus to the trigger unless restore is false. */
  hide(restore = true): void {
    const trigger = this.#trigger;
    if (!trigger) return;
    this.#trigger = undefined;
    this.element.hidden = true;
    this.#body.replaceChildren();
    trigger.setAttribute("aria-expanded", "false");
    if (restore) trigger.focus({ preventScroll: true });
  }
}

/** Share a link through the browser or open a selectable URL in the supplied panel. */
export async function shareLink(
  url: URL,
  button: HTMLButtonElement,
  panels: Panels,
  signal: AbortSignal,
): Promise<void> {
  if (typeof navigator.share === "function") {
    try {
      await navigator.share({ url: url.href });
      return;
    } catch (error) {
      if (error instanceof DOMException && error.name === "AbortError") return;
    }
  }
  if (signal.aborted) return;
  const content = document.createElement("div");
  const input = document.createElement("input");
  input.readOnly = true;
  input.value = url.href;
  input.setAttribute("aria-label", "Share link");
  content.append(input);
  if (typeof navigator.clipboard !== "undefined") {
    const copy = document.createElement("button");
    copy.type = "button";
    copy.textContent = "Copy link";
    let latest = 0;
    copy.onclick = async () => {
      const request = ++latest;
      const current = () =>
        !signal.aborted && request === latest && panels.element.contains(content);
      try {
        await navigator.clipboard.writeText(url.href);
        if (current()) copy.textContent = "Copied";
      } catch {
        if (current() && input.isConnected) input.select();
      }
    };
    content.append(copy);
  }
  panels.toggle(button, "share", content);
  if (input.isConnected) input.select();
}
