import { resolve } from "node:path";
import { createServer } from "vite";
import { readFileSync } from "node:fs";
import { chromium } from "@playwright/test";

// Record one local clip for all engines, including players without a recording API.
async function testVideo() {
  const browser = await chromium.launch();
  try {
    const page = await browser.newPage();
    return Buffer.from(
      await page.evaluate(async () => {
        const canvas = globalThis.document.createElement("canvas");
        canvas.width = 160;
        canvas.height = 90;
        const context = canvas.getContext("2d");
        if (!context) throw Error("Canvas unavailable");
        const stream = canvas.captureStream(12);
        const recorder = new globalThis.MediaRecorder(stream, {
          mimeType: "video/webm;codecs=vp8",
        });
        const chunks = [];
        const done = new Promise((resolve, reject) => {
          recorder.ondataavailable = (event) => chunks.push(event.data);
          recorder.onstop = () => resolve(new Blob(chunks, { type: recorder.mimeType }));
          recorder.onerror = () => reject(Error("Recording failed"));
        });
        try {
          recorder.start();
          for (let i = 0; i < 12; i++) {
            context.fillStyle = i % 2 ? "navy" : "green";
            context.fillRect(0, 0, 160, 90);
            await new Promise((resolve) => setTimeout(resolve, 85));
          }
          recorder.stop();
          return Array.from(new Uint8Array(await (await done).arrayBuffer()));
        } finally {
          for (const track of stream.getTracks()) track.stop();
        }
      }),
    );
  } finally {
    await browser.close();
  }
}
const clip = await testVideo();
const dimensions = {
  "forest-landscape": [1800, 1200],
  "mountain-portrait": [900, 1350],
  "lake-square": [1200, 1200],
  "ridge-panorama": [2000, 700],
  "woods-landscape": [1600, 1067],
  "coast-portrait": [900, 1200],
  "forest-small": [480, 320],
};
const entry = readFileSync("tests/support/index.html", "utf8");
const ids = Array.from(
  { length: 12 },
  (_, i) => ["One", "Two", "Iceland10", "Waterfall13", "Waterfall28"][i] ?? "Frame" + i,
);
const story =
  '<div class="pl-news-story"><a class="pl-news-cover" href="/photos/Iceland10.webp">Open</a><div class="pl-news-strip">' +
  ids
    .map((id) => '<a data-photo="' + id + '" href="/photos/' + id + '.webp">' + id + "</a>")
    .join("") +
  "</div></div>";
function profiles(news) {
  return (
    '<!doctype html><html data-base="/"><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1"><style>*{box-sizing:border-box}body{margin:0;padding:24px 0 130vh}body>section{margin:0 auto 100px;max-width:1080px}</style><body>' +
    (news ? story : "") +
    '<script type="module" src="/tests/support/profiles.js"></script></body></html>'
  );
}
const server = await createServer({
  configFile: false,
  resolve: {
    alias: [{ find: /^@pixeleafjs\/([\w-]+)$/, replacement: resolve("packages/$1/src/index.ts") }],
  },
  server: { host: "127.0.0.1", port: 4173, strictPort: true },
  plugins: [
    {
      name: "test-media",
      configureServer(server) {
        server.middlewares.use((request, response, next) => {
          const path = request.url?.split("?")[0];
          if (path === "/assets/sample.webm") {
            const start = Number(request.headers.range?.match(/^bytes=(\d+)-/)?.[1] ?? 0);
            response.setHeader("Content-Type", "video/webm");
            response.setHeader("Accept-Ranges", "bytes");
            if (request.headers.range) {
              response.statusCode = 206;
              response.setHeader(
                "Content-Range",
                "bytes " + start + "-" + (clip.length - 1) + "/" + clip.length,
              );
            }
            response.end(clip.subarray(start));
            return;
          }
          if (path === "/news/" || path.startsWith("/cases/")) {
            response.setHeader("Content-Type", "text/html");
            response.end(profiles(path === "/news/"));
            return;
          }
          if (path === "/") {
            response.setHeader("Content-Type", "text/html");
            response.end(entry);
            return;
          }
          if (/^\/(assets|photos)\/[\w/-]+\.(jpg|webp)$/.test(path)) {
            const [width, height] =
              dimensions[path.split("/").at(-1).split(".")[0]] ??
              (path.includes("/pack/") ? [1536, 1024] : [1200, 800]);
            response.setHeader("Content-Type", "image/svg+xml");
            response.end(
              '<svg xmlns="http://www.w3.org/2000/svg" width="' +
                width +
                '" height="' +
                height +
                '"><rect width="100%" height="100%" fill="navy"/></svg>',
            );
            return;
          }
          next();
        });
      },
    },
  ],
});
await server.listen();
console.log("Fixture ready");
