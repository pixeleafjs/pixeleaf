import ts from "typescript";
import { createHash } from "node:crypto";
import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { isDeepStrictEqual } from "node:util";
import { analyze, inventory } from "./quality.mjs";

const json = (file) => JSON.parse(readFileSync(file, "utf8"));

export function contract(program, file, manifest, source) {
  const members = [];
  const names = inventory(program, file, (item) => {
    if (!item.documented) throw Error("Missing emitted TSDoc for " + item.key);
    members.push(item.key);
  });
  if (
    !isDeepStrictEqual(names, source.exports) ||
    !isDeepStrictEqual(members.sort(), source.api.map((m) => m.key).sort())
  )
    throw Error("Source and distribution disagree for " + manifest.name);
  const declarations = ts
    .createPrinter({ removeComments: true, newLine: ts.NewLineKind.LineFeed })
    .printFile(file);
  return {
    name: manifest.name,
    exports: manifest.exports,
    dependencies: manifest.dependencies ?? {},
    peers: manifest.peerDependencies ?? {},
    names,
    declarations: createHash("sha256").update(declarations).digest("hex"),
  };
}

export function differences(current, approved) {
  const issues = [];
  for (const pkg of new Set([...Object.keys(current), ...Object.keys(approved)])) {
    if (!current[pkg] || !approved[pkg]) issues.push("Package changed: " + pkg);
    else
      for (const key of new Set([...Object.keys(current[pkg]), ...Object.keys(approved[pkg])]))
        if (!isDeepStrictEqual(current[pkg][key], approved[pkg][key]))
          issues.push(pkg + " changed " + key);
  }
  return issues;
}

if (process.argv[1] === import.meta.filename) {
  const { packages } = analyze();
  const files = Object.keys(packages).map((pkg) => resolve("packages", pkg, "dist/index.d.ts"));
  const program = ts.createProgram(files, {
    module: ts.ModuleKind.NodeNext,
    types: [],
    strict: true,
  });
  const result = {};
  for (const [index, pkg] of Object.keys(packages).entries()) {
    const file = program.getSourceFile(files[index]);
    if (!file) throw Error("Build " + pkg + " before checking its contract");
    result[pkg] = contract(program, file, json("packages/" + pkg + "/package.json"), packages[pkg]);
  }
  if (process.argv.includes("--json")) console.log(JSON.stringify(result, null, 2));
  else {
    const issues = differences(result, json("scripts/public-api.json"));
    if (issues.length) throw Error(issues.join("\n"));
    console.log(
      "Public contracts and emitted documentation verified for",
      files.length,
      "packages",
    );
  }
}
