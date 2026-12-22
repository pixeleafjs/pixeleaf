# Pixeleaf — Roadmap

[Project overview](README.md) · [Completed](#completed) · [Next](#next) · [Planned](#planned) · [Future considerations](#future-considerations)

**In development** · [Developer Preview 01](https://pixeleafjs.lemonadeframework.cz/) is live. The `@pixeleafjs` packages are not yet available on npm.

## Completed

### Website and documentation

- [x] Launch the [Pixeleaf website](https://pixeleafjs.lemonadeframework.cz/) and [Getting started](https://pixeleafjs.lemonadeframework.cz/getting-started) guides.
- [x] Publish [interactive examples](https://pixeleafjs.lemonadeframework.cz/examples) with code you can copy.
- [x] Generate a searchable [API reference](https://pixeleafjs.lemonadeframework.cz/api) for all ten packages.
- [x] Add a [configurator](https://pixeleafjs.lemonadeframework.cz/configurator) with inline and lightbox previews, generated code and shareable settings.
- [x] Publish a [PhotoSwipe 5 migration guide](https://pixeleafjs.lemonadeframework.cz/getting-started/migrating-from-photoswipe-5).

### Milestone 1 — Core architecture

- [x] Strict TypeScript and modular ES packages.
- [x] Framework-independent core with zero runtime dependencies.
- [x] Typed events, observable state and plugin lifecycle management.
- [x] Independent ZoomView, PageView and GalleryDialog components.
- [x] Tree shaking and server-side rendering support for module imports.
- [x] Optional modules for playback, thumbnails, history, built-in controls and HTML integration.

### Milestone 2 — Gallery experience

- [x] Pinch zoom, double tap, pan, inertia, mouse wheel and trackpad controls.
- [x] Continuous swiping that users can interrupt or reverse mid-transition.
- [x] Horizontal, vertical and right-to-left navigation, with a separate crossfade option.
- [x] Native modal dialog, focus restoration, optional fullscreen and reduced motion support.
- [x] Inline and lightbox views with controls that reflect the selected slide and its zoom level.
- [x] Virtualized browsing tested with 100,000 positions using a repeated set of local images.
- [x] Dynamic collections with stable item IDs, configurable preloading and request cancellation.
- [x] Responsive images, native video and interactive HTML.
- [x] Captions, thumbnails, direct links and browser history.
- [x] Native autoplay with per-slide timing, pause and resume, independent progress and countdown controls.
- [x] Classic gallery with native HTML enhancement.

## Next

### Milestone 3 — Accessibility and usability

**In development.** The goal is [WCAG 2.2 Level AA](https://www.w3.org/TR/WCAG22/) for the built-in interface. The [accessibility guide](https://pixeleafjs.lemonadeframework.cz/getting-started/accessibility) covers initial integration. Manual verification remains open.

- [x] Provide visible keyboard focus, arrow-key slide navigation and Escape handling that dismisses secondary panels before the dialog.
- [x] Restore focus to the original opener when closing the viewer after changing slides.
- [x] Offer buttons for navigation and zoom as alternatives to swiping and pinching. Use touch targets of at least 44 × 44 CSS pixels in the main controls.
- [x] Respect reduced motion during slide and dialog transitions. Let users start and pause the slideshow.
- [x] Check representative controls, captions, menus and code samples at enlarged text sizes and in forced colors mode.
- [ ] Verify keyboard access to every action and arrow-key behavior within toolbars across layouts.
- [ ] Keep focus on the selected item as thumbnails load or the collection changes.
- [ ] Confirm with a screen reader that each settled slide is announced once and playback updates stay concise.
- [ ] Complete text, icon and focus contrast checks over bright and dark photos and audit single-tap alternatives for all gestures.

## Planned

### Milestone 4 — Mobile and interaction

- [x] Animate between a visible thumbnail and the fitted image while preserving its aspect ratio. Fall back to a fade when the geometry is unavailable.
- [x] Adapt the toolbar and information panel to the available space, including portrait and landscape layouts.
- [x] Allow vertical page scrolling alongside inline galleries and independent scrolling inside long descriptions.
- [ ] Refine rapid direction changes and transitions from pinch to pan to swipe on physical devices.
- [ ] Verify the zoom focal point as the screen rotates or browser controls move.
- [ ] Test display cutouts, safe areas and devices that combine touch and mouse input.
- [ ] Preserve system edge gestures and verify that scrolling the article or panel never triggers slide navigation.

### Milestone 5 — Native UI and customization

- [x] Adapt toolbars and contextual menus to the available space. Expose custom actions and slots.
- [x] Pair short captions with a desktop sidebar and an expandable mobile sheet for long descriptions and metadata.
- [x] Expose CSS colors and sizing options for galleries and examples.
- [x] Demonstrate custom controls in Minimal, Editorial, Product and News. Each keeps the selection in sync between inline and lightbox views.
- [x] Offer native link sharing with a copy fallback when a shareable URL is available.
- [ ] Extend asynchronous caption providers, custom keyboard shortcuts, translations and plural forms.
- [ ] Expand slide spacing and layout options and test toolbar visibility during keyboard interaction.
- [ ] Add file sharing and downloads with privacy controls for private URLs and location data.

### Milestone 6 — Media and large collections

- [x] Load a bounded window of thumbnails and follow the current selection.
- [x] Handle unknown image dimensions, preview images and retries.
- [x] Pause native video when its slide is deactivated.
- [x] Display image metadata supplied by the host and demonstrate delayed metadata with simulated loading.
- [ ] Support asynchronous thumbnail resolution and virtualized grids for larger sources.
- [ ] Preserve selection and focus as infinite collections grow.
- [ ] Extend coordination of video playback, posters and subtitles as slides enter and leave view.
- [ ] Adapt preloading to data-saving preferences and extend progressive image loading controls.
- [ ] Test deep links and browser history with asynchronously arriving items and changing collections.

### Milestone 7 — Integrations and developer experience

- [x] Support declarative HTML galleries with direct image links as a fallback.
- [x] Distinguish available, experimental and reserved options and provide code for programmatic integrations.
- [ ] Document single-page applications, Web Components and Shadow DOM integration.
- [ ] Publish plugin development guidance and stabilize the public API.

### Milestone 8 — Stable release

- [x] Run Playwright in Chromium, Firefox and WebKit across desktop and mobile layouts, with automated accessibility checks on selected pages and states.
- [x] Check repeated dialog opening and closing for leftover dialogs, scroll locks and errors.
- [ ] Verify touch interaction on a physical phone and complete a manual screen reader review.
  - [x] Manually test Developer Preview 01 on an Android phone. A few minor issues remain.
- [ ] Set bundle size budgets and publish reproducible performance measurements.
- [ ] Track memory retention across repeated gallery sessions and expand regression coverage.
- [ ] Review security and privacy for custom content, media and sharing.
- [ ] Finalize semantic versioning, package distribution and release documentation. Verify examples against the published packages.

## Future considerations

These ideas are under consideration for optional modules beyond the initial release.

- [ ] Multi-resolution deep zoom beyond the experimental fixed-level tile example.
- [ ] Expanded image rotation controls and synchronized galleries.
- [ ] 360° panoramas, audio and embedded media.
- [ ] Annotations and framework adapters.
- [ ] Advanced slideshow controls and playback policies.
