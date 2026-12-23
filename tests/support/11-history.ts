import { HistoryPlugin } from "@pixeleafjs/history";
import { createGallery, photos, standardControls, type ExampleDefinition } from "./common.js";

export const historyExample: ExampleDefinition = {
  slug: "history",
  mount: (context) => {
    const result = createGallery(context, {
      plugins: [
        HistoryPlugin.create({
          strategy: "query",
          parameter: "pl-slide",
          replaceOnChange: false,
          getIndexById: (id) => {
            const index = photos.findIndex((photo) => photo.id === id);
            return index < 0 ? undefined : index;
          },
        }),
      ],
    });
    standardControls(context, result.gallery);
    return result;
  },
};
