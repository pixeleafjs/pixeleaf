# <picture><source media="(prefers-color-scheme: dark)" srcset="brand/logo-dark.svg"><img src="brand/logo-light.svg" alt="Pixeleaf" width="364" height="76"></picture>

**In development** · [Honza Mudrak](https://github.com/johnnyxlemonade) · [Roadmap](ROADMAP.md) · [Browser support](docs/browser-support.md) · [Issues](https://github.com/pixeleafjs/pixeleaf/issues)

Pixeleaf is a modular TypeScript image gallery and lightbox with native gestures, virtualized rendering and a headless architecture. Built for the modern web, with zero external runtime dependencies.

This repository contains the project overview, roadmap and browser support notes. The source workspace, interactive examples and API reference are still in development. The public website is planned. The `@pixeleafjs` packages have not been released on npm.

## How it works

The core has no runtime dependencies. Ten ES modules share typed events and observable state. You can import the modules during server-side rendering and initialize the viewer in a browser.

- **ZoomView** displays a single item and handles pinch, pan, wheel input and zoom.
- **PageView** manages selection, stable IDs, preloading and cancellation. It mounts a window around the current slide. Development tests cover collections of 100,000 items.
- **GalleryDialog** provides a native modal, scroll locking and focus restoration.
- **Classic** combines the viewer, dialog and controls. You can also build a custom interface and add history, thumbnails or autoplay separately.

The development demo includes 31 examples, a configurator and four custom interfaces for minimal, editorial, product and news galleries.

## From HTML to a gallery

The following example illustrates the planned Classic package API. It requires the library, stylesheet and your own image files. Ordinary links keep the original images accessible without JavaScript.

```html
<div data-pixeleaf-gallery="lightbox">
  <a href="./assets/forest-landscape.jpg" data-pixeleaf-width="1800" data-pixeleaf-height="1200">
    <img src="./assets/thumbs/forest-landscape.webp" width="480" height="320"
         alt="Sunlight on a trail through tall trees">
  </a>
  <a href="./assets/lake-square.jpg" data-pixeleaf-width="1200" data-pixeleaf-height="1200">
    <img src="./assets/thumbs/lake-square.webp" width="480" height="480"
         alt="A boathouse beside a mountain lake">
  </a>
</div>
```

Set `data-pixeleaf-gallery="inline"` to keep the viewer in the document. One module can enhance both kinds of gallery.

```js
import { enhanceGalleries } from "@pixeleafjs/classic";
import "@pixeleafjs/classic/style.css";

const dispose = enhanceGalleries();
window.addEventListener("pagehide", (event) => {
  if (!event.persisted) dispose();
});
```

If your application replaces the gallery markup, call `dispose()` first and enhance the new markup after inserting it.

## Development status

Automated tests run in Chromium, Firefox and WebKit. Physical phone testing and manual screen reader review remain open. The API can change before a stable release.

## License and credits

The project uses the [MIT License](LICENSE).

I drew inspiration from [PhotoSwipe](https://github.com/dimsemenov/PhotoSwipe) by Dmitry Semenov when designing Pixeleaf. Thank you, Dmitry, for your work on PhotoSwipe.

Pixeleaf has its own API and no runtime dependency on PhotoSwipe. Moving from PhotoSwipe 5 requires updating markup and initialization. The development documentation includes a migration guide.

[PhotoPrism’s feedback on large collections](https://github.com/dimsemenov/PhotoSwipe/discussions/2170#discussioncomment-15180908) and the [PhotoSwipe Autoplay plugin](https://github.com/johnnyxlemonade/photoswipe-autoplay) informed the design.
