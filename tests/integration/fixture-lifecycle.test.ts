import { afterEach, expect, it, vi } from "vitest";
import { Diagnostics } from "../support/common.js";
import { asyncMetadataExample } from "../support/06-async-metadata.js";
import { unknownDimensionsExample } from "../support/07-unknown-dimensions.js";
import { autoplayExample } from "../support/12-autoplay.js";

afterEach(() => {
  vi.useRealTimers();
  document.body.replaceChildren();
});

it("cancels the metadata request, scheduled rapid inputs and diagnostics when reset", () => {
  vi.useFakeTimers();
  const surface = document.createElement("div");
  const controls = document.createElement("div");
  const diagnostics = new Diagnostics(document.createElement("div"));
  const instance = asyncMetadataExample.mount({ surface, controls, diagnostics });
  const button = [...controls.querySelectorAll("button")].find((item) =>
    item.textContent.startsWith("Rapid"),
  );
  expect(button).toBeDefined();
  button?.click();
  instance.destroy();
  diagnostics.destroy();
  expect(vi.getTimerCount()).toBe(0);
});

it("shows the demonstrated interval policy and omits unavailable image variants", () => {
  expect.soft(autoplayExample.source).toContain("interval * 1.5");
  expect(unknownDimensionsExample.source).not.toContain("photo.srcset");
});
