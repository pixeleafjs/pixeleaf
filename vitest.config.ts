import { fileURLToPath } from "node:url";
import { defineConfig } from "vitest/config";

const source = (path: string): string => fileURLToPath(new URL(path, import.meta.url));

export default defineConfig({
  resolve: {
    alias: {
      "@pixeleafjs/preset-core": source("./packages/preset-core/src/index.ts"),
      "@pixeleafjs/core": source("./packages/core/src/index.ts"),
      "@pixeleafjs/gestures": source("./packages/gestures/src/index.ts"),
      "@pixeleafjs/zoom-view": source("./packages/zoom-view/src/index.ts"),
      "@pixeleafjs/page-view": source("./packages/page-view/src/index.ts"),
      "@pixeleafjs/dialog": source("./packages/dialog/src/index.ts"),
      "@pixeleafjs/ui": source("./packages/ui/src/index.ts"),
      "@pixeleafjs/history": source("./packages/history/src/index.ts"),
      "@pixeleafjs/autoplay": source("./packages/autoplay/src/index.ts"),
      "@pixeleafjs/plugins": source("./packages/plugins/src/index.ts"),
      "@pixeleafjs/preset-minimal": source("./packages/preset-minimal/src/index.ts"),
      "@pixeleafjs/preset-editorial": source("./packages/preset-editorial/src/index.ts"),
      "@pixeleafjs/preset-product": source("./packages/preset-product/src/index.ts"),
      "@pixeleafjs/preset-news": source("./packages/preset-news/src/index.ts"),
      "@pixeleafjs/preset-classic": source("./packages/preset-classic/src/index.ts"),
    },
  },
  test: {
    environment: "happy-dom",
    include: [
      "tests/unit/**/*.test.ts",
      "tests/integration/**/*.test.ts",
      "tests/performance/**/*.test.ts",
    ],
    coverage: { provider: "v8", reporter: ["text", "html"] },
  },
});
