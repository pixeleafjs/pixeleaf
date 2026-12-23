import { HtmlContent, VideoContent } from "@pixeleafjs/core";
import { ZoomView } from "@pixeleafjs/zoom-view";
import {
  createGallery,
  createZoom,
  photos,
  standardControls,
  fixtureAt,
  type ExampleDefinition,
} from "./common.js";

export const mixedMediaExample: ExampleDefinition = {
  slug: "mixed-media",
  mount: (context) => {
    const ids = ["mixed-image", "mixed-html", "mixed-video"];
    const result = createGallery(
      context,
      {
        slideCount: ids.length,
        getSlideId: (index) => fixtureAt(ids, index),
        slideRenderer: ({ index }) => {
          if (index === 0) return createZoom(photos[1]);
          if (index === 1)
            return new ZoomView({
              content: new HtmlContent(
                () => {
                  const article = document.createElement("article");
                  article.className = "interactive-card";
                  const eyebrow = document.createElement("small");
                  eyebrow.textContent = "Interactive HTML";
                  const heading = document.createElement("h3");
                  heading.textContent = "Native controls stay usable.";
                  const input = document.createElement("input");
                  input.placeholder = "Type here…";
                  const button = document.createElement("button");
                  button.type = "button";
                  button.textContent = "Focusable action";
                  article.append(eyebrow, heading, input, button);
                  return article;
                },
                { gesturePolicy: "none" },
              ),
            });
          return new ZoomView({
            content: new VideoContent({
              src: "/assets/sample.webm",
              poster: photos[4].src,
              width: 960,
              height: 540,
              alt: "Flower video",
            }),
          });
        },
      },
      (slide) =>
        ["Mountain portrait", "Interactive HTML", "Flower video"][slide.index] ?? String(slide.id),
    );
    standardControls(context, result.gallery);
    return result;
  },
};
