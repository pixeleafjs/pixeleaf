import { afterEach, expect, it, vi } from "vitest";
import { ResourceScope } from "@pixeleafjs/core";
import { PageView } from "@pixeleafjs/page-view";
import { InformationPanel, ActionPanel, shareLink } from "@pixeleafjs/ui";
afterEach(() => {
  vi.unstubAllGlobals();
  document.body.replaceChildren();
});
it("does not commit a finished copy to dismissed share content", async () => {
  const scope = new ResourceScope();
  const panels = new ActionPanel(scope, document.body);
  const trigger = document.createElement("button");
  document.body.append(trigger, panels.element);
  vi.stubGlobal("navigator", { clipboard: { writeText: () => Promise.resolve() } });
  await shareLink(new URL("https://example.org"), trigger, panels, scope.signal);
  const copy = panels.element.querySelector("input + button");
  if (!(copy instanceof HTMLButtonElement)) throw Error("Missing copy");
  expect(copy.textContent).toBe("Copy link");
  copy.click();
  panels.hide();
  await Promise.resolve();
  expect(copy.textContent).toBe("Copy link");
  expect(document.activeElement).toBe(trigger);
  scope.dispose();
  expect(panels.element.isConnected).toBe(false);
});

it("requires a drag beyond the sheet thresholds and clears translation on capture loss", () => {
  const scope = new ResourceScope();
  const root = document.createElement("section");
  const button = document.createElement("button");
  document.body.append(root);
  const gallery = new PageView({
    viewportElement: document.createElement("div"),
    slideCount: 0,
    slideRenderer: () => document.createElement("div"),
  });
  const panel = new InformationPanel(scope, root, button, gallery);
  root.append(button, panel.element);
  panel.toggle(button);
  const head = panel.element.querySelector<HTMLElement>(".pl-ui__handle");
  const expand = panel.element.querySelector<HTMLElement>(".pl-ui__expand");
  if (!head || !expand) throw Error("Sheet controls missing");
  Object.defineProperty(expand, "offsetWidth", { value: 44 });
  Object.defineProperty(head, "setPointerCapture", { value: vi.fn() });
  function send(type: string, y: number) {
    head?.dispatchEvent(new PointerEvent(type, { pointerId: 1, isPrimary: true, clientY: y }));
  }
  function drag(delta: number) {
    send("pointerdown", 100);
    send("pointermove", 100 + delta);
    send("pointerup", 100 + delta);
    send("lostpointercapture", 100 + delta);
  }
  drag(-32);
  expect(panel.element.dataset.expanded).not.toBe("true");
  drag(-33);
  expect(panel.element.dataset.expanded).toBe("true");
  drag(48);
  expect(panel.element.hidden).toBe(false);
  expect(panel.element.style.translate).toBe("");
  drag(49);
  expect(panel.element.hidden).toBe(true);
  expect(document.activeElement).toBe(button);
  scope.dispose();
  gallery.destroy();
});
