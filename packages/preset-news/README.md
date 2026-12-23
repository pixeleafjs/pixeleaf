# @pixeleafjs/preset-news

A photo essay with shareable selection, an article viewer and a horizontal filmstrip. This package is in development and has not been published on npm. After publication, install it with `npm install @pixeleafjs/preset-news`. Its internal dependencies install automatically.

## Usage

```html
<div id="gallery">
  <a href="photo.jpg" data-pixeleaf-width="1200" data-pixeleaf-height="800"
     data-pixeleaf-caption="Lake"><img src="small.jpg" alt="Lake at dawn"></a>
</div>
```

```ts
import { createNewsGallery, type NewsOptions } from "@pixeleafjs/preset-news";
import "@pixeleafjs/preset-news/style.css";

const options: NewsOptions = { container: "#gallery", mode: "both" };
const gallery = createNewsGallery(options);
const stop = gallery.on("change", ({ index }) => console.log(index));
```

For JavaScript omit the type import and annotation. Use the original dimensions. Keep the aspect ratio when generating a thumbnail and crop it visually with CSS. Alternatively pass `items` with a stable unique string `id`, `src`, `width`, `height` and optional `alt`, `title`, `placeholderSrc` and `description`.

Use `mode: "inline"` for a single surface, `"lightbox"` for links or programmatic opening and `"both"` for synchronized views. Configure `keyboard`, `gestures`, `fullscreen`, `share`, `rtl`, `interval` (milliseconds) and `icons` (SVG path data). Set `--pl-preset-icon` and `--pl-preset-gap` on `.pl-preset` for both views.

Pass a `headline` and add a `caption` and `credit` to each item. For multiple stories, use distinct `parameter` keys. The default is `newsPhoto`. Use `false` to disable URL management. Customize `--news-red` on `.pl-news-story` and `.pl-news-viewer`.

The viewer uses the headline as its accessible name unless you provide `ariaLabel`. Opening a link takes precedence over `initialIndex`. A history visit ends when the collection changes.

When mixing links and programmatic items, match `data-photo` or `data-id` to the item ID. With neither attribute, the original URL must identify exactly one photo. Lightbox links are matched again on every `setItems`. Unmatched links keep native navigation.

Read `index` and `isOpen`. Use `goTo(index)`, `prev()`, `next()`, `play()`, `pause()`, `await gallery.open(index)` and `await gallery.close()`. Indexes start at zero. `setItems(items)` closes the dialog and keeps the selected ID where possible. An empty collection has index -1.

Subscribe to `change`, `open`, `close` and `destroy` with `on`. Call `stop()` to unsubscribe and `gallery.destroy()` when removing the gallery. Use a separate element per instance.

MIT · Honza Mudrak
