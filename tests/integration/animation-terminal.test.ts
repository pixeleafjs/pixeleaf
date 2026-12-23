import { expect, it, vi } from "vitest";
import { AnimationCoordinator } from "@pixeleafjs/core";
it("does not commit keyframes or run springs after destroy", async () => {
  const motions = new AnimationCoordinator();
  const element = document.createElement("div");
  const update = vi.fn();
  const animate = vi.fn();
  Object.defineProperty(element, "animate", { value: animate });
  const active = motions.spring({ from: 0, to: 10, onUpdate: update });
  motions.destroy();
  await active;
  await motions.animate(element, [{ opacity: 0 }], { duration: 20 });
  await motions.spring({ from: 0, to: 10, reducedMotion: true, onUpdate: update });
  expect(update).not.toHaveBeenCalled();
  expect(animate).not.toHaveBeenCalled();
  expect(element.style.opacity).toBe("");
  expect(motions.isRunning).toBe(false);
});
it.each([0, 20])("commits an instant or unsupported live animation (%i ms)", async (duration) => {
  const motions = new AnimationCoordinator();
  const element = document.createElement("div");
  Object.defineProperty(element, "animate", { value: duration ? undefined : vi.fn() });
  await motions.animate(element, [{ opacity: 0 }, { opacity: 1 }], { duration });
  expect(element.style.opacity).toBe("1");
  motions.destroy();
});
it("keeps point axes distinct on immediate completion", async () => {
  const motions = new AnimationCoordinator();
  const update = vi.fn();
  await motions.springPoint({
    from: { x: 1, y: 2 },
    to: { x: 12, y: -3 },
    velocity: { x: 14, y: 20 },
    onUpdate: update,
    reducedMotion: true,
  });
  expect(update).toHaveBeenCalledExactlyOnceWith({ x: 12, y: -3 });
  motions.destroy();
});
