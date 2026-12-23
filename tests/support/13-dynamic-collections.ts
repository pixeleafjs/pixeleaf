import {
  control,
  counter,
  createGallery,
  createZoom,
  photos,
  fixtureAt,
  type ExampleDefinition,
} from "./common.js";

export const dynamicCollectionsExample: ExampleDefinition = {
  slug: "dynamic-collections",
  mount: (context) => {
    const initialIds = photos.slice(0, 5).map((photo) => photo.id);
    let sequence = 0;
    const result = createGallery(context, {
      slideCount: initialIds.length,
      getSlideId: (index) => fixtureAt(initialIds, index),
      slideRenderer: ({ id, index }) =>
        createZoom(
          photos.find((photo) => photo.id === id) ?? fixtureAt(photos, index % photos.length),
        ),
    });
    const size = document.createElement("output");
    size.className = "collection-size";
    const updateSize = (): void => {
      size.textContent = `${result.gallery.slideCount} items`;
    };
    const unsubscribe = result.gallery.on("collectionchange", updateSize);
    const insertId = (prefix: string): string => `${prefix}-${++sequence}`;
    const apply = (start: number, deleteCount: number, inserted: string[]): void => {
      result.gallery.replaceSlides({ start, deleteCount, ids: inserted });
      updateSize();
    };
    context.controls.append(
      control("Add", () => apply(result.gallery.slideCount, 0, [insertId("added")])),
      control("Prepend", () => apply(0, 0, [insertId("prepended")])),
      control("Remove current", () => {
        if (result.gallery.slideCount > 1) apply(result.gallery.currIndex, 1, []);
      }),
      control("Replace current", () =>
        apply(result.gallery.currIndex, 1, [insertId("replacement")]),
      ),
      size,
      counter(result.gallery),
    );
    updateSize();
    return {
      destroy: () => {
        unsubscribe();
        result.destroy();
      },
    };
  },
};
