# Contributing to Pixeleaf

Use Node.js 24 with Corepack and pnpm 10.27.0. Follow the [development commands](README.md#development) from a clean checkout. Use `corepack pnpm build` before running consumers of the compiled packages.

## Where to work

- `packages/*/src` contains the TypeScript implementation, public entries and styles. Edit the sources and rebuild generated declarations.
- `tests` contains unit, interaction and consumer type tests. Browser cases in `tests/e2e` use local synthetic media and fixture mounts in `tests/support`.
- `scripts` contains the package boundary, API, quality and distribution checks.

## Changes and pull requests

Follow the [coding standards](CODING-STANDARDS.md). Start a bug fix with a failing reproduction. Keep each pull request focused. Describe the affected packages, observable change, any API migration, and how you tested it. Update TSDoc and examples together with the implementation.

Run `corepack pnpm check` for formatting, lint, source types, unit and integration tests, the build, public declarations and an isolated installation of the archives. For interaction or layout changes also run `corepack pnpm test:browser` with all three Playwright engines installed. Distinguish emulated devices from physical hardware. Include a keyboard path and check focus after closing a viewer.

When changing exports or dependencies, compare the emitted declarations and `scripts/public-api.json`. Explain every intentional difference in the pull request and include positive and negative consumer tests. Keep generated output and local test results out of commits.

## Reporting problems

[Open an issue](https://github.com/pixeleafjs/pixeleaf/issues) with a small example, browser and OS versions, input method, expected behavior and actual result. Remove personal data and follow [Security](SECURITY.md) for sensitive findings.
