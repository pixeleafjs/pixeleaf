import { control, createZoom, photos, type ExampleDefinition } from "./common.js";

export const standaloneZoomExample: ExampleDefinition = {
  slug: "standalone-zoom",
  mount: ({ surface, controls, diagnostics }) => {
    const zoom = createZoom(photos[3]);
    surface.append(zoom.element);
    zoom.mount(surface);
    const unsubscribe = zoom.state.subscribe((state) =>
      diagnostics.update({
        id: photos[3].id,
        zoom: state.zoom,
        mountedSlides: 1,
        cachedSlides: 0,
        pendingRequests: 0,
        activePlugins: zoom.plugins.names,
      }),
    );
    zoom.on("ready", () => diagnostics.log("panorama ready at fit zoom"));
    controls.append(
      control("− Zoom out", () => zoom.zoomTo(zoom.zoom / 1.4, undefined, { animate: true })),
      control("+ Zoom in", () => zoom.zoomTo(zoom.zoom * 1.4, undefined, { animate: true })),
      control("Fit", () => zoom.reset({ animate: true })),
      control("Original size", () => zoom.zoomTo(1, undefined, { animate: true })),
      control("Reset", () => zoom.reset()),
    );
    return {
      destroy: () => {
        unsubscribe();
        zoom.destroy();
      },
    };
  },
};
