# <picture><source media="(prefers-color-scheme: dark)" srcset="brand/logo-dark.svg"><img src="brand/logo-light.svg" alt="Pixeleaf" width="364" height="76"></picture>

Pixeleaf is a modular TypeScript image gallery and lightbox for the web. Start with Classic for built-in controls or compose a viewer from individual modules.

## Developer Preview 02

The TypeScript sources are available to build locally, experiment with and review. Pixeleaf is in active development and public APIs may change before the first stable release. The `@pixeleafjs` packages are not published on npm yet. [Feedback and reproducible bug reports](https://github.com/pixeleafjs/pixeleaf/issues) are welcome.

## Documentation

[Documentation](https://pixeleafjs.lemonadeframework.cz/) · [Getting started](https://pixeleafjs.lemonadeframework.cz/getting-started) · [Examples](https://pixeleafjs.lemonadeframework.cz/examples) · [Official UI Presets](https://pixeleafjs.lemonadeframework.cz/examples/presets) · [API reference](https://pixeleafjs.lemonadeframework.cz/api) · [Configurator](https://pixeleafjs.lemonadeframework.cz/configurator)

## Features

- Inline galleries and lightboxes with keyboard controls, pointer gestures, pinch-to-zoom and focus restoration.
- Virtualized rendering, dynamic collections, custom transitions, vertical navigation and right-to-left layouts.
- Images, video and interactive HTML. Enhance ordinary image links to preserve access without JavaScript.
- Autoplay, thumbnails, captions and browser history. Each mount exposes a way to release its resources.

See [browser support](docs/browser-support.md) and [accessibility guidance](https://pixeleafjs.lemonadeframework.cz/getting-started/accessibility).

## Official UI Presets

| Preset | Package | Use case |
| --- | --- | --- |
| [Classic – Default](https://pixeleafjs.lemonadeframework.cz/examples/presets/classic) | `@pixeleafjs/preset-classic` | Gallery and lightbox with a configurable toolbar |
| [Minimal](https://pixeleafjs.lemonadeframework.cz/examples/presets/minimal) | `@pixeleafjs/preset-minimal` | Photo viewer with a compact thumbnail strip |
| [Editorial](https://pixeleafjs.lemonadeframework.cz/examples/presets/editorial) | `@pixeleafjs/preset-editorial` | Photo essay with independently scrolling text |
| [Product](https://pixeleafjs.lemonadeframework.cz/examples/presets/product) | `@pixeleafjs/preset-product` | Product images with zoom and detail controls |
| [News](https://pixeleafjs.lemonadeframework.cz/examples/presets/news) | `@pixeleafjs/preset-news` | Article gallery with shareable photo links |

Classic is the recommended starting point. Each preset can be used independently.

## Quick start

[Build the workspace](#development) first. Use a bundler with CSS imports such as Vite. In a workspace consumer, resolve the Classic package locally. For a separate project, install the local archives described below. Put an 800 × 600 image called `a.svg` beside the served page (in `public/` for a Vite project with a root index page) and load the JavaScript as a module after the markup.

```html
<div data-pixeleaf-gallery="lightbox">
  <a href="./a.svg" data-pixeleaf-width="800" data-pixeleaf-height="600">Classic</a>
</div>
```

```js
import { enhanceGalleries } from "@pixeleafjs/preset-classic";
import "@pixeleafjs/preset-classic/style.css";

const dispose = enhanceGalleries();
window.addEventListener("pagehide", event => {
  if (!event.persisted) dispose();
});
```

The link opens the original image without JavaScript. When replacing the gallery in a single-page application, call `dispose()` before removing its markup.

## Packages

The links open each package's API reference.

| Package | Responsibility |
| --- | --- |
| [`@pixeleafjs/core`](https://pixeleafjs.lemonadeframework.cz/api/core) | Content types, events, state, resource scopes and animation |
| [`@pixeleafjs/dialog`](https://pixeleafjs.lemonadeframework.cz/api/dialog) | Modal presentation, transitions, focus and scroll restoration |
| [`@pixeleafjs/gestures`](https://pixeleafjs.lemonadeframework.cz/api/gestures) | Pointer tracking, taps, drags and pinch gestures |
| [`@pixeleafjs/history`](https://pixeleafjs.lemonadeframework.cz/api/history) | URL and browser history synchronization |
| [`@pixeleafjs/page-view`](https://pixeleafjs.lemonadeframework.cz/api/page-view) | Slide navigation, virtual rendering and bounded caching |
| [`@pixeleafjs/zoom-view`](https://pixeleafjs.lemonadeframework.cz/api/zoom-view) | Media layout, zoom and pan |
| [`@pixeleafjs/autoplay`](https://pixeleafjs.lemonadeframework.cz/api/autoplay) | Playback timing, pause conditions and progress controls |
| [`@pixeleafjs/plugins`](https://pixeleafjs.lemonadeframework.cz/api/plugins) | Optional gallery extensions including thumbnails |
| [`@pixeleafjs/ui`](https://pixeleafjs.lemonadeframework.cz/api/ui) | Reusable controls and icons |
| [`@pixeleafjs/preset-core`](https://pixeleafjs.lemonadeframework.cz/api/preset-core) | Shared gallery sessions and controls for photo presets |
| [`@pixeleafjs/preset-classic`](https://pixeleafjs.lemonadeframework.cz/api/preset-classic) | Gallery and lightbox with a configurable toolbar |
| [`@pixeleafjs/preset-minimal`](https://pixeleafjs.lemonadeframework.cz/api/preset-minimal) | Photo viewer with a compact thumbnail strip |
| [`@pixeleafjs/preset-editorial`](https://pixeleafjs.lemonadeframework.cz/api/preset-editorial) | Photo essay with independently scrolling text |
| [`@pixeleafjs/preset-product`](https://pixeleafjs.lemonadeframework.cz/api/preset-product) | Product images with zoom and detail controls |
| [`@pixeleafjs/preset-news`](https://pixeleafjs.lemonadeframework.cz/api/preset-news) | Article gallery with shareable photo links |

## Headless API

Compose Page View, Zoom View and Dialog with your own controls. Subscribe to the state you need and let the view handle gestures and positioning. See the [Headless API guide](https://pixeleafjs.lemonadeframework.cz/getting-started/headless-api).

## Development

Use Node.js 24 with Corepack and pnpm 10.27.0. Run the following in a terminal.

```sh
git clone https://github.com/pixeleafjs/pixeleaf.git
cd pixeleaf
corepack pnpm install --frozen-lockfile
corepack pnpm build
corepack pnpm typecheck
corepack pnpm test
corepack pnpm check
corepack pnpm exec playwright install chromium firefox webkit
corepack pnpm test:browser
corepack pnpm pack:local
```

On Linux the Playwright browsers also need their system libraries. The browser suite tests the quick start and preset controls against an isolated installation. `pack:local` writes npm archives to `artifacts/`. To try the packages from a separate local project, install the archives together so workspace dependencies resolve locally. Adjust the relative path to your checkout.

```sh
npm install --offline --ignore-scripts ../pixeleaf/artifacts/*.tgz
```

## Roadmap

See [current work and longer-term ideas](ROADMAP.md) and the [preview changelog](CHANGELOG.md).

## Contributing

Read [Contributing](CONTRIBUTING.md) and the [coding standards](CODING-STANDARDS.md). Follow the [security policy](SECURITY.md) for sensitive reports.

## Acknowledgements

Special thanks to Dmytro Semenov, the author of [PhotoSwipe](https://photoswipe.com/), whose work has been a great source of inspiration for Pixeleaf.

## License

[MIT](LICENSE).
