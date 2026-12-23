# @pixeleafjs/preset-minimal

A photographic gallery with a preview grid, progress line and information panel. This package is in development and has not been published on npm. After publication, install it with `npm install @pixeleafjs/preset-minimal`. Its internal dependencies install automatically.

## Usage

```html
<div id="gallery">
  <a href="photo.jpg" data-pixeleaf-width="1200" data-pixeleaf-height="800"
     data-pixeleaf-caption="Lake"><img src="small.jpg" alt="Lake at dawn"></a>
</div>
```

```ts
import { createMinimalGallery, type MinimalOptions } from "@pixeleafjs/preset-minimal";
import "@pixeleafjs/preset-minimal/style.css";

const options: MinimalOptions = { container: "#gallery", mode: "both" };
const gallery = createMinimalGallery(options);
const stop = gallery.on("change", ({ index }) => console.log(index));
```

For JavaScript omit the type import and annotation. Use the original dimensions. Keep the aspect ratio when generating a thumbnail and crop it visually with CSS. Alternatively pass `items` with a stable unique string `id`, `src`, `width`, `height` and optional `alt`, `title`, `placeholderSrc` and `description`.

Use `mode: "inline"` for a single surface, `"lightbox"` for links or programmatic opening and `"both"` for synchronized views. Configure `keyboard`, `gestures`, `fullscreen`, `share`, `rtl`, `interval` (milliseconds) and `icons` (SVG path data). Set `--pl-preset-icon` and `--pl-preset-gap` on `.pl-preset` for both views.

Set `previews: false` to omit the grid. Use `place` for the subtitle and `metadata` for text values. Customize `--photo-accent` on `.pl-photo-minimal`.

With no visible title or place, use More → Information to read the description, dimensions and source. Set `information: false` to remove both entry points. Use `navigation`, `zoom`, `progressBar` and `numericCountdown` to show or hide their respective controls.

When mixing links and programmatic items, match `data-photo` or `data-id` to the item ID. With neither attribute, the original URL must identify exactly one photo. Lightbox links are matched again on every `setItems`. Unmatched links keep native navigation.

Read `index` and `isOpen`. Use `goTo(index)`, `prev()`, `next()`, `play()`, `pause()`, `await gallery.open(index)` and `await gallery.close()`. Indexes start at zero. `setItems(items)` closes the dialog and keeps the selected ID where possible. An empty collection has index -1.

Subscribe to `change`, `open`, `close` and `destroy` with `on`. Call `stop()` to unsubscribe and `gallery.destroy()` when removing the gallery. Use a separate element per instance.

MIT · Honza Mudrak
