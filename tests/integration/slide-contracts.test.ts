import { afterEach, expect, it, vi } from "vitest";
import { Autoplay } from "@pixeleafjs/autoplay";
import { Store, VideoContent, type SlideEventSource, type ZoomControls } from "@pixeleafjs/core";
import { PageView, type SlideRenderable } from "@pixeleafjs/page-view";
import { ClassicUI } from "@pixeleafjs/preset-classic";
import { ZoomView } from "@pixeleafjs/zoom-view";

const galleries: PageView[] = [];

afterEach(() => {
  for (const gallery of galleries.splice(0)) gallery.destroy();
  document.body.replaceChildren();
});

async function create(content: SlideRenderable): Promise<PageView> {
  const viewportElement = document.createElement("div");
  document.body.append(viewportElement);
  const gallery = new PageView({
    slideCount: 2,
    preload: 0,
    viewportElement,
    transition: "instant",
    slideRenderer: () => content,
  });
  galleries.push(gallery);
  await new Promise<void>((resolve) => gallery.on("change", () => resolve()));
  return gallery;
}

it("ignores an unrelated state store on a custom slide", async () => {
  const content = Object.assign(document.createElement("div"), {
    zoom: 1,
    zoomTo: vi.fn(),
    reset: vi.fn(),
    state: new Store({ color: "red" }),
  });
  const gallery = await create(content);
  const ui = new ClassicUI({ gallery });
  expect(ui.element.querySelector<HTMLButtonElement>(".pl-ui__zoom")?.disabled).toBe(true);
});

it("does not subscribe Autoplay to a non-zoom store", async () => {
  const gallery = await create(
    Object.assign(document.createElement("div"), {
      state: new Store({ color: "red" }),
    }),
  );
  const autoplay = Autoplay.create();
  gallery.plugins.use(autoplay);
  autoplay.play();
  expect(autoplay.state.value.suspended).toBe(false);
});

it("respects the secondary zoom chosen by the active view", async () => {
  const view = new ZoomView({
    content: { type: "html", mount: () => document.createElement("div"), destroy: vi.fn() },
    secondaryZoom: 2.5,
  });
  const gallery = await create(view);
  const events: SlideEventSource = view;
  const controls: ZoomControls = view;
  const off = events.on("navigationend", ({ velocity }) =>
    expect(Number.isFinite(velocity)).toBe(true),
  );
  off();
  const zoom = vi.spyOn(controls, "zoomTo");
  const ui = new ClassicUI({ gallery });
  ui.element.querySelector<HTMLButtonElement>(".pl-ui__zoom")?.click();
  expect(zoom).toHaveBeenCalledWith(2.5, undefined, { animate: true });
});

it("reads public slide metadata without traversing unrelated private options", async () => {
  const data = { id: "real" };
  const element = Object.assign(document.createElement("div"), {
    data,
    options: { content: { data: "unrelated" } },
  });
  const gallery = await create(element);
  const getInterval = vi.fn(() => 800);
  const autoplay = Autoplay.create({ getInterval });
  gallery.plugins.use(autoplay);
  autoplay.play();
  expect(getInterval).toHaveBeenCalledWith(data, 0);
});

it("preserves media metadata through ZoomView", async () => {
  const data = { src: "video.mp4" };
  const gallery = await create(new ZoomView({ content: new VideoContent(data) }));
  const getInterval = vi.fn(() => 800);
  const autoplay = Autoplay.create({ getInterval });
  gallery.plugins.use(autoplay);
  autoplay.play();
  expect(getInterval).toHaveBeenCalledWith(data, 0);
});
