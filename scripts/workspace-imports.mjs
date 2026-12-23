import { readFileSync } from "node:fs";
import { dirname, relative, resolve, sep } from "node:path";
import { fileURLToPath } from "node:url";

const root = fileURLToPath(new URL("../", import.meta.url));

// Direct edges from CODING-STANDARDS.md. A runtime edge also permits types.
const readers = ["core", "page-view", "zoom-view", "dialog", "ui", "autoplay", "plugins"];
const runtime = {
  "preset-core": readers,
  "preset-minimal": ["preset-core"],
  "preset-editorial": ["preset-core"],
  "preset-product": ["preset-core"],
  "preset-news": ["preset-core", "ui", "history"],
  core: [],
  gestures: ["core"],
  "zoom-view": ["core", "gestures"],
  "page-view": ["core"],
  dialog: ["core"],
  ui: ["core"],
  history: [],
  autoplay: ["core"],
  plugins: ["core"],
  "preset-classic": ["preset-core", "core", "page-view", "zoom-view", "dialog", "ui"],
};
const types = {
  ui: ["page-view"],
  history: ["core", "page-view"],
  autoplay: ["page-view"],
  plugins: ["page-view"],
};

const entries = new Map(
  Object.keys(runtime).map((name) => {
    const manifest = JSON.parse(
      readFileSync(resolve(root, "packages", name, "package.json"), "utf8"),
    );
    return [name, new Set(Object.keys(manifest.exports))];
  }),
);
function isAllowed(file, source, typeOnly) {
  const [area, owner] = relative(root, file).split(sep);
  if (source.startsWith(".")) {
    const target = resolve(dirname(file), source);
    return target.startsWith(resolve(root, area, owner, "src") + sep);
  }

  const match = /^@pixeleafjs\/([\w-]+)(\/[\w-]+\.css)?$/.exec(source);
  if (!match) return false;
  const [, target, css] = match;
  if (!entries.get(target)?.has(css ? "." + css : ".")) return false;
  if (area === "tests") return true;
  return !css && (runtime[owner]?.includes(target) || (typeOnly && types[owner]?.includes(target)));
}

export const workspaceImports = {
  meta: {
    type: "problem",
    schema: [],
    messages: {
      boundary: "Use a permitted public entry and respect type-only edges in CODING-STANDARDS.md.",
    },
  },
  create(context) {
    function check(node, source, typeOnly = false) {
      if (
        typeof source?.value !== "string" ||
        !isAllowed(resolve(context.filename), source.value, typeOnly)
      ) {
        context.report({ node, messageId: "boundary" });
      }
    }

    return {
      ImportDeclaration(node) {
        check(node, node.source, node.importKind === "type");
      },
      ExportNamedDeclaration(node) {
        if (node.source) check(node, node.source, node.exportKind === "type");
      },
      ExportAllDeclaration(node) {
        check(node, node.source, node.exportKind === "type");
      },
      ImportExpression(node) {
        check(node, node.source);
      },
      TSImportType(node) {
        check(node, node.source, true);
      },
    };
  },
};
