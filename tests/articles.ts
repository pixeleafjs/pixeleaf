import type * as Core from "@pixeleafjs/core";
import type * as PageViewModule from "@pixeleafjs/page-view";
import type * as Zoom from "@pixeleafjs/zoom-view";
import { resolve } from "node:path";
import type { Locator, Page } from "@playwright/test";

export async function mountArticles(page: Page): Promise<Locator> {
  await page.goto("/");
  await page.evaluate(
    async ([core, pages, zoom]) => {
      const { HtmlContent } = (await import(core)) as typeof Core;
      const { PageView } = (await import(pages)) as typeof PageViewModule;
      const { ZoomView } = (await import(zoom)) as typeof Zoom;
      const viewportElement = document.createElement("div");
      viewportElement.id = "articles";
      viewportElement.style.cssText =
        "position:fixed;inset:0 auto auto 0;width:360px;height:260px;z-index:9999;background:white";
      document.body.append(viewportElement);
      const gallery = new PageView({
        viewportElement,
        slideCount: 2,
        preload: 0,
        slideRenderer: () =>
          new ZoomView({
            content: new HtmlContent(() => {
              const article = document.createElement("article");
              article.style.cssText = "height:220px;overflow-y:auto";
              const text = document.createElement("p");
              text.textContent = "A selectable paragraph in a scrollable article";
              const button = document.createElement("button");
              button.textContent = "Press";
              button.onclick = () => {
                button.textContent = "Pressed";
              };
              const editor = document.createElement("div");
              editor.contentEditable = "true";
              editor.textContent = "Editable";
              const footer = document.createElement("footer");
              footer.dataset.pixeleafGesture = "none";
              footer.style.height = "500px";
              article.append(text, button, editor, footer);
              return article;
            }),
          }),
      });
      viewportElement.addEventListener("dispose", () => gallery.destroy(), { once: true });
    },
    ["core", "page-view", "zoom-view"].map(
      (name) => "/@fs/" + resolve("packages", name, "src/index.ts").replaceAll("\\", "/"),
    ) as [string, string, string],
  );
  return page.locator("#articles");
}
