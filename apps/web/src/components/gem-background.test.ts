import { describe, expect, it } from "vitest";
import {
  GEM_COUNT,
  computeHeroAttenuation,
  createClickEffect,
  damp,
  generateGems,
  shouldIgnoreClickTarget,
} from "./gem-background-utils.js";

describe("GemBackground helpers", () => {
  describe("generateGems", () => {
    it("generates 30 gems across small and large viewports", () => {
      const mobileGems = generateGems(375, 667);
      const desktopGems = generateGems(1440, 900);
      const ultrawideGems = generateGems(2560, 1440);

      expect(mobileGems).toHaveLength(GEM_COUNT);
      expect(desktopGems).toHaveLength(GEM_COUNT);
      expect(ultrawideGems).toHaveLength(GEM_COUNT);
    });

    it("keeps gems inside viewport bounds below the header", () => {
      const gems = generateGems(1280, 800);
      const kinds = new Set(gems.map((g) => g.kind));
      const tones = new Set(gems.map((g) => g.tone));

      for (const gem of gems) {
        expect(gem.x).toBeGreaterThanOrEqual(0);
        expect(gem.x).toBeLessThanOrEqual(1280);
        expect(gem.y).toBeGreaterThanOrEqual(96);
        expect(gem.y).toBeLessThanOrEqual(800);
        expect(gem.size).toBeGreaterThan(8);
        expect(gem.size).toBeLessThan(34);
        expect(gem.baseOpacity).toBeGreaterThan(0);
        expect(gem.baseOpacity).toBeLessThanOrEqual(0.55);
      }

      expect(kinds).toEqual(new Set(["brilliant"]));
      expect(tones.size).toBeGreaterThanOrEqual(3);
    });
  });

  describe("computeHeroAttenuation", () => {
    it("attenuates gems behind the central hero area more than outer edges", () => {
      const center = computeHeroAttenuation(0.5, 0.5);
      const corner = computeHeroAttenuation(0.08, 0.2);

      expect(center).toBeLessThan(corner);
      expect(center).toBeCloseTo(0.45, 2);
      expect(corner).toBeCloseTo(1, 2);
    });
  });

  describe("shouldIgnoreClickTarget", () => {
    it("returns true when clicking inside interactive elements", () => {
      const interactiveTarget = {
        closest: (selector: string) => (selector.includes("button") ? {} : null),
      };

      expect(shouldIgnoreClickTarget(interactiveTarget)).toBe(true);
    });

    it("returns false for background or non-element targets", () => {
      const backgroundTarget = {
        closest: () => null,
      };

      expect(shouldIgnoreClickTarget(backgroundTarget)).toBe(false);
      expect(shouldIgnoreClickTarget(null)).toBe(false);
    });
  });

  describe("createClickEffect", () => {
    it("creates an energy wave and 7 sparkles at the click position", () => {
      const { wave, sparkles } = createClickEffect(240, 180, 240, () => 0.5);

      expect(wave.x).toBe(240);
      expect(wave.y).toBe(180);
      expect(wave.age).toBe(0);
      expect(wave.duration).toBeGreaterThan(0);
      expect(sparkles).toHaveLength(7);

      for (const sparkle of sparkles) {
        expect(sparkle.x).toBe(240);
        expect(sparkle.y).toBe(180);
        expect(Math.hypot(sparkle.vx, sparkle.vy)).toBeGreaterThan(0);
      }
    });
  });

  describe("damp", () => {
    it("smoothly interpolates toward target and stays bounded", () => {
      const next = damp(0, 1, 8, 1 / 60);
      expect(next).toBeGreaterThan(0);
      expect(next).toBeLessThan(1);
    });
  });
});
