/** Built-in SVG path data indexed by action name. */
const paths: Record<Icon, string> = {
  first: "M5 4v16M19 4l-8 8 8 8",
  last: "M19 4v16M5 4l8 8-8 8",
  enlarge: "M17 10a7 7 0 1 1-14 0 7 7 0 1 1 14 0m-2 5 6 6M7 10h6m-3-3v6",
  reduce: "M17 10a7 7 0 1 1-14 0 7 7 0 1 1 14 0m-2 5 6 6M7 10h6",
  diagonal: "M14 4h6v6m0-6-6 6M10 20H4v-6m0 6 6-6",
  actual: "M3 9V4h5m8 0h5v5m0 6v5h-5m-8 0H3v-5M6 10l2-2v8m6-6 2-2v8m-4-6v.2m0 3.6v.2",
  contain: "M3 9V4h5m8 0h5v5m0 6v5h-5m-8 0H3v-5M8 9h8v6H8z",
  external: "M6 18 18 6M8 6h10v10",
  clipboard:
    "M10 8h9a2 2 0 0 1 2 2v9a2 2 0 0 1-2 2h-9a2 2 0 0 1-2-2v-9a2 2 0 0 1 2-2ZM15 5a2 2 0 0 0-2-2H5a2 2 0 0 0-2 2v8a2 2 0 0 0 2 2",
  check: "m4 12 5 5L20 6",
  forward: "m13 4 8 7-8 7v-4c-4.5 0-8 1.5-10 5 0-7 3.5-11 10-11Z",
  information: "M22 12a10 10 0 1 1-20 0 10 10 0 0 1 20 0M12 11v6m0-10v.6",
  play: "M6 4l13 8-13 8z",
  pause: "M8 5v14m8-14v14",
  minus: "M5 12h14",
  plus: "M5 12h14M12 5v14",
  grid: "M3 3h7v7H3zM14 3h7v7h-7zM3 14h7v7H3zM14 14h7v7h-7z",
  more: "M4 12h1m6.5 0h1m6.5 0h1",
  expand: "M3 9V3h6m6 0h6v6m0 6v6h-6m-6 0H3v-6",
  shrink: "M9 3v6H3m12-6v6h6m0 6h-6v6m-6 0v-6H3",
  previous: "M22 12H2m7-7-7 7 7 7",
  next: "M2 12h20m-7-7 7 7-7 7",
  close: "M3 3l18 18M21 3 3 21",
  location: "M20 10c0 5-8 12-8 12S4 15 4 10a8 8 0 1 1 16 0ZM14 10a2 2 0 1 1-4 0 2 2 0 1 1 4 0Z",
};
/** Action keys accepted by the SVG factory and preset overrides. */
export type Icon =
  | "first"
  | "last"
  | "enlarge"
  | "reduce"
  | "diagonal"
  | "actual"
  | "contain"
  | "external"
  | "clipboard"
  | "check"
  | "forward"
  | "information"
  | "play"
  | "pause"
  | "minus"
  | "plus"
  | "grid"
  | "more"
  | "expand"
  | "shrink"
  | "previous"
  | "next"
  | "close"
  | "location";

/** Create an SVG for a named action. A supplied path overrides the built-in artwork. */
export function icon(name: Icon, override?: string): SVGElement {
  const namespace = "http://www.w3.org/2000/svg";
  const svg = document.createElementNS(namespace, "svg");
  svg.setAttribute("viewBox", "0 0 24 24");
  svg.setAttribute("aria-hidden", "true");
  const path = document.createElementNS(namespace, "path");
  path.setAttribute("d", override ?? paths[name]);
  svg.append(path);
  return svg;
}
