import { measure } from "./measure-presets.mjs";
const projectUrl = "https://pixeleafjs.lemonadeframework.cz/";
import assert from "node:assert/strict";
import { gzipSync } from "node:zlib";
import { build } from "vite";

import { execFileSync } from "node:child_process";
import { copyFile, writeFile, mkdir, mkdtemp, readFile, readdir, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fileURLToPath } from "node:url";

const readme = await readFile(new URL("../README.md", import.meta.url), "utf8");
const afterInit = readme.split("```js\n")[1]?.split("```")[0];
const markup = readme.split("```html\n")[1]?.split("```")[0];
assert(afterInit && markup, "Missing quick start");
const afterProgram = `import Pixeleaf from "@pixeleafjs/preset-classic";
import "@pixeleafjs/preset-classic/style.css";

const button = document.querySelector("#open");
if (button instanceof HTMLButtonElement) {
  button.onclick = () => {
    const viewer = new Pixeleaf({
      items: [
        { src: "lake-square.jpg", width: 1200, height: 1200, alt: "Boathouse below the clouds",
          srcset: "thumbs/lake-square.webp 480w, lake-square.jpg 1200w", sizes: "100vw",
          caption: "Still water" },
        { src: "forest-landscape.jpg", width: 1800, height: 1200,
          alt: "Sunlit forest path", caption: "Forest light" }
      ],
      initialIndex: 1
    });
    const off = viewer.pageView.on("change", ({ index }) => console.log(index));
    viewer.dialog.once("beforeclose", off);
    viewer.open(button).catch(console.error);
    // In control handlers use viewer.pageView.prev(), .next() or .goTo(0).
    // For a normal close call viewer.dialog.close().catch(console.error).
    // For immediate teardown call off() and viewer.destroy().
  };
}`;

// A workspace symlink can hide missing files in a conditional export.
const consumer = await mkdtemp(join(tmpdir(), "pl-consumer-"));
const packages = new URL("../packages/", import.meta.url);

function checkTargets(name, target, files) {
  if (typeof target === "string") {
    if (!files.has(target)) throw new Error(`${name} exports missing file ${target}`);
    return;
  }
  for (const value of Object.values(target)) checkTargets(name, value, files);
}

async function bundle(name, source) {
  const entry = join(consumer, name + ".ts");
  await writeFile(entry, source);
  const output = await build({
    root: consumer,
    configFile: false,
    logLevel: "error",
    build: { write: false, rollupOptions: { input: entry } },
  });
  const result = {};
  for (const file of output.output) {
    const css = file.type === "asset";
    const data = css ? file.source : file.code;
    const label = name + (css ? " CSS" : " JS");
    result[css ? "css" : "js"] = data;
    console.log(
      label,
      Buffer.byteLength(data),
      "bytes,",
      gzipSync(data, { level: 9 }).length,
      "gzip",
    );
    if (!css) {
      const included = new Set(
        Object.keys(file.modules)
          .map((path) => path.split("@pixeleafjs/")[1]?.split("/")[0])
          .filter(Boolean),
      );
      const expected =
        name === "Store"
          ? ["core"]
          : [
              "preset-core",
              "preset-classic",
              "core",
              "dialog",
              "gestures",
              "page-view",
              "ui",
              "zoom-view",
            ];
      assert.deepEqual(included, new Set(expected), label);
    }
  }
  return result;
}

try {
  const archives = [];
  for (const entry of await readdir(packages, { withFileTypes: true })) {
    if (!entry.isDirectory()) continue;
    // pnpm converts workspace references into the exact release versions.
    const archive = JSON.parse(
      execFileSync("corepack", ["pnpm", "pack", "--json", "--pack-destination", consumer], {
        cwd: new URL(entry.name + "/", packages),
        encoding: "utf8",
      }),
    );
    assert.equal(archive.name, "@pixeleafjs/" + entry.name);
    archives.push(archive);
    const files = archive.files.map((file) => file.path);
    assert(files.includes("LICENSE"));
    for (const file of files)
      assert(
        /^(LICENSE|README.md|package.json|dist\/(index\.(js|d\.ts)|style\.css)|src\/(style|reader)\.css)$/.test(
          file,
        ),
        file,
      );
  }
  await writeFile(
    join(consumer, "package.json"),
    JSON.stringify({ private: true, type: "module" }),
  );
  const env = { ...process.env };
  // Keep pnpm-only settings out of the npm consumer process.
  delete env.npm_config_verify_deps_before_run;
  delete env.npm_config_npm_globalconfig;
  delete env.npm_config__jsr_registry;
  execFileSync(
    "npm",
    [
      "install",
      "--offline",
      "--ignore-scripts",
      "--no-audit",
      "--no-fund",
      ...archives.map((a) => a.filename),
    ],
    { cwd: consumer, env },
  );
  const names = archives.map((a) => a.name);
  assert.equal(names.length, 15);
  const styles = [];
  const graph = new Map();
  for (const archive of archives) {
    const directory = join(consumer, "node_modules", archive.name);
    const manifest = JSON.parse(await readFile(join(directory, "package.json"), "utf8"));
    for (const entry of Object.keys(manifest.exports))
      if (entry.endsWith(".css")) styles.push('import "' + manifest.name + entry.slice(1) + '";');
    graph.set(archive.name, Object.keys(manifest.dependencies ?? {}));
    assert.equal(manifest.publishConfig.access, "public");
    assert.equal(manifest.author, "Honza Mudrak");
    assert.equal(manifest.name, archive.name);
    assert.equal(manifest.version, archive.version);
    assert.equal(manifest.homepage, projectUrl);
    assert.equal(manifest.license, "MIT");
    assert.equal(manifest.exports["."].types, "./dist/index.d.ts");
    assert.equal(manifest.exports["."].import, "./dist/index.js");
    assert.equal(
      archive.files.some((file) => file.path === "src/style.css"),
      manifest.exports["./style.css"] === "./src/style.css",
    );
    console.log(archive.name, archive.files.map((file) => file.path).join(", "));
    for (const [name, version] of Object.entries(manifest.dependencies ?? {})) {
      assert(names.includes(name), name);
      assert.equal(version, archives.find((a) => a.name === name).version);
    }
    for (const file of archive.files) {
      if (file.path === "LICENSE") continue;
      assert.doesNotMatch(
        await readFile(join(directory, file.path), "utf8"),
        /photoswipe|pswp|psn-|bootstrap|sourceMappingURL/i,
      );
    }
    checkTargets(
      archive.name,
      manifest.exports,
      new Set(archive.files.map((file) => "./" + file.path)),
    );
  }
  for (const name of names) {
    const dependencies = new Set();
    function visit(current, path) {
      assert(!path.includes(current), "cycle from " + name);
      for (const dependency of graph.get(current)) {
        if (dependency.includes("/preset-")) {
          assert(
            name.includes("/preset-") && dependency.endsWith("/preset-core"),
            name + " installs " + dependency,
          );
        }
        dependencies.add(dependency);
        visit(dependency, [...path, current]);
      }
    }
    visit(name, []);
    if (name.includes("/preset-") && !name.endsWith("/preset-core"))
      assert(dependencies.has("@pixeleafjs/preset-core"));
  }
  for (const conditions of [[], ["--conditions=development"]]) {
    execFileSync(
      process.execPath,
      [
        ...conditions,
        "--input-type=module",
        "--eval",
        "for (const name of process.argv.slice(1)) await import(name)",
        ...names,
      ],
      { cwd: consumer, stdio: "inherit" },
    );
  }
  // Compile the same strict consumer without access to workspace links.
  await mkdir(join(consumer, "tests/types"), { recursive: true });
  for (const file of [
    "tsconfig.base.json",
    "tests/types/consumer.ts",
    "tests/types/tsconfig.json",
    "tests/types/package.json",
  ]) {
    await copyFile(new URL("../" + file, import.meta.url), join(consumer, file));
  }
  await writeFile(join(consumer, "tests/types/links.ts"), afterInit);
  await writeFile(join(consumer, "tests/types/program.ts"), afterProgram);
  execFileSync(
    process.execPath,
    [fileURLToPath(import.meta.resolve("typescript/bin/tsc")), "-p", "tests/types"],
    { cwd: consumer, stdio: "inherit" },
  );
  await writeFile(join(consumer, "styles.js"), styles.join("\n"));
  const cssBuild = await build({
    root: consumer,
    configFile: false,
    logLevel: "error",
    build: { write: false, rollupOptions: { input: join(consumer, "styles.js") } },
  });
  assert(cssBuild.output.some((file) => file.type === "asset" && file.source.length > 0));
  console.log("Bundled CSS entries", styles.length);
  await measure(consumer);
  if (process.argv.includes("--browser")) {
    const { exercisePacked } = await import("./packed-browser.mjs");
    await exercisePacked(consumer);
    const { exerciseReadme } = await import("./readme-browser.mjs");
    await exerciseReadme(consumer, markup, afterInit);
  }
  const classic = await bundle("Classic", afterInit + "\n" + afterProgram);
  for (const selector of [".pl-dialog", ".pl-ui", ".pl-page-view", ".pl-zoom-view"])
    assert(classic.css.includes(selector), selector);
  const store = await bundle(
    "Store",
    'import { Store } from "@pixeleafjs/core"; console.log(new Store(1));',
  );
  assert.equal(store.css, undefined);
  assert.doesNotMatch(store.js, /document\.|window\.|ImageContent/);
  const output = process.env.PIXELEAF_PACK_DIR;
  if (output) {
    await mkdir(output, { recursive: true });
    const files = (await readdir(consumer)).filter((file) => file.endsWith(".tgz"));
    assert.equal(files.length, archives.length);
    for (const file of files) await copyFile(join(consumer, file), join(output, file));
  }
  console.log(`Packed exports OK for ${names.length} packages (default and development)`);
} finally {
  await rm(consumer, { recursive: true, force: true });
}
