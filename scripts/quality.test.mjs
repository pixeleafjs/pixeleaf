import { test } from "node:test";
import assert from "node:assert/strict";
import ts from "typescript";
import { compare, inventory, enforce, changes } from "./quality.mjs";

test("quality debt is per signature and cannot be exchanged, duplicated or left stale", () => {
  assert.deepEqual(compare(["a", "b"], ["b", "a"]), []);
  assert.deepEqual(compare(["c"], ["a"]), ["New c", "Stale a"]);
  assert.throws(() => compare(["a", "a"], ["a"]), /Ambiguous/);
  assert.throws(() => compare([], ["a", "a"]), /Ambiguous/);
});
test("public inventory follows aliases once, counts parameter properties and requires prose and returns", () => {
  const file = ts.createSourceFile(
    "/fixture/index.ts",
    `
 /** Public event consumer. */
 class Host {
   #hidden = true
   private internal(){}
   constructor(readonly data:{ id:string }){}
   /** @returns nothing */
   run(){}
   /** TODO add documentation */
   later():void {}
   /** Current host label. */
   get label():string {return "ok"}
 }
 export {Host,Host as Other}
 `,
    ts.ScriptTarget.Latest,
    true,
  );
  const options = { noLib: true, types: [] };
  const program = ts.createProgram([file.fileName], options, {
    ...ts.createCompilerHost(options),
    getSourceFile: () => file,
  });
  const entries = [];
  assert.deepEqual(
    inventory(program, file, (e) => entries.push(e)),
    ["Host", "Other"],
  );
  assert.deepEqual(
    entries.filter((e) => e.documented).map((e) => e.key),
    ["Host", "Host.label"],
  );
  assert.deepEqual(
    entries.filter((e) => e.needsReturn).map((e) => e.key),
    ["Host.run"],
  );
  assert.deepEqual(
    entries.map((e) => e.key),
    [
      "Host",
      "Host.constructor",
      "Host.data",
      "Host.data.id",
      "Host.run",
      "Host.later",
      "Host.label",
    ],
  );
});

test("retired baseline cannot authorize fresh exceptions", () => {
  assert.deepEqual(enforce([], []), []);
  assert.match(enforce(["a"], ["a"])[0], /retired/);
});
test("metric changes only match unambiguous definitions", () => {
  const f = { name: "run", start: 1, len: 10, cc: 2 };
  assert.deepEqual(changes([f], [f]), []);
  assert.deepEqual(changes([f], [{ ...f, start: 10, len: 11, cc: 1 }]), [
    [10, "run", "len=11 (+1)", "cc=1 (-1)"],
  ]);
  assert.ok(changes([f, f], [f])[0].includes("len=10"));
});
