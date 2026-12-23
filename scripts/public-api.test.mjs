import { test } from "node:test";
import assert from "node:assert/strict";
import ts from "typescript";
import { contract, differences } from "./public-api.mjs";
function fixture(text, source = { exports: ["count"], api: [{ key: "count" }] }) {
  const file = ts.createSourceFile("/index.d.ts", text, ts.ScriptTarget.Latest, true);
  const options = { noLib: true, types: [] };
  const program = ts.createProgram([file.fileName], options, {
    ...ts.createCompilerHost(options),
    getSourceFile: () => file,
  });
  return {
    core: contract(program, file, { name: "core", exports: { ".": "./index.js" } }, source),
  };
}
test("distribution requires documented public names and members matching source", () => {
  assert.throws(
    () => fixture("/** @returns */ export declare function count():number"),
    /Missing emitted/,
  );
  assert.throws(
    () => fixture("/** Active item count. */ export declare function size():number"),
    /disagree/,
  );
  assert.throws(
    () =>
      fixture("/** Active item count. */ export declare function count():number", {
        exports: ["count"],
        api: [],
      }),
    /disagree/,
  );
});
test("contract review detects package, subpath, dependency and type changes independently of prose", () => {
  const approved = fixture("/** Active item count. */ export declare function count():number");
  assert.deepEqual(
    differences(
      fixture("/** Return current size. */ export declare function count():number"),
      approved,
    ),
    [],
  );
  assert.deepEqual(
    differences(
      fixture("/** Active item count. */ export declare function count():string"),
      approved,
    ),
    ["core changed declarations"],
  );
  for (const key of ["exports", "names", "dependencies", "peers"]) {
    const next = structuredClone(approved);
    next.core[key] = {};
    next.core[key].added = "unexpected";
    assert.deepEqual(differences(next, approved), ["core changed " + key]);
  }
  assert.deepEqual(differences({}, approved), ["Package changed: core"]);
  assert.deepEqual(differences(approved, {}), ["Package changed: core"]);
});
