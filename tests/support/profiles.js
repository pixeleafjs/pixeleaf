import { mountExample } from "./gallery.js";
import { headlessPhotos } from "./media.js";
import { createMinimalGallery } from "@pixeleafjs/preset-minimal";
import { createEditorialGallery } from "@pixeleafjs/preset-editorial";
import { createProductGallery } from "@pixeleafjs/preset-product";
import { createNewsGallery } from "@pixeleafjs/preset-news";
import "@pixeleafjs/preset-minimal/style.css";
import "@pixeleafjs/preset-editorial/style.css";
import "@pixeleafjs/preset-product/style.css";
import "@pixeleafjs/preset-news/style.css";

const cleanups = [];
const extra = Array.from({ length: 6 }, (_, i) => ({
  id: "frame" + i,
  title: "Frame " + i,
  width: 1200,
  height: 800,
  alt: "Test frame " + i,
}));
function mount(name, options) {
  const section = document.createElement("section");
  section.id = name;
  section.className = "example";
  document.body.append(section);
  cleanups.push(mountExample(section, options));
}
function reader(name, create) {
  const section = document.createElement("section");
  section.id = "headless-" + name;
  const host = document.createElement("div");
  host.id = name + "-gallery";
  section.append(host);
  document.body.append(section);
  const gallery = create({ container: host, items: headlessPhotos(name, extra) });
  cleanups.push(() => gallery.destroy());
}

if (location.pathname === "/news/") {
  const container = document.querySelector(".pl-news-story");
  const items = Array.from(container.querySelectorAll(".pl-news-strip a"), (a, i) => ({
    id: a.dataset.photo,
    src: a.href,
    width: 1200,
    height: 800,
    caption: i === 5 ? "Extended caption. ".repeat(110) : "Frame " + i,
    credit: i === 3 ? "Sample credit" : "Test contributor",
  }));
  const gallery = createNewsGallery({ container, items, initialIndex: 2 });
  cleanups.push(() => gallery.destroy());
} else {
  const sample = location.hash.slice(1) || location.pathname.split("/").filter(Boolean).at(-1);
  switch (sample) {
    case "headless":
    case "headless-minimal":
    case "minimal":
      reader("minimal", createMinimalGallery);
      break;
    case "headless-editorial":
    case "editorial":
      reader("editorial", createEditorialGallery);
      break;
    case "headless-product":
    case "product":
      reader("product", createProductGallery);
      break;
    case "virtual":
      mount("virtual", { virtual: true, items: [0, 1, 2, 3, 4, 5, 6] });
      break;
    case "autoplay":
      mount("autoplay", {
        interval: 3000,
        intervals: [3000, 5000, 7000, 10000],
        countdown: true,
        items: [0, 1, 3, 2],
      });
      break;
    case "dynamic":
      mount("dynamic", { dynamic: true, items: [2, 0, 3, 4] });
      break;
    case "vertical":
      mount("vertical", { vertical: true, items: [1, 4, 2, 0] });
      break;
    case "rtl":
      mount("rtl", { rtl: true, items: [4, 0, 1, 2] });
      break;
    case "basic":
      mount("basic", { basic: true, items: [0, 1, 2, 3, 4, 5, 6] });
      break;
    case "history":
      mount("history", { history: true, items: [3, 1, 2, 5] });
      break;
    case "video":
      mount("video", { video: true, items: [7, 3, 0] });
      break;
    case "captions":
      mount("captions", { longCaptions: true, items: [0, 3, 5, 1, 2] });
      break;
    case "mixed":
      mount("mixed", { mixed: true, items: [2, 8, 7, 0] });
      break;
    default:
      mount("full-lightbox", {
        lightboxOnly: true,
        history: true,
        historyKey: "photo",
        previewCount: 6,
        items: [0, 1, 2, 4, 5, 3, 7],
      });
      mount("full-inline", {
        inlineOnly: true,
        history: true,
        historyKey: "frame",
        items: [3, 0, 2, 5, 4, 1, 7],
      });
  }
}
window.addEventListener(
  "pagehide",
  () => {
    for (const cleanup of cleanups) cleanup();
  },
  { once: true },
);
