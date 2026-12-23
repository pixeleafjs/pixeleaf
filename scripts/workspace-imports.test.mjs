import assert from "node:assert/strict";
import { test } from "node:test";
import { Linter } from "eslint";
import tseslint from "typescript-eslint";
import { workspaceImports } from "./workspace-imports.mjs";

const linter = new Linter();
const config = {
  files: ["**/*.{ts,js}"],
  languageOptions: { parser: tseslint.parser },
  plugins: { workspace: { rules: { "public-imports": workspaceImports } } },
  rules: { "workspace/public-imports": "error" },
};

function verify(filename, source, allowed) {
  const messages = linter.verify(source, config, { filename });
  assert.deepEqual(
    messages.map((message) => message.messageId),
    allowed ? [] : ["boundary"],
    source,
  );
}

test("package imports stay inside src or follow public runtime edges", () => {
  const file = "packages/page-view/src/nested/example.ts";
  verify(file, 'import "../navigation.js"', true);
  verify(file, 'import { Store } from "@pixeleafjs/core"', true);
  verify(file, 'import "@pixeleafjs/core/src/store.js"', false);
  verify(file, 'export * from "@pixeleafjs/core/dist/index.js"', false);
  verify(file, 'import "../../../core/src/index.js"', false);
  verify(file, 'import "@pixeleafjs/gestures"', false);
  verify(file, 'import("@pixeleafjs/zoom-view")', false);
  verify(file, "import(variable)", false);
  verify("packages/core/src/index.ts", 'import type { Test } from "vitest"', false);
  verify("packages/core/src/index.ts", 'import "node:fs"', false);
});

test("type-only edges must be erased under verbatimModuleSyntax", () => {
  const file = "packages/history/src/history.ts";
  verify(file, 'import type { PageView } from "@pixeleafjs/page-view"', true);
  verify(file, 'export type { PageView } from "@pixeleafjs/page-view"', true);
  verify(file, 'import { type PageView } from "@pixeleafjs/page-view"', false);
  verify(file, 'export * from "@pixeleafjs/page-view"', false);
  verify(file, 'type Slide = import("@pixeleafjs/page-view").PageSlide', true);
  verify(file, 'type Slide = import("@pixeleafjs/page-view/src/page-view").PageSlide', false);
});

test("test code uses public entries and rejects PhotoSwipe imports", () => {
  const file = "tests/support/main.ts";
  verify(file, 'import "@pixeleafjs/ui/style.css"', true);
  verify(file, 'import "@pixeleafjs/core/style.css"', false);
  verify(file, 'import "../../../packages/ui/src/index.js"', false);
  verify(file, 'import "photoswipe"', false);
  verify(file, 'import "photoswipe/lightbox"', false);
  verify(file, 'import "@pixeleafjs/preset-classic/style.css"', true);
});

test("preset composition is downstream and never imports a concrete layout", () => {
  verify(
    "packages/preset-minimal/src/index.ts",
    'import { createPreset } from "@pixeleafjs/preset-core"',
    true,
  );
  for (const owner of ["ui", "preset-core", "core", "preset-editorial"])
    verify("packages/" + owner + "/src/index.ts", 'import "@pixeleafjs/preset-news"', false);
  verify("packages/preset-product/src/index.ts", 'import "@pixeleafjs/preset-classic"', false);
});
test("application style subpaths follow the package export map", () => {
  for (const css of ["style.css", "reader.css"]) {
    const source = 'import "@pixeleafjs/preset-core/' + css + '"';
    verify("tests/support/gallery.js", source, true);
    verify("tests/support/main.ts", source, true);
    verify("packages/preset-news/src/index.ts", source, false);
  }
  verify("tests/support/main.js", 'import "@pixeleafjs/preset-core/private.css"', false);
  verify("tests/support/main.js", 'import "@pixeleafjs/ui/reader.css"', false);
});
