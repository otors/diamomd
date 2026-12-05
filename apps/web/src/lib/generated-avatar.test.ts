import { describe, expect, it } from "vitest";
import { generatedAvatar } from "./generated-avatar.js";

describe("generatedAvatar", () => {
  it("gives the same picture for the same name in any casing", () => {
    expect(generatedAvatar("Alice")).toEqual(generatedAvatar("aLICE"));
  });

  it("gives different names different colours", () => {
    expect(generatedAvatar("alice").hue).not.toBe(generatedAvatar("bob").hue);
  });

  it("keeps the hue within a colour wheel", () => {
    for (const name of ["a", "alice", "john-doe", "x".repeat(39)]) {
      const { hue } = generatedAvatar(name);
      expect(hue).toBeGreaterThanOrEqual(0);
      expect(hue).toBeLessThan(360);
    }
  });

  it.each([
    ["alice", "A"],
    ["john-doe", "JD"],
    ["a-b-c", "AB"],
  ])("uses %j's initials %j", (name, initials) => {
    expect(generatedAvatar(name).initials).toBe(initials);
  });
});
