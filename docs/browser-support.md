# Pixeleaf browser support

[Project overview](../README.md) · [Roadmap](../ROADMAP.md)

The table lists the first browser versions with unprefixed support for each feature, based on [MDN Browser Compatibility Data](https://github.com/mdn/browser-compat-data/releases/tag/v8.1.14). Gallery testing is tracked separately below.

| Browser feature | Chrome | Firefox | Safari | iOS Safari | Chrome for Android |
| --- | ---: | ---: | ---: | ---: | ---: |
| [Modal dialog](https://developer.mozilla.org/en-US/docs/Web/API/HTMLDialogElement/showModal) | 37 | 98 | 15.4 | 15.4 | 37 |
| [Pointer events](https://developer.mozilla.org/en-US/docs/Web/API/PointerEvent) | 55 | 59 | 13 | 13 | 55 |
| [Pointer capture](https://developer.mozilla.org/en-US/docs/Web/API/Element/setPointerCapture) | 55 | 59 | 13 | 13 | 55 |
| [Inert elements](https://developer.mozilla.org/en-US/docs/Web/API/HTMLElement/inert) | 102 | 112 | 15.5 | 15.5 | 102 |
| [Resize observer](https://developer.mozilla.org/en-US/docs/Web/API/ResizeObserver) | 64 | 69 | 13.1 | 13.4 | 64 |
| [Reduced motion](https://developer.mozilla.org/en-US/docs/Web/CSS/Reference/At-rules/@media/prefers-reduced-motion) | 74 | 63 | 10.1 | 10.3 | 74 |
| [Element fullscreen](https://developer.mozilla.org/en-US/docs/Web/API/Element/requestFullscreen) | 71 | 64 | 16.4 | 16.4 (partial) | 71 |

## What changes across browsers

- **Opening a photo.** Classic enhances ordinary image links marked with `data-pixeleaf-gallery`. Lightbox links retain native navigation when modal dialogs are unavailable. With JavaScript disabled, following a link opens the image directly.
- **Fullscreen.** The lightbox fills the browser viewport on its own. Hiding browser controls requires a separate fullscreen request. Support varies between iPhone and iPad and can depend on browser permissions.
- **Motion.** The viewer respects the system preference for reduced motion when switching photos.

## Gallery testing

**In development.** Pixeleaf has been tested in Chromium, Firefox and WebKit. The table describes browser features individually. It does not establish a minimum supported browser version for the complete viewer. Mobile emulation does not establish support on physical phones. [Minor fixes and a manual screen reader review](../ROADMAP.md#planned) are still pending.
