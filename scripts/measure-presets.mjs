import { build } from "vite";
import { gzipSync } from "node:zlib";
import { resolve } from "node:path";
import { mkdtemp, rm, writeFile } from "node:fs/promises";
import assert from "node:assert/strict";

const all = ["Minimal", "Editorial", "Product", "News", "Classic"];
export async function measure(root) {
  const directory = await mkdtemp(resolve(root, "preset-measure-"));
  const entry = resolve(directory, "main.js");
  try {
    for (const names of [
      ["Core"],
      ["Headless"],
      ...all.map((name) => [name]),
      ["Minimal", "Product"],
      all,
    ]) {
      const imports = names.map((name) => {
        if (name === "Core") return 'import * as Core from "@pixeleafjs/core";';
        if (name === "Headless")
          return `import { ImageContent } from "@pixeleafjs/core";
        import { PageView } from "@pixeleafjs/page-view";
        import { ZoomView } from "@pixeleafjs/zoom-view";
        import "@pixeleafjs/page-view/style.css";
        import "@pixeleafjs/zoom-view/style.css";
        const Headless = { ImageContent, PageView, ZoomView };`;
        const pkg = "@pixeleafjs/preset-" + name.toLowerCase();
        return (
          "import { " +
          (name === "Classic" ? "Pixeleaf" : "create" + name + "Gallery") +
          " as " +
          name +
          ' } from "' +
          pkg +
          '";\nimport "' +
          pkg +
          '/style.css";'
        );
      });
      await writeFile(entry, [...imports, "console.log(" + names.join(",") + ");"].join("\n"));
      const result = await build({
        root: directory,
        configFile: false,
        logLevel: "error",
        build: { target: "es2022", write: false, rollupOptions: { input: entry } },
      });
      const sizes = {};
      const modules = [];
      for (const file of result.output) {
        const asset = file.type === "asset";
        const bytes = asset ? file.source : file.code;
        sizes[asset ? "css" : "js"] = [
          Buffer.byteLength(bytes),
          gzipSync(bytes, { level: 9 }).length,
        ];
        assert.equal(
          bytes.includes("pl-ui__toolbar"),
          names.includes("Classic"),
          "Classic toolbar isolation in " + names.join("+"),
        );
        if (asset) {
          assert.equal(
            (bytes.match(/--target-size:\s*44px/g) ?? []).length,
            Number(names.some((n) => all.includes(n) && n !== "Classic")),
            "one shared control stylesheet",
          );
        } else {
          assert.equal(
            bytes.includes("pl-photo-information"),
            names.some((name) => name === "Minimal" || name === "Product"),
            "reader information tree shaking in " + names.join("+"),
          );
          for (const path of Object.keys(file.modules)) {
            const name = path.match(/\/(?:@pixeleafjs|packages)\/([^/]+)\/dist\/index.js$/)?.[1];
            if (name) modules.push(name);
          }
          for (const name of all)
            assert.equal(modules.includes("preset-" + name.toLowerCase()), names.includes(name));
          assert.equal(new Set(modules).size, modules.length);
          assert.equal(modules.includes("history"), names.includes("News"));
          if (names.some((n) => all.includes(n) && n !== "Classic"))
            assert(modules.includes("preset-core"));
        }
      }
      console.log(JSON.stringify({ presets: names.join("+"), ...sizes, modules: modules.sort() }));
    }
  } finally {
    await rm(directory, { recursive: true, force: true });
  }
}
if (process.argv[1] === import.meta.filename)
  await measure(resolve(import.meta.dirname, "../tests/types"));
