# @pixeleafjs/preset-classic

**Default** · The recommended Pixeleaf preset for general galleries. This package is in development and has not been published on npm. After publication use `npm install @pixeleafjs/preset-classic`.

```html
<div data-pixeleaf-gallery="lightbox">
  <a href="photo.jpg" data-pixeleaf-width="1200" data-pixeleaf-height="800"
     data-pixeleaf-caption="Lake"><img src="small.jpg" alt="Lake at dawn"></a>
</div>
```

```js
import { enhanceGalleries } from "@pixeleafjs/preset-classic";
import "@pixeleafjs/preset-classic/style.css";

const dispose = enhanceGalleries();
```

Use `inline` to mount the viewer on the page. Call `dispose()` before replacing the markup. Use original dimensions and proportionally scaled previews. Links remain usable without scripting.

For JavaScript or TypeScript, bind anchors with `new PixeleafLightbox(links)` or create a session with `new Pixeleaf({ items, initialIndex: 0 })`. Use `await viewer.open(trigger)`, subscribe with `viewer.pageView.on("change", handler)` and release with `viewer.destroy()`. Closing a Pixeleaf dialog ends that session.

Attach `ClassicUI` directly to an existing PageView with `new ClassicUI({ gallery })`. Its `ClassicUIOptions` accept captions, metadata, actions and optional autoplay and thumbnail controls. Information appears for a description or meaningful metadata. Set `controls.information` to false on Pixeleaf to hide the action. Override individual toolbar paths with `controls.icons`, for example `{ plus: "M4 12h16M12 4v16" }`. Customize `--pl-preset-icon`, `--pl-ui-bg`, `--pl-ui-fg`, `--pl-ui-gap` and `--pl-ui-size` on `.pl-ui`.

The `Pixeleaf` dialog wraps by default. This differs from the opt-in loop on declarative links. A clicked link supplies the initial index. Use `controls.labels` for previous, next, zoom, fullscreen and close. ClassicUI requires a playback controller with state to display `progressBar` or `numericCountdown`.

PageView and dialog destroy listeners run once, including when another listener throws. The first failure reaches the caller after cleanup.

MIT · Honza Mudrak
