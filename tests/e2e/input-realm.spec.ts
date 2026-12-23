import type * as Gestures from "@pixeleafjs/gestures";
import type * as Pages from "@pixeleafjs/page-view";
import { expect, test } from "@playwright/test";

test("input from a borrowed frame keeps its native controls and reaches the gallery", async ({
  page,
}) => {
  await page.goto("/");
  const result = await page.evaluate(async () => {
    const gesturesPath = "/@id/@pixeleafjs/gestures";
    const pagesPath = "/@id/@pixeleafjs/page-view";
    const { GestureController } = (await import(gesturesPath)) as typeof Gestures;
    const { PageView } = (await import(pagesPath)) as typeof Pages;
    const frame = document.createElement("iframe");
    document.body.append(frame);
    const child = frame.contentDocument?.defaultView;
    if (!child) throw Error("Frame missing");
    const surface = child.document.createElement("div");
    child.document.body.append(surface);
    const view = new PageView({
      viewportElement: surface,
      slideCount: 2,
      slideRenderer: () => document.createElement("div"),
    });
    const gestures = new GestureController(surface, { policy: "cooperative" });
    const calls: string[] = [];
    gestures.on("pointerdown", () => calls.push("pointer"));
    gestures.on("wheel", () => calls.push("wheel"));
    view.on("navigationstart", () => calls.push("next"));
    const field = child.document.createElement("input");
    surface.append(field);
    for (const node of [field, surface]) {
      node.dispatchEvent(
        new child.PointerEvent("pointerdown", {
          bubbles: true,
          pointerType: "touch",
          pointerId: 1,
        }),
      );
      node.dispatchEvent(
        new child.PointerEvent("pointercancel", {
          bubbles: true,
          pointerType: "touch",
          pointerId: 1,
        }),
      );
      node.dispatchEvent(
        new child.WheelEvent("wheel", { bubbles: true, deltaY: 10, cancelable: true }),
      );
      node.dispatchEvent(
        new child.KeyboardEvent("keydown", { bubbles: true, key: "ArrowRight", cancelable: true }),
      );
      if (node === field) calls.push("end native input");
    }
    gestures.destroy();
    view.destroy();
    frame.remove();
    return calls;
  });
  expect(result).toEqual(["end native input", "pointer", "wheel", "next"]);
});
