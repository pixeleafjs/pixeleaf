import { createGallery, standardControls, type ExampleDefinition } from "./common.js";

export const inlineGalleryExample: ExampleDefinition = {
  slug: "inline-gallery",
  mount: (context) => {
    const result = createGallery(context);
    standardControls(context, result.gallery);
    return result;
  },
};
