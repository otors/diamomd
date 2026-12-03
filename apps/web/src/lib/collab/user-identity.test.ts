import { afterEach, describe, expect, it, vi } from "vitest";
import {
  colorFromId,
  GEM_ADJECTIVES,
  GEM_NAMES,
  getLocalUser,
  getLocalUserId,
  randomGemName,
  USER_COLOR_PALETTE,
} from "./user-identity.js";

describe("colorFromId", () => {
  it("returns the same color for the same input", () => {
    const first = colorFromId("user-123");
    const second = colorFromId("user-123");

    expect(first).toEqual(second);
  });

  it("always selects a color from the fixed palette", () => {
    const samples = ["", "a", "user-1", "user-2", "550e8400-e29b-41d4-a716-446655440000", "murilo", "collaborator-99"];

    for (const id of samples) {
      const { color } = colorFromId(id);
      expect(USER_COLOR_PALETTE).toContain(color);
    }
  });

  it("derives colorLight from color with transparency", () => {
    const { color, colorLight } = colorFromId("user-456");

    expect(colorLight.startsWith(color)).toBe(true);
    expect(colorLight).toMatch(/^#[0-9a-f]{8}$/i);
    expect(colorLight).not.toBe(color);
  });
});

describe("getLocalUserId & getLocalUser", () => {
  afterEach(() => {
    vi.unstubAllGlobals();
  });

  it("persists and reuses the local user ID when localStorage is available", () => {
    const store = new Map<string, string>();
    vi.stubGlobal("localStorage", {
      getItem: (key: string) => store.get(key) ?? null,
      setItem: (key: string, value: string) => {
        store.set(key, value);
      },
    });

    const firstId = getLocalUserId();
    const secondId = getLocalUserId();

    expect(firstId).toBeTruthy();
    expect(secondId).toBe(firstId);
  });

  it("generates random gem-themed names from the word lists", () => {
    const generated = Array.from({ length: 10 }, () => randomGemName());
    for (const name of generated) {
      const [adjective, gem] = name.split(" ");
      expect(GEM_ADJECTIVES).toContain(adjective);
      expect(GEM_NAMES).toContain(gem);
    }
    expect(new Set(generated).size).toBeGreaterThan(1);
  });

  it("falls back safely when localStorage throws", () => {
    vi.stubGlobal("localStorage", {
      getItem: () => {
        throw new Error("storage disabled");
      },
      setItem: () => {
        throw new Error("storage disabled");
      },
    });

    const user = getLocalUser();
    const [adjective, gem] = user.name.split(" ");
    expect(GEM_ADJECTIVES).toContain(adjective);
    expect(GEM_NAMES).toContain(gem);
    expect(USER_COLOR_PALETTE).toContain(user.color);
    expect(user.colorLight.startsWith(user.color)).toBe(true);
  });
});
