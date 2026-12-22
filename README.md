# <picture><source media="(prefers-color-scheme: dark)" srcset="brand/logo-dark.svg"><img src="brand/logo-light.svg" alt="Pixeleaf" width="364" height="76"></picture>

**In development** · **Developer Preview 01**

[Website](https://pixeleafjs.lemonadeframework.cz/) · [Getting started](https://pixeleafjs.lemonadeframework.cz/getting-started) · [Examples](https://pixeleafjs.lemonadeframework.cz/examples) · [API Reference](https://pixeleafjs.lemonadeframework.cz/api) · [Configurator](https://pixeleafjs.lemonadeframework.cz/configurator)

Pixeleaf is a modular TypeScript library for image galleries and lightboxes. It supports touch gestures, keyboard navigation and virtualized rendering. Start with Classic for built-in controls or [build your own interface](https://pixeleafjs.lemonadeframework.cz/examples/headless) with individual modules.

The `@pixeleafjs` packages are not yet available on npm. You can try the galleries and generate integration code on the website without installing anything. The API may change before the stable release.

[Roadmap](ROADMAP.md) · [Browser support](docs/browser-support.md) · [Issues](https://github.com/pixeleafjs/pixeleaf/issues)

## Packages and API

| Package | Purpose | Key APIs |
| --- | --- | --- |
| [`@pixeleafjs/core`](https://pixeleafjs.lemonadeframework.cz/api/core) | Provides media, observable state, animation and plugin contracts. | [`Store`](https://pixeleafjs.lemonadeframework.cz/api/core/store), [`PluginHost`](https://pixeleafjs.lemonadeframework.cz/api/core/plugin-host) |
| [`@pixeleafjs/gestures`](https://pixeleafjs.lemonadeframework.cz/api/gestures) | Turns pointer and wheel input into pan, pinch, tap and wheel events. | [`GestureController`](https://pixeleafjs.lemonadeframework.cz/api/gestures/gesture-controller) |
| [`@pixeleafjs/page-view`](https://pixeleafjs.lemonadeframework.cz/api/page-view) | Handles navigation and renders only the slides near the current one. | [`PageView`](https://pixeleafjs.lemonadeframework.cz/api/page-view/page-view), [`goTo`](https://pixeleafjs.lemonadeframework.cz/api/page-view/page-view#goTo) |
| [`@pixeleafjs/zoom-view`](https://pixeleafjs.lemonadeframework.cz/api/zoom-view) | Controls zoom, pan and rotation for a single item. | [`ZoomView`](https://pixeleafjs.lemonadeframework.cz/api/zoom-view/zoom-view), [`zoomTo`](https://pixeleafjs.lemonadeframework.cz/api/zoom-view/zoom-view#zoomTo) |
| [`@pixeleafjs/dialog`](https://pixeleafjs.lemonadeframework.cz/api/dialog) | Opens a native modal, manages focus and supports fullscreen. | [`GalleryDialog`](https://pixeleafjs.lemonadeframework.cz/api/dialog/gallery-dialog), [`open`](https://pixeleafjs.lemonadeframework.cz/api/dialog/gallery-dialog#open), [`close`](https://pixeleafjs.lemonadeframework.cz/api/dialog/gallery-dialog#close) |
| [`@pixeleafjs/ui`](https://pixeleafjs.lemonadeframework.cz/api/ui) | Adds built-in controls, menus and information panels. | [`DefaultUI`](https://pixeleafjs.lemonadeframework.cz/api/ui/default-ui), [`DefaultUIOptions`](https://pixeleafjs.lemonadeframework.cz/api/ui/default-ui-options) |
| [`@pixeleafjs/classic`](https://pixeleafjs.lemonadeframework.cz/api/classic) | Adds a ready-to-use gallery and lightbox to existing image links. | [`Pixeleaf`](https://pixeleafjs.lemonadeframework.cz/api/classic/pixeleaf), [`PixeleafLightbox`](https://pixeleafjs.lemonadeframework.cz/api/classic/pixeleaf-lightbox) |
| [`@pixeleafjs/autoplay`](https://pixeleafjs.lemonadeframework.cz/api/autoplay) | Controls slideshow timing, playback and progress indicators. | [`Autoplay`](https://pixeleafjs.lemonadeframework.cz/api/autoplay/autoplay), [`AutoplayOptions`](https://pixeleafjs.lemonadeframework.cz/api/autoplay/autoplay-options) |
| [`@pixeleafjs/plugins`](https://pixeleafjs.lemonadeframework.cz/api/plugins) | Provides a thumbnail strip and experimental single-level tiled images. | [`ThumbnailPlugin`](https://pixeleafjs.lemonadeframework.cz/api/plugins/thumbnail-plugin), [`DeepZoomContent`](https://pixeleafjs.lemonadeframework.cz/api/plugins/deep-zoom-content) |
| [`@pixeleafjs/history`](https://pixeleafjs.lemonadeframework.cz/api/history) | Keeps the URL and browser history in sync with stable slide IDs. | [`HistoryPlugin`](https://pixeleafjs.lemonadeframework.cz/api/history/history-plugin), [`HistoryPluginOptions`](https://pixeleafjs.lemonadeframework.cz/api/history/history-plugin-options) |

Use the [configuration index](https://pixeleafjs.lemonadeframework.cz/api/options) to look up defaults and availability. For example, set [`ClassicOptions.initialIndex`](https://pixeleafjs.lemonadeframework.cz/api/classic/classic-options#initialIndex) to choose the opening slide or adjust [`PageViewOptions.preload`](https://pixeleafjs.lemonadeframework.cz/api/page-view/page-view-options#preload) to control how many neighboring slides load ahead of time.

## From HTML to a gallery

Start with [ordinary image links](https://pixeleafjs.lemonadeframework.cz/getting-started/html) so visitors can open the originals without JavaScript. Replace the paths and dimensions with your own. The link carries the original dimensions and the image carries the thumbnail dimensions.

```html
<div data-pixeleaf-gallery="lightbox">
    <a
        href="./assets/forest-landscape.jpg"
        data-pixeleaf-width="1800"
        data-pixeleaf-height="1200"
    >
        <img
            src="./assets/thumbs/forest-landscape.webp"
            width="480"
            height="320"
            alt="Sunlight on a trail through tall trees"
        >
    </a>
    <a
        href="./assets/ridge-panorama.jpg"
        data-pixeleaf-width="2000"
        data-pixeleaf-height="700"
    >
        <img
            src="./assets/thumbs/ridge-panorama.webp"
            width="480"
            height="168"
            alt="Snow-covered peaks above a forested ridge"
        >
    </a>
</div>
```

Import the Classic stylesheet once and call [`enhanceGalleries()`](https://pixeleafjs.lemonadeframework.cz/api/classic/enhance-galleries) after the links are in the document. Set [`data-pixeleaf-gallery`](https://pixeleafjs.lemonadeframework.cz/api/classic/html#data-pixeleaf-gallery) to `inline` to embed the viewer in the page.

```js
import { enhanceGalleries } from "@pixeleafjs/classic";
import "@pixeleafjs/classic/style.css";

const dispose = enhanceGalleries();
window.addEventListener("pagehide", (event) => {
    if (!event.persisted) dispose();
});
```

If your application [replaces the gallery markup](https://pixeleafjs.lemonadeframework.cz/getting-started/javascript), call `dispose()` before removing the old links and run `enhanceGalleries()` again after inserting the new ones.

## Testing and browser support

Automated tests run in Chromium, Firefox and WebKit. The full preview was also tested manually on an Android phone. A few minor issues remain, and a manual screen reader review is still pending.

## License and credits

Created by [Honza Mudrak](https://github.com/johnnyxlemonade) and licensed under the [MIT License](LICENSE).

Thank you, Dmitry Semenov, for creating [PhotoSwipe](https://github.com/dimsemenov/PhotoSwipe) and inspiring Pixeleaf. Pixeleaf has its own API and no runtime dependency on PhotoSwipe. See [Migrating from PhotoSwipe 5](https://pixeleafjs.lemonadeframework.cz/getting-started/migrating-from-photoswipe-5).

[PhotoPrism’s feedback on large galleries](https://github.com/dimsemenov/PhotoSwipe/discussions/2170#discussioncomment-15180908) and the [PhotoSwipe Autoplay plugin](https://github.com/johnnyxlemonade/photoswipe-autoplay) also informed the design.
