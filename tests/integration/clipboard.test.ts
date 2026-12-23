import { afterEach, expect, it, vi } from "vitest";
import { createMinimalGallery } from "@pixeleafjs/preset-minimal";
afterEach(() => {
  vi.unstubAllGlobals();
  document.body.replaceChildren();
});
const photo = (id: string) => ({ id, src: id + ".jpg", width: 20, height: 30 });
for (const result of ["resolve", "reject"]) {
  it.each(["destroy", "replace", "same", "navigate", "copy", "current"])(
    "guards clipboard " + result + " on %s",
    async (action) => {
      const container = document.createElement("div");
      document.body.append(container);
      const gallery = createMinimalGallery({
        container,
        items: [photo("a"), photo("b")],
        mode: "inline",
      });
      let finish: (() => void) | undefined;
      const request = new Promise<void>((resolve, reject) => {
        finish = result === "resolve" ? resolve : () => reject(Error("denied"));
      });
      const writeText = vi
        .fn()
        .mockReturnValueOnce(request)
        .mockReturnValue(new Promise(() => undefined));
      vi.stubGlobal("navigator", { clipboard: { writeText } });
      const selector = 'button[aria-label="Copy image URL"]';
      await vi.waitFor(() => expect(container.querySelector(selector)).toBeTruthy());
      const button = container.querySelector<HTMLButtonElement>(selector);
      const row = button?.parentElement;
      if (!button || !row) throw Error("Missing clipboard action");
      button.click();
      if (action === "destroy") gallery.destroy();
      if (action === "replace") gallery.setItems([photo("other")]);
      if (action === "same") gallery.setItems([{ ...photo("a"), src: "new.jpg" }]);
      if (action === "navigate") gallery.next();
      if (action === "copy") button.click();
      expect(writeText).toHaveBeenCalledTimes(action === "copy" ? 2 : 1);
      if (!finish) throw Error("Missing request");
      finish();
      await Promise.resolve();
      expect(button.title).toBe(
        action === "current" && result === "resolve" ? "Copied" : "Copy image URL",
      );
      expect(Boolean(row.querySelector("input"))).toBe(action === "current" && result === "reject");
      gallery.destroy();
    },
  );
}
it("omits information and clipboard controls when disabled", async () => {
  const container = document.createElement("section");
  const gallery = createMinimalGallery({
    container,
    items: [photo("a")],
    mode: "inline",
    information: false,
  });
  await vi.waitFor(() => expect(container.querySelector("output")?.textContent).toContain("1"));
  expect(container.querySelector(".pl-photo-information, .pl-photo-source")).toBeNull();
  gallery.destroy();
});
