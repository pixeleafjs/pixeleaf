import { it, expect, vi } from "vitest";
import { createNewsGallery } from "@pixeleafjs/preset-news";
it("binds a fresh caption, credit and headline per visit", async () => {
  const container = document.createElement("section");
  document.body.append(container);
  const gallery = createNewsGallery({
    container,
    mode: "lightbox",
    headline: "Report",
    parameter: false,
    items: [{ id: "a", src: "data:,", width: 20, height: 30, caption: "Scene", credit: "Ada" }],
  });
  for (let i = 0; i < 2; i++) {
    await gallery.open();
    await vi.waitFor(() =>
      expect(document.querySelector(".pl-news-caption")?.textContent).toBe("ScenePhotograph: Ada"),
    );
    expect(document.querySelector(".pl-news-headline")?.textContent).toBe("Report");
    await gallery.close();
    expect(document.querySelector(".pl-news-viewer")).toBeNull();
  }
  gallery.destroy();
  container.remove();
});
