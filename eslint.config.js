import { narrowDisable } from "./scripts/directives.mjs";
import eslint from "@eslint/js";
import { defineConfig, globalIgnores } from "eslint/config";
import tsdoc from "eslint-plugin-tsdoc";
import globals from "globals";
import tseslint from "typescript-eslint";
import { workspaceImports } from "./scripts/workspace-imports.mjs";

const source = ["packages/*/src/**/*.ts"];
const tooling = ["*.config.ts"];
const fixtures = ["tests/types/**/*.ts"];

export default defineConfig(
  {
    plugins: { policy: { rules: { reason: narrowDisable } } },
    rules: { "policy/reason": "error" },
    linterOptions: { reportUnusedDisableDirectives: "error" },
  },
  globalIgnores([
    "**/.cache/**",
    "**/dist/**",
    "**/build/**",
    "**/coverage/**",
    "**/playwright-report/**",
    "**/test-results/**",
    "**/blob-report/**",
    "artifacts/**",
    ".artifacts/**",
    ".idea/**",
  ]),
  {
    files: ["tests/support/*.js"],
    extends: [eslint.configs.recommended],
    languageOptions: { globals: globals.browser },
  },
  {
    files: ["eslint.config.js", "scripts/**/*.{js,mjs}"],
    extends: [eslint.configs.recommended],
    languageOptions: { globals: globals.nodeBuiltin },
  },
  {
    files: [...source, ...tooling, "tests/**/*.ts"],
    ignores: fixtures,
    extends: [eslint.configs.recommended, tseslint.configs.strictTypeChecked],
    languageOptions: {
      parserOptions: {
        project: ["./tsconfig.json", "./tests/tsconfig.json"],
        tsconfigRootDir: import.meta.dirname,
      },
    },
    rules: {
      "@typescript-eslint/no-floating-promises": [
        "error",
        { checkThenables: true, ignoreVoid: false },
      ],
      "@typescript-eslint/no-misused-promises": ["error", { checksVoidReturn: true }],
      "@typescript-eslint/no-confusing-void-expression": [
        "error",
        { ignoreArrowShorthand: true, ignoreVoidOperator: true },
      ],
      "@typescript-eslint/restrict-template-expressions": ["error", { allowNumber: true }],
      "@typescript-eslint/consistent-type-exports": "error",
      "no-console": ["error", { allow: ["warn", "error"] }],
    },
  },
  {
    // These public plugin factories group named installation entry points.
    files: ["packages/history/src/history.ts", "packages/plugins/src/thumbnails.ts"],
    rules: { "@typescript-eslint/no-extraneous-class": ["error", { allowStaticOnly: true }] },
  },
  {
    // Preserve native AbortSignal.reason and forwarded decode errors without coercion.
    files: [
      "packages/core/src/content.ts",
      "packages/plugins/src/deep-zoom.ts",
      "tests/support/06-async-metadata.ts",
      "tests/integration/page-view-lifecycle.test.ts",
      "tests/unit/{content-dialog,page-view}.test.ts",
    ],
    rules: {
      "@typescript-eslint/prefer-promise-reject-errors": [
        "error",
        { allowThrowingUnknown: true, allowThrowingAny: true },
      ],
    },
  },
  {
    // Declarations may not exist during a standalone lint on a fresh checkout.
    files: fixtures,
    extends: [eslint.configs.recommended, tseslint.configs.strict],
  },
  {
    files: [...source, ...tooling, "tests/**/*.ts"],
    rules: {
      "@typescript-eslint/consistent-type-imports": ["error", { fixStyle: "inline-type-imports" }],
      "@typescript-eslint/no-import-type-side-effects": "error",
    },
  },
  {
    files: source,
    plugins: { workspace: { rules: { "public-imports": workspaceImports } }, tsdoc },
    rules: {
      "workspace/public-imports": "error",
      "tsdoc/syntax": "error",
      "no-restricted-syntax": [
        "error",
        {
          selector:
            "TSAsExpression > TSAsExpression.expression[typeAnnotation.type='TSUnknownKeyword']",
          message: "Narrow unknown at the boundary instead of bridging incompatible contracts.",
        },
      ],
    },
  },
);
