import { createGallery, standardControls, type ExampleDefinition } from "./common.js";

export const rtlExample: ExampleDefinition = {
  slug: "rtl",
  mount: (context) => {
    context.surface.dir = "rtl";
    const result = createGallery(context, { rtl: true });
    standardControls(context, result.gallery);
    return {
      ...result,
      destroy: () => {
        result.destroy();
        context.surface.removeAttribute("dir");
      },
    };
  },
};
