import {
  createGallery,
  createZoom,
  photos,
  standardControls,
  fixtureAt,
  type ExampleDefinition,
} from "./common.js";

export const unknownDimensionsExample: ExampleDefinition = {
  slug: "unknown-dimensions",
  source: `<div id="natural-size-gallery" class="gallery-viewport"></div>

new ImageContent({
  src: photo.src,
  alt: photo.alt
  // width and height intentionally omitted
})`,
  mount: (context) => {
    const varied = [photos[1], photos[2], photos[3], photos[6]];
    const result = createGallery(
      context,
      {
        slideCount: varied.length,
        getSlideId: (index) => `unknown-${fixtureAt(varied, index).id}`,
        slideRenderer: ({ index }) =>
          createZoom(fixtureAt(varied, index), { knownDimensions: false }),
      },
      (slide) => varied[slide.index]?.caption ?? String(slide.id),
    );
    standardControls(context, result.gallery);
    return result;
  },
};
