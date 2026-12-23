# @pixeleafjs/preset-core

Shared composition and lifecycle for Pixeleaf presets. In development and not yet published on npm. A preset installs this dependency automatically. Headless integrations can use the engine directly.

The typed controller manages stable photo selection, inline and modal sessions, subscriptions, playback and disposal. PageView, ZoomView and GalleryDialog own rendering, input and modal behavior. The package also provides shared link parsing and reader controls. It imports no concrete preset.

The public CSS entries are `style.css` for shared controls and `reader.css` for the photo toolbar. Import your chosen preset stylesheet to load the required styles.

## Selection and lifetime

An explicit `items` array owns order, IDs and data, including an empty array. Otherwise the gallery reads the original photo anchors. In lightbox mode it resolves each link against the current collection by `data-photo`, then `data-id`. Only links without either ID can match by unique resolved source URL. Missing and ambiguous matches remain native links.

`setItems` validates before replacement. It closes the active visit and retains the selected ID, falling back to the nearest valid index or -1. The original host nodes are restored on destroy. All terminal subscribers run once and the first failure propagates after cleanup. Scope disposers continue to report errors independently.

Use an actual keyboard or pointer event with `isInteractiveTarget` from core to include its composed path. Native controls and opted-out areas retain input. A custom widget can use `data-pixeleaf-gesture="none"`.

MIT · Honza Mudrak
