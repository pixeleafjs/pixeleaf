import { Linter } from "eslint";
import assert from "node:assert/strict";
import { test } from "node:test";
import { narrowDisable } from "./directives.mjs";

test("lint exceptions must name a rule and explain a single line", () => {
  const linter = new Linter();
  const lint = (directive) =>
    linter
      .verify("// " + directive + "\ndebugger;", {
        plugins: { policy: { rules: { reason: narrowDisable } } },
        rules: { "policy/reason": "error", "no-debugger": "error" },
      })
      .filter((m) => m.ruleId === "policy/reason");
  assert.deepEqual(
    lint("eslint-disable-next-line no-debugger -- Fixture demonstrates a breakpoint."),
    [],
  );
  for (const d of [
    "eslint-disable-next-line no-debugger",
    "eslint-disable no-debugger -- Entire file",
    "eslint-disable-next-line -- Everything",
  ])
    assert.equal(lint(d).length, 1, d);
});
